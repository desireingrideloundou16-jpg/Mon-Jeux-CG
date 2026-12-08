import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Script de configuration des 18 paramètres validés (docs/infrastructure/parametres-preproduction.sql),
 * exécuté tel quel sur des bases PGlite TEMPORAIRES reconstruites depuis les migrations. Aucun projet
 * distant n'est concerné. Vérifie : exécution complète, valeurs lues par le serveur, badges réels,
 * idempotence, refus (DÉMO, références absentes, montants négatifs, nombres nuls, répartition,
 * date de saison) et annulation complète en cas d'erreur.
 */
const here = fileURLToPath(new URL('.', import.meta.url));
const SCRIPT = readFileSync(join(here, '..', '..', 'docs', 'infrastructure', 'parametres-preproduction.sql'), 'utf8');
const KEYS = ['calendar_rules', 'shop_rules', 'quiz_reward_rules', 'progression_rules', 'daily_rules', 'streak_rules',
  'daily_challenge_rules', 'category_quiz_rules', 'duel_rules', 'live_duel_rules', 'minigame_rules', 'level_rewards',
  'comeback_rules', 'season_rules', 'league_rules', 'regional_ranking_rules', 'honorary_title_rules', 'content_targets'];
const BADGES = ['serie_7_jours', 'serie_15_jours', 'serie_30_jours'];
type Json = Record<string, any>;

interface Options { launch?: string | null; withoutSeason?: boolean; replaceDifferent?: boolean; edit?: [string | RegExp, string][] }

function scriptText(o: Options = {}) {
  let s = SCRIPT;
  if (o.launch) s = s.replace(/(c_lancement_beta\s+date\s+:= )null;/, `$1date '${o.launch}';`);
  if (o.withoutSeason) s = s.replace(/(c_sans_saison\s+boolean := )false;/, '$1true;');
  if (o.replaceDifferent) s = s.replace(/(c_remplacer_valeurs_differentes boolean := )false;/, '$1true;');
  for (const [from, to] of o.edit ?? []) {
    const next = s.replace(from, to);
    if (next === s) throw new Error(`modification de test sans effet : ${String(from)}`);
    s = next;
  }
  return s;
}

/** Exécute le script ; en cas d'erreur, termine la transaction comme le ferait l'éditeur SQL. */
async function runScript(t: TestDb, o: Options = {}): Promise<string> {
  try {
    await t.db.exec(scriptText(o));
    return 'ok';
  } catch (e) {
    await t.db.exec('rollback');
    return (e as Error).message;
  }
}

async function snapshot(t: TestDb) {
  const settings = (await t.db.query<{ key: string; value: Json; updated_at: string }>(
    'select key, value, updated_at from public.app_settings where key = any($1) order by key', [KEYS])).rows;
  const badges = (await t.db.query('select key, is_active from public.badges order by key')).rows;
  return { settings, badges };
}

const value = async (t: TestDb, key: string) =>
  (await t.db.query<{ value: Json }>('select value from public.app_settings where key = $1', [key])).rows[0]!.value;
const one = async <T = any>(t: TestDb, sql: string, params: unknown[] = []) => Object.values((await t.db.query<Json>(sql, params)).rows[0]!)[0] as T;

/** Date de lancement de test : dans `days` jours (heure de Douala), au format AAAA-MM-JJ. */
const launchIn = (t: TestDb, days: number) =>
  one<string>(t, `select to_char((now() at time zone 'Africa/Douala')::date + $1::integer, 'YYYY-MM-DD')`, [days]);

