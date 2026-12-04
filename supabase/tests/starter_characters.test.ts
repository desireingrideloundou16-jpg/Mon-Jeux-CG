import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/** Catalogue des personnages de départ (migration 0005) : back-office, joueurs, sécurité. */
let t: TestDb;
let admin: string;
let moderator: string;
let suspended: string;
let player: string;
let other: string;
let seq = 0;

interface Row {
  key: string;
  status: string;
  is_active: boolean;
  is_starter: boolean;
  name_fr: string | null;
  image_path: string | null;
  sort_order: number;
}

const fields = (key: string, o: Partial<Record<string, unknown>> = {}) => [
  key,
  o.name_fr ?? 'Personnage test',
  o.name_en ?? 'Test character',
  o.description_fr ?? 'Description de test.',
  o.description_en ?? 'Test description.',
  'presentation' in o ? o.presentation : 'neutral',
  'image_path' in o ? o.image_path : `starters/${key}/portrait.webp`,
  'model_path' in o ? o.model_path : null,
  'is_starter' in o ? o.is_starter : true,
  o.sort_order ?? 10,
];
const PARAMS = '$1, $2, $3, $4, $5, $6, $7, $8, $9, $10';
const createAv = (uid: string, key: string, o: Partial<Record<string, unknown>> = {}) =>
  t.as(uid, () => t.db.query<Row>(`select * from public.admin_create_avatar(${PARAMS})`, fields(key, o))).then((r) => r.rows[0]!);
const updateAv = (uid: string, key: string, o: Partial<Record<string, unknown>> = {}) =>
  t.as(uid, () => t.db.query<Row>(`select * from public.admin_update_avatar(${PARAMS})`, fields(key, o))).then((r) => r.rows[0]!);
const setStatus = (uid: string, key: string, status: string | null) =>
  t.as(uid, () => t.db.query<Row>('select * from public.admin_set_avatar_status($1, $2)', [key, status])).then((r) => r.rows[0]!);
const visibleKeys = (uid: string | null) =>
  t.as(uid, () => t.db.query<{ key: string }>('select key from public.avatar_catalog order by key')).then((r) => r.rows.map((x) => x.key));
const changeAvatar = (uid: string, key: string | null) =>
  t.as(uid, () => t.db.query<{ avatar_key: string }>('select * from public.change_my_avatar($1)', [key])).then((r) => r.rows[0]!);
const myAvatar = (uid: string) =>
  t.as(uid, () => t.db.query<{ avatar_key: string }>('select avatar_key from public.profiles where id = $1', [uid])).then((r) => r.rows[0]?.avatar_key);
const audit = (key: string) =>
  t.db
    .query<{ action: string; actor_id: string; details: Record<string, unknown> }>(
      `select action, actor_id, details from public.audit_logs where target_type = 'avatar' and target_id = $1 order by id`,
      [key],
    )
    .then((r) => r.rows);
const newKey = () => `test_${++seq}`;

async function member(email: string, role: string, status = 'active') {
  const id = await t.createUser(email);
  await t.db.query('insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, $3)', [id, role, status]);
  return id;
}

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin@example.test', 'admin');
  moderator = await member('modo@example.test', 'moderator');
  suspended = await member('suspendu@example.test', 'super_admin', 'suspended');
  player = await t.createUser('joueur@example.test');
  other = await t.createUser('autre@example.test');
  for (const [uid, pseudo] of [[player, 'Joueur_A'], [other, 'Joueur_B']] as const) {
    await t.as(uid, () => t.db.query(`select public.create_my_profile($1, 'CE', 'fr', 'dev_starter_a')`, [pseudo]));
  }
});

describe('compatibilité avec l’existant', () => {
  it('les personnages déjà présents gardent leur état (actif → active)', async () => {
    const r = await t.db.query<Row>(`select key, status, is_active from public.avatar_catalog where key like 'dev_%' order by key`);
    expect(r.rows.every((x) => x.status === (x.is_active ? 'active' : 'inactive'))).toBe(true);
    expect(r.rows.find((x) => x.key === 'dev_starter_a')!.status).toBe('active');
  });

  it('les profils existants restent valides et lisibles', async () => {
    expect(await myAvatar(player)).toBe('dev_starter_a');
  });

  it('une écriture privilégiée qui ne donne que is_active reste comprise', async () => {
    await t.db.query(`insert into public.avatar_catalog (key, is_starter, is_active) values ('legacy_off', true, false)`);
    const r = await t.db.query<Row>(`select status from public.avatar_catalog where key = 'legacy_off'`);
    expect(r.rows[0]!.status).toBe('inactive');
  });

  it('la clé d’un personnage ne peut jamais changer (référencée par les profils)', async () => {
    await expect(t.db.query(`update public.avatar_catalog set key = 'autre' where key = 'legacy_off'`)).rejects.toThrow(/avatar_key_immutable/);
  });
});

