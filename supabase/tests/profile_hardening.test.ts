import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Revue technique du 4/12/2026 — tentatives de contournement de la création de profil.
 * Chaque test reproduit une attaque ou une situation limite constatée pendant la revue.
 */
let t: TestDb;

const create = (pseudo: string | null, region: string | null = 'LT', locale: string | null = 'fr', avatar: string | null = 'dev_starter_a') =>
  t.db.query(`select * from public.create_my_profile($1, $2, $3, $4)`, [pseudo, region, locale, avatar]);
const available = (uid: string, p: string) =>
  t.as(uid, () => t.db.query<{ a: boolean }>('select public.is_pseudonym_available($1) a', [p])).then((r) => r.rows[0]!.a);

beforeAll(async () => {
  t = await createTestDb();
});

describe('noms réservés : contournements', () => {
  let u: string;
  beforeAll(async () => {
    u = await t.createUser('contournement@example.test');
  });

  it.each([
    ['Ádmin', 'accent'],
    ['ADMÍN', 'majuscules + accent'],
    ['Stäff', 'tréma'],
    ['Suppört', 'tréma'],
    ['Modèrateur', 'accent différent de la liste'],
  ])('refuse « %s » (%s)', async (pseudo) => {
    expect(await available(u, pseudo)).toBe(false);
    await expect(t.as(u, () => create(pseudo))).rejects.toThrow(/pseudonym_reserved/);
  });

  it.each([
    ['аdmin', 'a cyrillique'],
    ['ѕupport', 's cyrillique'],
    ['ｓｕｐｐｏｒｔ', 'pleine chasse'],
    ['admińx', 'accent combinant isolé'],
    ['١٢٣abc', 'chiffres arabes'],
    ['αdmin', 'alpha grec'],
  ])('refuse les sosies visuels « %s » (%s)', async (pseudo) => {
    expect(await available(u, pseudo)).toBe(false);
    await expect(t.as(u, () => create(pseudo))).rejects.toThrow(/pseudonym_invalid/);
  });

  it('accepte les lettres des langues camerounaises (ɓ ɗ ə ɛ ɔ ŋ)', async () => {
    expect(await available(u, 'Ɓɔŋgɛ_ɗə')).toBe(true);
  });

  it('la base refuse un nom réservé même pour une écriture privilégiée (hors fonctions)', async () => {
    const v = await t.createUser('privilegie@example.test');
    await expect(
      t.db.query(`insert into public.profiles (id, pseudonym, region_code, avatar_key) values ($1, 'Ádmin', 'CE', 'dev_starter_a')`, [v]),
    ).rejects.toThrow(/pseudonym_reserved/);
    await expect(
      t.db.query(`insert into public.profiles (id, pseudonym, region_code, avatar_key) values ($1, 'аdmin', 'CE', 'dev_starter_a')`, [v]),
    ).rejects.toThrow(/profiles_pseudonym_format/);
  });

  it('la base refuse de renommer un profil existant en nom réservé', async () => {
    const w = await t.createUser('renomme@example.test');
    await t.as(w, () => create('Renomme_1'));
    await expect(t.db.query(`update public.profiles set pseudonym = 'Suppört' where id = $1`, [w])).rejects.toThrow(/pseudonym_reserved/);
    await expect(t.as(w, () => t.db.query(`select public.change_my_pseudonym('ROOT')`))).rejects.toThrow(/pseudonym_reserved/);
  });
});

describe('paramètres manquants ou falsifiés', () => {
  let u: string;
  beforeAll(async () => {
    u = await t.createUser('params@example.test');
  });

  it.each([
    [[null, 'LT', 'fr', 'dev_starter_a'], 'pseudonym_invalid'],
    [['Param_1', null, 'fr', 'dev_starter_a'], 'invalid_region'],
    [['Param_1', 'LT', null, 'dev_starter_a'], 'invalid_locale'],
    [['Param_1', 'LT', 'FR', 'dev_starter_a'], 'invalid_locale'],
    [['Param_1', 'LT', 'fr', null], 'invalid_avatar'],
    [['Param_1', 'lt', 'fr', 'dev_starter_a'], 'invalid_region'],
  ] as const)('%j → %s', async (args, error) => {
    await expect(t.as(u, () => create(...(args as [string, string, string, string])))).rejects.toThrow(new RegExp(error));
  });

  it('refuse un personnage désactivé', async () => {
    await t.db.query(`insert into public.avatar_catalog (key, is_starter, is_active) values ('dev_starter_off', true, false)`);
    await expect(t.as(u, () => create('Param_2', 'LT', 'fr', 'dev_starter_off'))).rejects.toThrow(/invalid_avatar/);
  });

  it('un visiteur anonyme ne peut ni créer un profil ni sonder les pseudonymes', async () => {
    await expect(t.as(null, () => create('Anonyme_1'))).rejects.toThrow(/permission denied/);
    await expect(t.as(null, () => t.db.query(`select public.is_pseudonym_available('abc')`))).rejects.toThrow(/permission denied/);
  });

  it('un jeton sans utilisateur (sub vide) est refusé', async () => {
    await t.db.exec('set role authenticated');
    try {
      await expect(create('SansSub_1')).rejects.toThrow(/not_authenticated/);
    } finally {
      await t.db.exec('reset role');
    }
  });
});