describe('script des 18 paramètres : base neuve', () => {
  let t: TestDb;
  let launch: string;
  beforeAll(async () => {
    t = await createTestDb();
    launch = await launchIn(t, 3);
  }, 120_000);

  it('base neuve : les 18 paramètres sont « en attente » et les badges de série inactifs', async () => {
    const s = await snapshot(t);
    expect(s.settings.map((r) => r.key)).toEqual([...KEYS].sort());
    expect(s.badges.filter((b: Json) => BADGES.includes(b.key))).toEqual(BADGES.map((key) => ({ key, is_active: false })).sort((a, b) => a.key.localeCompare(b.key)));
    expect((await value(t, 'calendar_rules')).timezone).toBeNull();
    expect((await value(t, 'season_rules')).start_at).toBeNull();
  });

  it('sans date de lancement : refus, aucune modification', async () => {
    const before = await snapshot(t);
    expect(await runScript(t)).toMatch(/parametres_refuses.*date de lancement de la bêta absente/);
    expect(await snapshot(t)).toEqual(before);
  });

  it('exécution complète : valeurs validées, badges réels activés, saison au premier lundi', async () => {
    expect(await runScript(t, { launch })).toBe('ok');
    expect(await value(t, 'calendar_rules')).toEqual({ timezone: 'Africa/Douala', week_starts_on: 1 });
    expect(await value(t, 'shop_rules')).toEqual({ life_price_coins: 100, item_prices: { fifty_fifty: 50, hint: 30 } });
    expect(await value(t, 'quiz_reward_rules')).toEqual({ destination_first_pass_xp: 100, destination_first_pass_coins: 50 });
    const thresholds = (await value(t, 'progression_rules')).level_xp_thresholds as number[];
    expect(thresholds).toHaveLength(50);
    expect([thresholds[0], thresholds[1], thresholds[49]]).toEqual([0, 80, 38960]);
    expect(new Set(thresholds).size).toBe(50);
    expect(thresholds.every((x, i) => i === 0 || x > thresholds[i - 1]!)).toBe(true);
    const daily = await value(t, 'daily_rules');
    expect(daily.after_last).toBe('restart');
    expect(daily.streak_rewards.map((r: Json) => r.coins)).toEqual([10, 15, 20, 25, 30, 40, 50]);
    expect(daily.streak_rewards[6].items).toEqual({ hint: 1 });
    expect(JSON.stringify(daily)).not.toMatch(/cards|d[eé]mo/i);
    expect((await value(t, 'streak_rules')).milestones).toEqual([
      { day: 2, coins: 20 },
      { day: 7, coins: 50, badge: 'serie_7_jours' },
      { day: 15, badge: 'serie_15_jours' },
      { day: 30, coins: 200, items: { hint: 2, fifty_fifty: 2 }, badge: 'serie_30_jours' },
    ]);
    expect(await value(t, 'daily_challenge_rules')).toEqual({ question_count: 5, reward_xp: 50, reward_coins: 20 });
    expect(await value(t, 'category_quiz_rules')).toEqual({ question_count: 5, pass_threshold: null });
    expect(await value(t, 'duel_rules')).toEqual({ question_count: 5, expiry_hours: 48, max_pending: 5, win_xp: 50, win_coins: 20 });
    expect(await value(t, 'live_duel_rules')).toEqual({ invite_seconds: 300, countdown_seconds: 10, max_duration_seconds: 240, speed_max_ratio: 0.25 });
    const mg = await value(t, 'minigame_rules');
    expect(Object.keys(mg).sort()).toEqual(['chronology', 'flags_symbols', 'mystery_map', 'photo', 'true_false', 'who_am_i']);
    for (const k of Object.keys(mg)) expect(mg[k]).toEqual({ question_count: 3, reward_xp: 20, reward_coins: 5 });
    const levels = (await value(t, 'level_rewards')).levels as Json[];
    expect(levels.map((l) => [l.level, l.coins])).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map((l) => [l, 10 * l]));
    expect(levels.every((l) => JSON.stringify(l.items) === '{"hint":1}')).toBe(true);
    expect(await value(t, 'comeback_rules')).toEqual({ inactive_days: 7, xp: 30, coins: 50, items: { hint: 1 }, claim_days: 7 });
    const season = await value(t, 'season_rules');
    expect(season.length_days).toBe(30);
    expect(season.league_thresholds).toEqual([0, 500, 1500, 3000, 6000, 10000]);
    expect(Object.fromEntries(Object.entries(season.league_rewards).map(([k, r]: [string, any]) => [k, r.coins])))
      .toEqual({ bronze: 10, silver: 25, gold: 50, platinum: 100, diamond: 200, legend: 400 });
    expect((await value(t, 'league_rules')).maintenance_points).toEqual([0, 250, 750, 1500, 3000, 5000]);
    expect(await value(t, 'regional_ranking_rules')).toEqual({ top_n: 10, min_players: 3 });
    const titles = await value(t, 'honorary_title_rules');
    expect(titles.legend).toEqual({ min_titles: 6 });
    for (const k of ['historian', 'geography_master', 'sport_expert', 'music_memory', 'cultural_ambassador', 'film_buff']) {
      expect(titles[k]).toMatchObject({ min_correct: 50, min_accuracy: 70 });
    }
    const targets = await value(t, 'content_targets');
    expect(Object.values(targets.by_category as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(10000);
    expect(Object.values(targets.by_region as Record<string, number>).reduce((a, b) => a + b, 0) + targets.national).toBe(10000);

    // Badges réels activés ; début de saison = lundi, au plus 6 jours après le lancement, 00:00 à Douala.
    expect((await t.db.query('select key from public.badges where is_active order by key')).rows.map((r: Json) => r.key))
      .toEqual(['serie_15_jours', 'serie_30_jours', 'serie_7_jours']);
    expect(season.start_at).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00\+01:00$/);
    const start = season.start_at.slice(0, 10);
    expect(await one(t, `select extract(isodow from $1::date)::integer`, [start])).toBe(1);
    const gap = await one<number>(t, `select $1::date - $2::date`, [start, launch]);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(7);
    expect(await one(t, `select public._season_start() = ($1::date::timestamp at time zone 'Africa/Douala')`, [start])).toBe(true);
  });

  it('ré-exécution : rien ne change (idempotence, dates de mise à jour comprises)', async () => {
    const before = await snapshot(t);
    expect(await runScript(t, { launch })).toBe('ok');
    expect(await snapshot(t)).toEqual(before);
  });

  it('le jeu lit les valeurs : calendrier, série avec badge réel, mini-jeux, ligues', async () => {
    const id = await t.createUser('param.joueur@example.test');
    await t.as(id, () => t.db.query(`select public.create_my_profile('Param_Joueur', 'CE', 'fr')`));
    const rpc = async (fn: string) => (await t.as(id, () => t.db.query<{ r: Json }>(`select public.${fn}() as r`))).rows[0]!.r;
    const status = await rpc('daily_status');
    expect(status.enabled).toBe(true);
    expect(status.cycle_length).toBe(7);
    expect(status.milestones.map((m: Json) => [m.day, m.reward.badge?.key ?? null]))
      .toEqual([[2, null], [7, 'serie_7_jours'], [15, 'serie_15_jours'], [30, 'serie_30_jours']]);
    // 7 jours de suite : le badge réel est attribué une seule fois.
    for (let d = 0; d < 7; d++) {
      if (d > 0) {
        await t.db.query(`update public.daily_claims set day = day - 1, claimed_at = claimed_at - interval '1 day' where player_id = $1`, [id]);
        for (const tbl of ['reward_ledger', 'inventory_ledger'])
          await t.db.query(`update public.${tbl} set idempotency_key = idempotency_key || ':j' || id where player_id = $1 and (idempotency_key like 'daily:%' or idempotency_key like 'streak:%')`, [id]);
      }
      await rpc('daily_claim');
    }
    expect((await t.db.query('select badge_key from public.player_badges where player_id = $1', [id])).rows).toEqual([{ badge_key: 'serie_7_jours' }]);
    // Mini-jeux : configurés (3 questions), mais fermés sans questions publiées (photo comprise).
    const catalog = await rpc('minigames_catalog') as unknown as Json[];
    expect(catalog.map((m) => [m.key, m.question_count, m.enabled])).toEqual(
      ['mystery_map', 'who_am_i', 'chronology', 'flags_symbols', 'photo', 'true_false'].map((k) => [k, 3, false]));
    expect(catalog[0]!.reward).toEqual({ xp: 20, coins: 5 });
    // Ligues : montée par les seuils saisonniers, maintien par les points de maintien (séries distinctes).
    const move = (league: string, pts: number) => one(t, `select public._league_move($1, $2)`, [league, pts]);
    expect(await move('silver', 1500)).toBe('promoted');
    expect(await move('silver', 250)).toBe('maintained');
    expect(await move('silver', 249)).toBe('relegated');
    expect(await move('bronze', 0)).toBe('maintained');
    expect(await move('legend', 5000)).toBe('maintained');
    expect(await move('legend', 4999)).toBe('relegated');
  });
});