describe('back-office : création et modification', () => {
  it('un administrateur crée un personnage, en brouillon, journalisé', async () => {
    const key = newKey();
    const row = await createAv(admin, `  ${key.toUpperCase()} `, { image_path: `starters/${key}/portrait.webp` });
    expect(row).toMatchObject({ key, status: 'draft', is_active: false, is_starter: true });
    const log = await audit(key);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ action: 'avatar.created', actor_id: admin });
  });

  it('un brouillon n’est pas proposé aux joueurs, mais visible du back-office', async () => {
    const key = newKey();
    await createAv(admin, key);
    expect(await visibleKeys(player)).not.toContain(key);
    expect(await visibleKeys(null)).not.toContain(key);
    expect(await visibleKeys(moderator)).toContain(key);
  });

  it('refuse une clé déjà prise ou invalide', async () => {
    const key = newKey();
    await createAv(admin, key);
    await expect(createAv(admin, key)).rejects.toThrow(/avatar_key_taken/);
    for (const bad of ['', 'é-accent', 'a b', 'x'.repeat(41), '../x']) {
      await expect(createAv(admin, bad)).rejects.toThrow(/avatar_invalid_key/);
    }
  });

  it.each([
    [{ name_fr: '   ' }, 'avatar_invalid_name'],
    [{ name_en: 'x'.repeat(41) }, 'avatar_invalid_name'],
    [{ name_fr: '<script>' }, 'avatar_invalid_name'],
    [{ description_fr: 'x'.repeat(281) }, 'avatar_invalid_description'],
    [{ description_en: 'a <b>b</b>' }, 'avatar_invalid_description'],
    [{ presentation: 'autre' }, 'avatar_invalid_presentation'],
    [{ image_path: 'https://exemple.invalid/x.png' }, 'avatar_invalid_image'],
    [{ image_path: 'starters/../secret.webp' }, 'avatar_invalid_image'],
    [{ image_path: 'starters/a/portrait.svg' }, 'avatar_invalid_image'],
    [{ model_path: 'starters/a/model.fbx' }, 'avatar_invalid_model'],
    [{ sort_order: -1 }, 'avatar_invalid_sort_order'],
    [{ sort_order: 10000 }, 'avatar_invalid_sort_order'],
  ])('refuse des données invalides %j → %s', async (o, code) => {
    await expect(createAv(admin, newKey(), o)).rejects.toThrow(new RegExp(code));
  });

  it('accepte une description sur plusieurs lignes et une présentation non renseignée', async () => {
    const row = await createAv(admin, newKey(), { description_fr: 'Ligne 1\nLigne 2', presentation: null });
    expect(row.status).toBe('draft');
  });

  it('un administrateur modifie un personnage ; les champs changés sont journalisés', async () => {
    const key = newKey();
    await createAv(admin, key);
    const row = await updateAv(admin, key, { name_fr: 'Nouveau nom', sort_order: 3 });
    expect(row).toMatchObject({ name_fr: 'Nouveau nom', sort_order: 3 });
    const log = await audit(key);
    expect(log.at(-1)!.action).toBe('avatar.updated');
    expect((log.at(-1)!.details.fields as string[]).sort()).toEqual(['name_fr', 'sort_order']);
  });

  it('modifier un personnage inexistant est refusé', async () => {
    await expect(updateAv(admin, 'inexistant')).rejects.toThrow(/avatar_not_found/);
  });
});