describe('pack de bienvenue : une seule attribution', () => {
  /**
   * PGlite n'ouvre qu'une connexion : la concurrence est reproduite par un déclencheur de test
   * qui insère la ligne « concurrente » juste avant l'insertion de la fonction, c'est-à-dire
   * après ses vérifications préalables — exactement la fenêtre d'une vraie course.
   */
  let a: string;
  let b: string;
  let c: string;
  beforeAll(async () => {
    a = await t.createUser('course-a@example.test');
    b = await t.createUser('course-b@example.test');
    c = await t.createUser('course-c@example.test');
    await t.db.exec(`
      create function public._test_race() returns trigger language plpgsql as $f$
      begin
        if new.pseudonym = 'Course_Meme_Compte' then
          insert into public.profiles (id, pseudonym, region_code, avatar_key, welcome_pack_granted_at)
          values (new.id, 'Course_Gagnant', 'CE', 'dev_starter_a', now());
        elsif new.pseudonym = 'Course_Pseudo' then
          insert into public.profiles (id, pseudonym, region_code, avatar_key, welcome_pack_granted_at)
          values ('${c}', 'COURSE_PSEUDO', 'CE', 'dev_starter_a', now());
        end if;
        return new;
      end $f$;
      create trigger _test_race before insert on public.profiles
        for each row execute function public._test_race();`);
  });

  it('deux créations simultanées pour le même compte : une seule réussit, code métier correct', async () => {
    await expect(t.as(a, () => create('Course_Meme_Compte'))).rejects.toThrow(/profile_already_exists/);
    // La ligne « gagnante » simulée vit dans la même transaction que l'appel perdant et est
    // donc annulée avec lui ; dans une vraie course, elle serait validée par l'autre
    // transaction. L'essentiel : jamais deux profils (donc deux packs) pour un compte.
    const rows = await t.db.query<{ n: number }>('select count(*)::int n from public.profiles where id = $1', [a]);
    expect(rows.rows[0]!.n).toBe(0);
    // Le compte peut ensuite créer normalement son unique profil.
    await t.as(a, () => create('Course_Ensuite'));
    await expect(t.as(a, () => create('Course_Encore'))).rejects.toThrow(/profile_already_exists/);
  });

  it('même pseudonyme demandé simultanément par deux comptes : code pseudonym_taken', async () => {
    await expect(t.as(b, () => create('Course_Pseudo'))).rejects.toThrow(/pseudonym_taken/);
    const rows = await t.db.query('select 1 from public.profiles where id = $1', [b]);
    expect(rows.rows).toHaveLength(0); // aucun profil, donc aucun pack pour le perdant
  });

  it('une requête répétée ne réattribue pas le pack et ne change pas sa date', async () => {
    const d = await t.createUser('repete@example.test');
    await t.as(d, () => create('Repete_1'));
    const before = await t.db.query<{ g: Date }>('select welcome_pack_granted_at g from public.profiles where id = $1', [d]);
    for (let i = 0; i < 3; i++) {
      await expect(t.as(d, () => create(`Repete_${i + 2}`))).rejects.toThrow(/profile_already_exists/);
    }
    const after = await t.db.query<{ g: Date; p: string }>('select welcome_pack_granted_at g, pseudonym p from public.profiles where id = $1', [d]);
    expect(after.rows[0]!.g).toEqual(before.rows[0]!.g);
    expect(after.rows[0]!.p).toBe('Repete_1');
  });

  it('un joueur ne peut pas supprimer son profil pour en recréer un (et un nouveau pack)', async () => {
    const e = await t.createUser('supprime@example.test');
    await t.as(e, () => create('Supprime_1'));
    await expect(t.as(e, () => t.db.query('delete from public.profiles where id = $1', [e]))).rejects.toThrow(/permission denied/);
    await expect(t.as(e, () => t.db.query('update public.profiles set welcome_pack_granted_at = null'))).rejects.toThrow(/permission denied/);
    await expect(t.as(e, () => t.db.query(`update public.profiles set id = gen_random_uuid()`))).rejects.toThrow(/permission denied/);
  });

  it('changement de pseudonyme simultané vers un nom libre : code pseudonym_taken', async () => {
    const f = await t.createUser('renom-f@example.test');
    const g = await t.createUser('renom-g@example.test');
    await t.as(f, () => create('Renom_F'));
    await t.as(g, () => create('Renom_G'));
    // Course : un autre joueur prend « Cible_Libre » entre la vérification et la mise à jour.
    await t.db.exec(`
      create function public._test_race_rename() returns trigger language plpgsql as $f$
      begin
        if new.new_pseudonym = 'Cible_Libre' then
          update public.profiles set pseudonym = 'cible_libre' where id = '${g}';
        end if;
        return new;
      end $f$;
      create trigger _test_race_rename before insert on public.pseudonym_history
        for each row execute function public._test_race_rename();`);
    await expect(t.as(f, () => t.db.query(`select public.change_my_pseudonym('Cible_Libre')`))).rejects.toThrow(/pseudonym_taken/);
    const rows = await t.db.query<{ p: string }>('select pseudonym p from public.profiles where id = $1', [f]);
    expect(rows.rows[0]!.p).toBe('Renom_F');
  });
});

describe('fonctions internes', () => {
  it('ne sont pas appelables par les clients', async () => {
    const u = await t.createUser('interne@example.test');
    for (const sql of [
      `select public._is_reserved_pseudonym('admin')`,
      `select public.pseudonym_fold('Ádmin')`,
    ]) {
      await expect(t.as(u, () => t.db.query(sql))).rejects.toThrow(/permission denied/);
    }
  });
});