describe('script des 18 paramètres : refus et annulation', () => {
  let t: TestDb;
  let launch: string;
  beforeAll(async () => {
    t = await createTestDb();
    launch = await launchIn(t, 3);
  }, 120_000);

  const refused = async (o: Options, pattern: RegExp) => {
    const before = await snapshot(t);
    expect(await runScript(t, { launch, ...o })).toMatch(pattern);
    expect(await snapshot(t)).toEqual(before);
  };

  it('carte « DÉMO » ajoutée au calendrier : refus', () =>
    refused({ edit: [['{"coins": 20}, {"coins": 25}', '{"coins": 20, "cards": ["demo_carte_calendrier"]}, {"coins": 25}']] },
      /référence « DÉMO ».*daily_rules : aucune carte.*carte absente du catalogue : demo_carte_calendrier/));

  it('badge « DÉMO » : refus (et le catalogue réel refuse un badge « DÉMO »)', async () => {
    await refused({ edit: [['"badge": "serie_7_jours"', '"badge": "demo_serie_7"']] }, /référence « DÉMO ».*badge serie_7_jours non référencé.*absent du catalogue.*demo_serie_7/);
    expect(await t.db.query(`insert into public.badges (key, kind, name_fr, name_en) values ('faux_demo', 'badge', '[DÉMO] Faux', 'Fake')`).then(() => 'ok', (e: Error) => e.message))
      .toMatch(/demo_content_forbidden/);
  });

  it('référence de récompense manquante ou de mauvais type : refus', async () => {
    await refused({ edit: [['"day": 15, "badge": "serie_15_jours"', '"day": 15, "badge": "serie_15_jour"']] }, /badge serie_15_jours non référencé.*absent du catalogue.*serie_15_jour\b/);
    await refused({ edit: [['"items": {"hint": 2, "fifty_fifty": 2}', '"items": {"hint": 2, "vie_gratuite": 2}']] }, /objet absent du catalogue : vie_gratuite/);
  });

  it('montant négatif : refus', () =>
    refused({ edit: [['"win_xp": 50, "win_coins": 20', '"win_xp": 50, "win_coins": -20']] }, /valeur numérique négative/));

  it('nombre de questions nul : refus', async () => {
    await refused({ edit: [['"question_count": 5, "reward_xp": 50', '"question_count": null, "reward_xp": 50']] }, /daily_challenge_rules : nombre de questions nul/);
    await refused({ edit: [['"photo":         {"question_count": 3', '"photo":         {"question_count": 0']] }, /mini-jeu photo : nombre de questions nul/);
  });

  it('répartition éditoriale différente de 10 000 : refus', async () => {
    await refused({ edit: [['"arts": 600, "religion": 400, "cinema": 400}', '"arts": 600, "religion": 400, "cinema": 401}']] }, /par catégorie doit totaliser 10 000/);
    await refused({ edit: [['"national": 3000}', '"national": 2999}']] }, /régions \+ national doivent totaliser 10 000/);
  });

  it('bonus de rapidité au-delà de 25 % ou seuils incohérents : refus', async () => {
    await refused({ edit: [['"speed_max_ratio": 0.25', '"speed_max_ratio": 0.5']] }, /bonus de rapidité supérieur à 25 %/);
    await refused({ edit: [['[0, 250, 750, 1500, 3000, 5000]', '[0, 600, 750, 1500, 3000, 5000]']] }, /league_rules : 6 points de maintien/);
  });

  it('date de lancement passée : refus', () => refused({ launch: '2026-01-05' }, /début de saison calculé \(2026-01-05\) déjà passé/));

  it('valeur modifiée entre-temps par l’équipe : refus, sauf remplacement explicitement autorisé', async () => {
    await t.db.query(`update public.app_settings set value = '{"life_price_coins": 120, "item_prices": {"fifty_fifty": 50, "hint": 30}}' where key = 'shop_rules'`);
    await refused({}, /shop_rules : valeur actuelle différente/);
    expect(await runScript(t, { launch, replaceDifferent: true })).toBe('ok');
    expect((await value(t, 'shop_rules')).life_price_coins).toBe(100);
  });
});