describe('activation et désactivation', () => {
  it('un brouillon complet devient actif et est alors proposé aux joueurs', async () => {
    const key = newKey();
    await createAv(admin, key);
    const row = await setStatus(admin, key, 'active');
    expect(row).toMatchObject({ status: 'active', is_active: true });
    expect(await visibleKeys(player)).toContain(key);
    expect(await visibleKeys(null)).toContain(key);
    expect((await audit(key)).at(-1)).toMatchObject({ action: 'avatar.status_changed', details: { from: 'draft', to: 'active' } });
  });

  it('un personnage sans visuel ne peut pas être activé', async () => {
    const key = newKey();
    await createAv(admin, key, { image_path: null });
    await expect(setStatus(admin, key, 'active')).rejects.toThrow(/avatar_incomplete/);
  });

  it('un personnage actif ne peut pas perdre son visuel', async () => {
    const key = newKey();
    await createAv(admin, key);
    await setStatus(admin, key, 'active');
    await expect(updateAv(admin, key, { image_path: null })).rejects.toThrow(/avatar_incomplete/);
  });

  it('désactiver retire le personnage de la liste des joueurs ; on peut le réactiver', async () => {
    const key = newKey();
    await createAv(admin, key);
    await setStatus(admin, key, 'active');
    await setStatus(admin, key, 'inactive');
    expect(await visibleKeys(player)).not.toContain(key);
    await setStatus(admin, key, 'active');
    expect(await visibleKeys(player)).toContain(key);
  });

  it('refuse le retour au brouillon et les statuts inconnus', async () => {
    const key = newKey();
    await createAv(admin, key);
    for (const s of ['draft', 'archived', null]) await expect(setStatus(admin, key, s)).rejects.toThrow(/avatar_invalid_status/);
  });

  it('impossible de retirer le DERNIER personnage de départ actif (inscription bloquée sinon)', async () => {
    // État isolé : on désactive tous les personnages de départ sauf un.
    const keep = newKey();
    await createAv(admin, keep);
    await setStatus(admin, keep, 'active');
    const others = await t.db.query<{ key: string }>(`select key from public.avatar_catalog where is_starter and is_active and key <> $1`, [keep]);
    for (const { key } of others.rows) await setStatus(admin, key, 'inactive');
    await expect(setStatus(admin, keep, 'inactive')).rejects.toThrow(/avatar_last_active_starter/);
    await expect(updateAv(admin, keep, { is_starter: false })).rejects.toThrow(/avatar_last_active_starter/);
    // Rien n'a changé (transaction annulée).
    expect(await visibleKeys(player)).toContain(keep);
    // Les personnages de développement (sans nom ni visuel) ne sont PAS réactivables par le
    // back-office (avatar_incomplete) : on les rétablit par écriture privilégiée.
    await expect(setStatus(admin, others.rows[0]!.key, 'active')).rejects.toThrow(/avatar_incomplete/);
    await t.db.query(`update public.avatar_catalog set status = 'active' where key = any($1)`, [others.rows.map((r) => r.key)]);
  });
});

