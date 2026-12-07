import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Migration 0011 : progression calculée par le serveur et refus des données de démonstration.
 * Base de test SANS le schéma `devlocal` : même situation qu'un projet Supabase réel.
 */
let t: TestDb;
let player: string;
let admin: string;

const progress = async (uid: string) => (await t.as(uid, () => t.db.query<{ r: Record<string, unknown> }>('select public.get_my_progress() as r'))).rows[0]!.r;
const reward = (kind: string, amount: number, key: string, reason = 'test_reward') =>
  t.db.query(`insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key) values ($1, $2, $3, $5, 'test', 'x', $4)`, [
    player, kind, amount, key, reason,
  ]);
const setThresholds = (v: unknown) => t.db.query(`update public.app_settings set value = $1::jsonb where key = 'progression_rules'`, [JSON.stringify({ level_xp_thresholds: v })]);

beforeAll(async () => {
  t = await createTestDb();
  player = await t.createUser('joueur@example.test');
  await t.as(player, () => t.db.query(`select public.create_my_profile('Joueur_P', 'CE', 'fr')`));
  admin = await t.createUser('admin@example.test');
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, 'admin', 'active')`, [admin]);
});

describe('progression du joueur', () => {
  it('barèmes en attente : 0 XP, 0 pièce, niveaux désactivés (aucune valeur inventée)', async () => {
    const rules = (await t.db.query<{ value: unknown }>(`select value from public.app_settings where key in ('progression_rules', 'quiz_reward_rules') order by key`)).rows;
    expect(rules.map((r) => r.value)).toEqual([{ level_xp_thresholds: [] }, { destination_first_pass_xp: 0, destination_first_pass_coins: 0 }]);
    expect(await progress(player)).toMatchObject({ xp: 0, coins: 0, level: null, levels_defined: false, next_level_xp: null });
  });

  it('niveau calculé depuis le journal des récompenses et des seuils configurables', async () => {
    await reward('xp', 120, 'k1');
    await reward('coins', 30, 'k2');
    await reward('coins', -10, 'k3', 'shop_purchase'); // dépense (vie ou aide) : le solde est la somme du journal
    await setThresholds([0, 100, 250]);
    expect(await progress(player)).toMatchObject({ xp: 120, coins: 20, level: 2, level_xp_start: 100, next_level_xp: 250, levels_defined: true });
    await setThresholds([0, 50, 100]);
    expect(await progress(player)).toMatchObject({ level: 3, next_level_xp: null });
  });

  it('configuration incohérente : niveaux désactivés plutôt qu’un niveau faux', async () => {
    for (const bad of [[10, 100], [0, 100, 100], ['x'], 'texte']) {
      await setThresholds(bad);
      expect(await progress(player), JSON.stringify(bad)).toMatchObject({ level: null, levels_defined: false });
    }
  });

  it('lecture seule, réservée au joueur connecté avec un profil', async () => {
    await expect(t.as(null, () => t.db.query('select public.get_my_progress()'))).rejects.toThrow();
    const noProfile = await t.createUser('sansprofil@example.test');
    await expect(t.as(noProfile, () => t.db.query('select public.get_my_progress()'))).rejects.toThrow(/profile_not_found/);
    await expect(t.as(player, () => t.db.query(`insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key) values ($1, 'xp', 5, 'triche', 'x', 'x', 'z')`, [player]))).rejects.toThrow();
  });
});

describe('données de démonstration refusées hors du backend local', () => {
  it('destination, source et question marquées « démo » : refusées même pour un administrateur', async () => {
    const asAdmin = (sql: string, p: unknown[] = []) => t.as(admin, () => t.db.query(sql, p));
    await expect(asAdmin(`insert into public.destinations (slug, region_code, categories, name_fr, name_en) values ('demo-locale-x', 'CE', '{city}', 'X', 'X')`)).rejects.toThrow(/demo_content_forbidden/);
    await expect(asAdmin(`insert into public.content_sources (kind, title) values ('other', 'DÉMONSTRATION — test')`)).rejects.toThrow(/demo_content_forbidden/);
    await expect(
      asAdmin(`insert into public.questions (format, difficulty, category_key, region_code, origin, prompt_fr, prompt_en) values ('mcq', 'easy', 'culture', 'CE', 'human', '[DÉMO] x ?', 'x?')`),
    ).rejects.toThrow(/demo_content_forbidden/);
    // Même par l'administration de la base (import SQL direct).
    await expect(t.db.query(`insert into public.destinations (slug, region_code, categories, name_fr, name_en) values ('demo-locale-y', 'CE', '{city}', 'Y', 'Y')`)).rejects.toThrow(/demo_content_forbidden/);
    // Un contenu ordinaire n'est pas concerné.
    await asAdmin(`insert into public.destinations (slug, region_code, categories, name_fr, name_en) values ('demonstration-culinaire', 'CE', '{city}', 'Z', 'Z')`);
  });
});