describe('script des 18 paramètres : sans date, puis avec date ; annulation après écriture', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  }, 120_000);

  it('c_sans_saison : 17 paramètres configurés, saisons désactivées ; la date s’ajoute ensuite', async () => {
    expect(await runScript(t, { withoutSeason: true })).toBe('ok');
    const season = await value(t, 'season_rules');
    expect(season.start_at).toBeNull();
    expect(season.league_thresholds).toEqual([0, 500, 1500, 3000, 6000, 10000]);
    expect(await one(t, 'select public._season_start()')).toBeNull();
    expect((await value(t, 'calendar_rules')).timezone).toBe('Africa/Douala');
    expect(await runScript(t, { withoutSeason: true, launch: await launchIn(t, 2) })).toMatch(/c_sans_saison = true alors qu'une date/);
    expect(await runScript(t, { launch: await launchIn(t, 2) })).toBe('ok');
    expect(await one(t, 'select public._season_start() is not null')).toBe(true);
  });

  it('erreur détectée après les écritures (contrôle final) : tout est annulé, badges compris', async () => {
    const fresh = await createTestDb();
    await fresh.db.exec(`create or replace function public._comeback_days() returns integer language sql stable set search_path = '' as $$ select 3 $$`);
    const before = await snapshot(fresh);
    expect(await runScript(fresh, { launch: await launchIn(fresh, 3) })).toMatch(/contrôle : récompense de retour/);
    expect(await snapshot(fresh)).toEqual(before);
    expect((await fresh.db.query('select count(*)::integer n from public.badges where is_active')).rows[0]).toEqual({ n: 0 });
    await fresh.db.close();
  }, 120_000);

  it('clé app_settings absente : refus avant toute écriture', async () => {
    const fresh = await createTestDb();
    await fresh.db.exec(`delete from public.app_settings where key = 'league_rules'`);
    expect(await runScript(fresh, { launch: await launchIn(fresh, 3) })).toMatch(/clé app_settings absente : league_rules/);
    expect((await fresh.db.query('select count(*)::integer n from public.badges where is_active')).rows[0]).toEqual({ n: 0 });
    await fresh.db.close();
  }, 120_000);
});