describe('permissions : seuls les administrateurs gèrent le catalogue', () => {
  it.each([
    ['joueur ordinaire', () => player],
    ['modérateur (lecture seule)', () => moderator],
    ['administrateur suspendu', () => suspended],
  ])('%s : création, modification et changement de statut refusés', async (_label, who) => {
    await expect(createAv(who(), newKey())).rejects.toThrow(/forbidden/);
    await expect(updateAv(who(), 'dev_starter_a')).rejects.toThrow(/forbidden/);
    await expect(setStatus(who(), 'dev_starter_a', 'inactive')).rejects.toThrow(/forbidden/);
  });

  it('un visiteur non connecté ne peut appeler aucune fonction d’administration', async () => {
    await expect(t.as(null, () => t.db.query(`select public.admin_set_avatar_status('dev_starter_a', 'inactive')`))).rejects.toThrow(
      /permission denied/,
    );
  });

  it('aucun client ne peut écrire directement dans le catalogue', async () => {
    for (const uid of [player, admin]) {
      await expect(t.as(uid, () => t.db.query(`update public.avatar_catalog set is_active = false where key = 'dev_starter_a'`))).rejects.toThrow(
        /permission denied/,
      );
      await expect(
        t.as(uid, () => t.db.query(`insert into public.avatar_catalog (key, is_starter) values ('pirate', true)`)),
      ).rejects.toThrow(/permission denied/);
      await expect(t.as(uid, () => t.db.query(`delete from public.avatar_catalog where key = 'dev_starter_a'`))).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it('les colonnes de traçabilité (auteurs) ne sont pas lisibles par les clients', async () => {
    await expect(t.as(player, () => t.db.query('select created_by from public.avatar_catalog'))).rejects.toThrow(/permission denied/);
  });

  it('le journal d’audit ne peut pas être modifié', async () => {
    await expect(t.db.query(`delete from public.audit_logs where target_type = 'avatar'`)).rejects.toThrow(/audit_logs_are_append_only/);
  });
});

describe('joueur : choix du personnage', () => {
  it('le joueur ne voit que les personnages actifs', async () => {
    const keys = await visibleKeys(player);
    const all = await t.db.query<{ key: string; is_active: boolean }>('select key, is_active from public.avatar_catalog');
    expect(keys.sort()).toEqual(all.rows.filter((r) => r.is_active).map((r) => r.key).sort());
  });

  it('sélectionne un autre personnage actif ; le choix est conservé (nouvelle lecture = reconnexion)', async () => {
    const res = await changeAvatar(player, 'dev_starter_b');
    expect(res.avatar_key).toBe('dev_starter_b');
    expect(await myAvatar(player)).toBe('dev_starter_b');
  });

  it.each([
    ['désactivé', 'legacy_off'],
    ['inexistant', 'inexistant'],
    ['non « de départ » (cosmétique)', 'dev_cosmetic_hat'],
    ['vide', null],
  ])('refuse un personnage %s', async (_label, key) => {
    await expect(changeAvatar(player, key)).rejects.toThrow(/invalid_avatar/);
    expect(await myAvatar(player)).toBe('dev_starter_b');
  });

  it('refuse un brouillon, même si sa clé est connue', async () => {
    const key = newKey();
    await createAv(admin, key);
    await expect(changeAvatar(player, key)).rejects.toThrow(/invalid_avatar/);
  });

  it('le joueur ne peut pas modifier directement son avatar_key, ni le profil d’un autre', async () => {
    await expect(
      t.as(player, () => t.db.query(`update public.profiles set avatar_key = 'legacy_off' where id = $1`, [player])),
    ).rejects.toThrow(/permission denied/);
    // La fonction ne travaille que sur le profil de l'appelant (auth.uid()).
    await changeAvatar(player, 'dev_starter_a');
    expect(await myAvatar(other)).toBe('dev_starter_a');
    await changeAvatar(other, 'dev_starter_b');
    expect(await myAvatar(player)).toBe('dev_starter_a');
    const n = await t.as(player, () => t.db.query(`select count(*)::int n from public.profiles`));
    expect((n.rows[0] as { n: number }).n).toBe(1); // ne lit que son propre profil
  });

  it('sans profil ou sans session : refus clair', async () => {
    const noProfile = await t.createUser(`sans-profil-${++seq}@example.test`);
    await expect(changeAvatar(noProfile, 'dev_starter_a')).rejects.toThrow(/profile_not_found/);
    await expect(t.as(null, () => t.db.query(`select public.change_my_avatar('dev_starter_a')`))).rejects.toThrow(/permission denied/);
  });

  it('personnage désactivé après coup : le profil et sa progression sont conservés', async () => {
    const key = newKey();
    await createAv(admin, key);
    await setStatus(admin, key, 'active');
    await changeAvatar(other, key);
    await setStatus(admin, key, 'inactive');
    const p = await t.as(other, () => t.db.query<{ pseudonym: string; avatar_key: string; welcome_pack_granted_at: Date | null }>(
      'select pseudonym, avatar_key, welcome_pack_granted_at from public.profiles where id = $1', [other],
    ));
    expect(p.rows[0]).toMatchObject({ pseudonym: 'Joueur_B', avatar_key: key });
    expect(p.rows[0]!.welcome_pack_granted_at).not.toBeNull();
    // Il peut ensuite choisir un personnage disponible.
    await changeAvatar(other, 'dev_starter_a');
    expect(await myAvatar(other)).toBe('dev_starter_a');
  });

  it('la création de profil refuse aussi un personnage désactivé (fonction existante inchangée)', async () => {
    const u = await t.createUser(`nouveau-${++seq}@example.test`);
    await expect(
      t.as(u, () => t.db.query(`select public.create_my_profile('Nouveau_1', 'CE', 'fr', 'legacy_off')`)),
    ).rejects.toThrow(/invalid_avatar/);
  });
});
