import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Migration 0024 : indicateurs du back-office calculés uniquement à partir d'événements réels,
 * données minimales, lecture agrégée réservée aux administrateurs.
 */
let t: TestDb;
let admin: string;
let moderator: string;
let seq = 0;
type Json = Record<string, any>;
const q1 = async <T = Json>(uid: string | null, sql: string, params: unknown[] = []) => (await t.as(uid, () => t.db.query<T>(sql, params))).rows[0]!;
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await q1<{ r: Json }>(uid, `select public.${fn}(${ph}) as r`, args)).r;
};
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);
const today = async () => (await priv<{ d: string }>(`select public._game_day(now())::text as d`))[0]!.d;

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}
async function newPlayer(region = 'CE') {
  const i = ++seq;
  const id = await t.createUser(`stats${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, $2, 'fr')`, [`Stats_${i}`, region]));
  return id;
}
/** Partie terminée (mode catégorie) commencée il y a `daysAgo` jours. */
const game = (player: string, status: 'passed' | 'failed' | 'abandoned', daysAgo = 0) =>
  priv(
    `insert into public.quiz_attempts (player_id, mode, category_key, request_id, status, question_count, pass_threshold, started_at, finished_at)
     values ($1, 'category', 'history', gen_random_uuid(), $2, 5, 4, now() - make_interval(days => $3) - interval '3 minutes',
             now() - make_interval(days => $3))`,
    [player, status, daysAgo],
  );

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('stats-admin@example.test', 'admin');
  moderator = await member('stats-mod@example.test', 'moderator');
});

describe('activité et événements techniques', () => {
  it('ouvrir le jeu enregistre un seul jour d’activité par joueur (jour du jeu)', async () => {
    const p = await newPlayer();
    await rpc(p, 'activity_ping');
    await rpc(p, 'activity_ping');
    const rows = await priv(`select day::text, pings from public.player_activity_days where player_id = $1`, [p]);
    expect(rows).toEqual([{ day: await today(), pings: 2 }]);
  });

  it('l’écran de fin de la session précédente est enregistré, mais seulement s’il est valide', async () => {
    const p = await newPlayer();
    await rpc(p, 'activity_ping', ['quiz']);
    await rpc(p, 'activity_ping', ['<script>']);
    await rpc(p, 'activity_ping', [null]);
    const rows = await priv(`select kind, code, screen from public.client_events where player_id = $1`, [p]);
    expect(rows).toEqual([{ kind: 'exit', code: 'session_end', screen: 'quiz' }]);
  });

  it('erreurs : codes de la liste fermée uniquement, plafonnées par jour, jamais lisibles par les joueurs', async () => {
    const p = await newPlayer();
    expect(await rpc(p, 'log_client_error', ['network', 'quiz'])).toEqual({ recorded: true });
    expect(await err(rpc(p, 'log_client_error', ['Failed to fetch https://x', 'quiz']))).toContain('invalid_event');
    for (let i = 0; i < 60; i++) await rpc(p, 'log_client_error', ['network', 'quiz']);
    expect((await priv(`select count(*)::int as n from public.client_events where player_id = $1`, [p]))[0]!.n).toBe(50);
    expect((await q1(p, `select count(*)::int as n from public.client_events`)).n).toBe(0);
    expect((await q1(p, `select count(*)::int as n from public.player_activity_days`)).n).toBe(0);
    expect(await err(rpc(null, 'log_client_error', ['network', 'quiz']))).not.toBe('ok');
  });
});

describe('admin_analytics', () => {
  it('réservé aux administrateurs (ni joueurs ni modérateurs)', async () => {
    const p = await newPlayer();
    expect(await err(rpc(p, 'admin_analytics', [30]))).toContain('forbidden');
    expect(await err(rpc(moderator, 'admin_analytics', [30]))).toContain('forbidden');
    expect(await err(rpc(admin, 'admin_analytics', [30]))).toBe('ok');
  });

  it('reflète exactement les événements enregistrés (aucune valeur inventée)', async () => {
    const before = await rpc(admin, 'admin_analytics', [30]);
    const a = await newPlayer('LT');
    const b = await newPlayer('LT');
    await rpc(a, 'activity_ping');
    await game(a, 'passed');
    await game(a, 'failed');
    await game(b, 'abandoned');
    await rpc(b, 'log_client_error', ['no_lives', 'quiz']);

    const s = await rpc(admin, 'admin_analytics', [30]);
    expect(s.today).toBe(await today());
    expect(s.acquisition.signups_completed - before.acquisition.signups_completed).toBe(2);
    expect(s.acquisition.signups_by_region).toContainEqual({ region: 'LT', count: 2 });
    expect(s.engagement.dau - before.engagement.dau).toBe(2);
    expect(s.engagement.games_finished - before.engagement.games_finished).toBe(3);
    expect(s.engagement.daily).toHaveLength(30);
    expect(s.engagement.daily.at(-1).games - before.engagement.daily.at(-1).games).toBe(3);
    expect(s.engagement.avg_game_seconds).toBe(180);
    expect(s.engagement.by_mode).toContainEqual({ mode: 'category', games: expect.any(Number), passed: expect.any(Number) });
    expect(s.quality.first_games - before.quality.first_games).toBe(2);
    expect(s.quality.first_games_passed - before.quality.first_games_passed).toBe(1);
    expect(s.quality.games_abandoned - before.quality.games_abandoned).toBe(1);
    expect(s.quality.errors).toContainEqual({ code: 'no_lives', screen: 'quiz', count: 1 });
    // Aucune régie connectée : aucune publicité proposée, aucun revenu affiché.
    expect(s.monetization).toMatchObject({ provider: null, ads_offered: 0, ads_verified: 0, ads_rewarded: 0, revenue: null });
  });

  it('rétention J1 : un joueur inscrit hier et revenu aujourd’hui compte comme retenu', async () => {
    const p = await newPlayer();
    const q = await newPlayer();
    await priv(`update public.profiles set created_at = now() - interval '1 day' where id = any($1)`, [[p, q]]);
    const before = (await rpc(admin, 'admin_analytics', [30])).retention.cohorts[0];
    await rpc(p, 'activity_ping');
    const after = (await rpc(admin, 'admin_analytics', [30])).retention.cohorts[0];
    expect(after.day_n).toBe(1);
    expect(after.cohort).toBe(before.cohort);
    expect(after.retained - before.retained).toBe(1);
  });

  it('fenêtre bornée entre 7 et 365 jours', async () => {
    expect((await rpc(admin, 'admin_analytics', [1])).days).toBe(7);
    expect((await rpc(admin, 'admin_analytics', [5000])).days).toBe(365);
  });
});

describe('droits des fonctions', () => {
  it('visiteur anonyme : seules les fonctions publiques voulues sont exécutables', async () => {
    const rows = await priv<{ f: string }>(
      `select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')
       order by 1`,
    );
    // media_is_public : booléen par chemin, utilisé par la politique de lecture Storage (migration 0027).
    expect(rows.map((r) => r.f)).toEqual(['featured_photos(text)', 'media_is_public(text,text)', 'quiz_rules()']);
  });

  it('aucune fonction interne privilégiée (préfixe _, SECURITY DEFINER) n’est exécutable par un joueur', async () => {
    const rows = await priv(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and left(p.proname, 1) = '_' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')`,
    );
    expect(rows).toEqual([]);
  });
});
