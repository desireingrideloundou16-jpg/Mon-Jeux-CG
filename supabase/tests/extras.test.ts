import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';
import { validateIndependently } from './support/editorial';
import { TEST_POINT, loadTestBoundaries } from './support/playable';

/**
 * Migration 0017 : personnalisation, défis collectifs, retour, vie contre publicité vérifiée,
 * collections, mini-jeux. Base de test SANS `devlocal`. Données et barèmes de TEST.
 */
let t: TestDb;
let admin: string;
let moderator: string;
let sourceId: string;
let seq = 0;
const n = () => ++seq;
type Json = Record<string, any>;
const q1 = async <T = Json>(uid: string | null, sql: string, params: unknown[] = []) => (await t.as(uid, () => t.db.query<T>(sql, params))).rows[0]!;
const exec = (uid: string | null, sql: string, params: unknown[] = []) => t.as(uid, () => t.db.query(sql, params));
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await q1<{ r: Json }>(uid, `select public.${fn}(${ph}) as r`, args)).r;
};
const setting = (key: string, value: unknown) => priv('update public.app_settings set value = $2 where key = $1', [key, JSON.stringify(value)]);
const uuid = () => crypto.randomUUID();
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);
const coins = async (uid: string) => (await rpc(uid, 'get_my_progress')).coins as number;
const give = (uid: string, xp: number, c: number) => priv(`select public._grant($1, $2, $3, null, 'mission_reward', 'test', $4, $4)`, [uid, xp, c, `test:${uuid()}`]);

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}
async function newPlayer(region = 'CE') {
  const i = n();
  const id = await t.createUser(`extras${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, $2, 'fr')`, [`Extras_${i}`, region]));
  return id;
}
async function newQuestion(category: string, format: 'mcq' | 'true_false' = 'mcq', destination: string | null = null) {
  const i = n();
  const { id } = await q1<{ id: string }>(
    admin,
    `insert into public.questions (format, difficulty, category_key, region_code, destination_id, origin, prompt_fr, prompt_en, explanation_fr, explanation_en, fact_fr, fact_en)
     values ($1, 'easy', $2, case when $5::uuid is null then 'CE' end, $5, 'human', $3, $4, 'Explication de test.', 'Test explanation.', 'Fait de test.', 'Test fact.') returning id`,
    [format, category, `Question de test ${i} ?`, `Test question ${i}?`, destination],
  );
  const count = format === 'true_false' ? 2 : 4;
  for (let p = 1; p <= count; p++)
    await exec(admin, 'insert into public.question_options (question_id, position, label_fr, label_en, is_correct) values ($1, $2, $3, $4, $5)', [
      id, p, `Proposition ${p}`, `Option ${p}`, p === 1,
    ]);
  await exec(admin, 'insert into public.question_sources (question_id, source_id) values ($1, $2)', [id, sourceId]);
  // Circuit éditorial réel : avis et validation par d'autres membres que l'auteur (migration 0031).
  await validateIndependently(t, id);
  return id;
}
async function playAll(uid: string, attempt: string, ok = true) {
  for (let k = 0; k < 50; k++) {
    const nx = await rpc(uid, 'quiz_next_question', [attempt]);
    if (nx.attempt.status !== 'in_progress' || !nx.question) return nx.attempt;
    const pos = nx.question.position as number;
    const [key] = await priv<{ c: string; o: string[] }>('select correct_option_id c, option_order o from public.quiz_attempt_questions where attempt_id = $1 and position = $2', [attempt, pos]);
    const r = await rpc(uid, 'quiz_submit_answer', [attempt, pos, ok ? key!.c : key!.o.find((x) => x !== key!.c)!]);
    if (r.attempt.status !== 'in_progress') return r.attempt;
  }
}
async function categoryGame(uid: string, ok = true) {
  const s = await rpc(uid, 'quiz_start_category', ['geography', uuid()]);
  return playAll(uid, s.attempt.id, ok);
}

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.extras@example.test', 'admin');
  moderator = await member('modo.extras@example.test', 'moderator');
  sourceId = (await q1<{ id: string }>(admin, `insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).id;
  await loadTestBoundaries(t, sourceId);
  for (let i = 0; i < 3; i++) await newQuestion('geography');
  for (let i = 0; i < 2; i++) await newQuestion('history', 'true_false');
  await setting('calendar_rules', { timezone: 'Africa/Douala', week_starts_on: 1 });
  await setting('category_quiz_rules', { question_count: 2, pass_threshold: null });
  await setting('progression_rules', { level_xp_thresholds: [0, 100, 200] });
}, 60_000);

describe('Quiz Coins : vies et aides uniquement', () => {
  it('aucun cosmétique, aucun autre objet en vente, aucun autre débit de Quiz Coins', async () => {
    for (const rel of ['cosmetics', 'player_cosmetics', 'player_equipment', 'avatar_catalog', 'friend_requests', 'direct_messages']) {
      expect((await priv(`select to_regclass('public.' || $1)::text r`, [rel]))[0]!.r).toBeNull();
    }
    for (const fn of ['cosmetic_buy', 'cosmetics_catalog', 'change_my_avatar', 'friend_request', 'message_send', 'presence_ping', 'admin_create_avatar']) {
      expect([fn, (await priv(`select count(*)::int n from pg_proc where proname = $1`, [fn]))[0]!.n]).toEqual([fn, 0]);
    }
    expect(await err(priv(`insert into public.item_catalog (key, kind, name_fr, name_en) values ('chapeau', 'quiz_bonus', 'Chapeau', 'Hat')`))).toMatch(/item_catalog_aids_only/);
    const p = await newPlayer();
    await give(p, 0, 50);
    expect(await err(priv(`insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key)
      values ($1, 'coins', -10, 'decoration_purchase', 'shop', 'x', 'test-debit')`, [p]))).toMatch(/reward_ledger_coins_spend/);
    expect(await coins(p)).toBe(50);
  });
});

describe('défis collectifs', () => {
  it('total de tous les joueurs (ou d’une région), contribution minimale, réclamation unique', async () => {
    const start = new Date(Date.now() - 60_000).toISOString();
    const end = new Date(Date.now() + 3_600_000).toISOString();
    const { id } = await q1<{ id: string }>(admin,
      `insert into public.collective_challenges (title_fr, title_en, metric, target, min_contribution, reward_coins, reward_items, starts_at, ends_at, is_published)
       values ('Défi de test', 'Test challenge', 'correct_answers', 3, 1, 15, '{"hint": 1}', $1, $2, true) returning id`, [start, end]);
    const { id: regional } = await q1<{ id: string }>(admin,
      `insert into public.collective_challenges (title_fr, title_en, metric, target, region_code, starts_at, ends_at, is_published)
       values ('Défi régional de test', 'Regional test', 'attempts_played', 1, 'LT', $1, $2, true) returning id`, [start, end]);
    expect(await err(exec(admin, `insert into public.collective_challenges (title_fr, title_en, metric, target, reward_items, starts_at, ends_at) values ('a', 'b', 'attempts_played', 1, '{"inconnu": 1}', $1, $2)`, [start, end]))).toBe('invalid_reward');
    const a = await newPlayer('CE');
    const b = await newPlayer('CE');
    const lazy = await newPlayer('CE');
    await categoryGame(a);
    const mine = (await rpc(a, 'collective_challenges_list')).find((c: Json) => c.id === id);
    expect(mine).toMatchObject({ total: 2, reached: false, my_contribution: 2, claimable: false, state: 'open' });
    expect(await err(rpc(a, 'collective_claim', [id]))).toBe('challenge_not_claimable');
    await categoryGame(b);
    const before = await coins(a);
    const after = await rpc(a, 'collective_claim', [id]);
    expect(after).toMatchObject({ reached: true, claimed: true, claimable: false });
    expect(await coins(a)).toBe(before + 15);
    expect(await err(rpc(a, 'collective_claim', [id]))).toBe('challenge_not_claimable');
    expect(await err(rpc(lazy, 'collective_claim', [id]))).toBe('challenge_not_claimable'); // aucune contribution
    const reg = (await rpc(a, 'collective_challenges_list')).find((c: Json) => c.id === regional);
    expect(reg).toMatchObject({ total: 0, eligible_region: false, my_contribution: 0 });
    expect((await rpc(moderator, 'admin_extras_status')).collective[id]).toMatchObject({ claims: 1 });
  });
});

describe('récompense de retour', () => {
  it('désactivée par défaut ; offre détectée après absence, réclamée une fois', async () => {
    const p = await newPlayer();
    await rpc(p, 'activity_ping');
    expect((await rpc(p, 'comeback_status')).enabled).toBe(false);
    expect(await err(rpc(p, 'comeback_claim'))).toBe('comeback_disabled');
    await setting('comeback_rules', { inactive_days: 7, xp: 0, coins: 25, items: { hint: 1 }, claim_days: 7 });
    try {
      expect((await rpc(p, 'activity_ping')).comeback).toBe(false); // vient de jouer : pas d'absence
      await priv(`update public.player_activity set last_seen_at = now() - interval '10 days' where player_id = $1`, [p]);
      expect((await rpc(p, 'activity_ping')).comeback).toBe(true);
      const st = await rpc(p, 'comeback_status');
      expect(st.offer.days_away).toBe(10);
      expect(st.reward).toMatchObject({ coins: 25 });
      const before = await coins(p);
      await rpc(p, 'comeback_claim');
      expect(await coins(p)).toBe(before + 25);
      expect(await err(rpc(p, 'comeback_claim'))).toBe('no_comeback_offer');
      expect((await rpc(p, 'activity_ping')).comeback).toBe(false);
    } finally {
      await setting('comeback_rules', { inactive_days: null, xp: 0, coins: 0, items: {}, claim_days: 7 });
    }
  });
});

describe('vie contre publicité', () => {
  it('jamais sans régie ni vérification serveur ; une vérification = une vie ; plafond quotidien', async () => {
    const p = await newPlayer();
    const other = await newPlayer();
    expect((await rpc(p, 'ad_status')).enabled).toBe(false);
    const [v1] = await priv<{ id: string }>(`insert into public.ad_verifications (player_id, provider, provider_event_id) values ($1, 'regie_test', 'evt-1') returning id`, [p]);
    expect(await err(rpc(p, 'ad_life_claim', [v1!.id]))).toBe('ads_disabled');
    await setting('ad_rules', { provider: 'regie_test', daily_cap: 1 });
    // Régie seule : toujours fermé tant qu'aucune audience n'est déclarée (migration 0030).
    expect(await err(rpc(p, 'ad_life_claim', [v1!.id]))).toBe('ads_disabled');
    await setting('ad_audience_rules', { audience: 'adults', max_content_rating: 'T', personalized_min_age_band: null });
    try {
      expect(await err(exec(p, `insert into public.ad_verifications (player_id, provider, provider_event_id) values ($1, 'regie_test', 'triche')`, [p]))).toMatch(/permission denied/);
      expect(await err(rpc(p, 'ad_life_claim', [v1!.id]))).toBe('lives_full');
      await rpc(p, 'get_my_lives');
      await priv(`update public.player_lives set lives = 1, regen_anchor = now() where player_id = $1`, [p]);
      expect(await err(rpc(other, 'ad_life_claim', [v1!.id]))).toBe('ad_not_verified');
      expect((await rpc(p, 'ad_life_claim', [v1!.id])).lives.current).toBe(2);
      expect(await err(rpc(p, 'ad_life_claim', [v1!.id]))).toBe('ad_already_used');
      const [v2] = await priv<{ id: string }>(`insert into public.ad_verifications (player_id, provider, provider_event_id) values ($1, 'regie_test', 'evt-2') returning id`, [p]);
      expect(await err(rpc(p, 'ad_life_claim', [v2!.id]))).toBe('ad_daily_cap');
      expect(await rpc(p, 'ad_status')).toMatchObject({ enabled: true, used_today: 1 });
    } finally {
      await setting('ad_rules', { provider: null, daily_cap: null });
      await setting('ad_audience_rules', { audience: null, max_content_rating: 'T', personalized_min_age_band: null });
    }
  });
});

describe('collections', () => {
  it('cartes débloquées par le jeu, image après vérification des droits, récompense une fois', async () => {
    await exec(admin, `insert into public.collections (key, title_fr, title_en, reward_coins, is_published) values ('test_col', 'Collection de test', 'Test collection', 40, true)`);
    await exec(admin, `insert into public.collection_cards (key, collection_key, name_fr, name_en, description_fr, image_path, image_rights_verified, unlock_kind, unlock_ref, unlock_count)
                       values ('test_carte_geo', 'test_col', 'Carte géographie', 'Geography card', 'Description de test', 'collections/test/carte.webp', true, 'category_correct', 'geography', 2)`);
    await exec(admin, `insert into public.collection_cards (key, collection_key, name_fr, name_en, image_path, unlock_kind, unlock_count)
                       values ('test_carte_niv', 'test_col', 'Carte niveau', 'Level card', 'collections/test/niveau.webp', 'level_reached', 2)`);
    expect(await err(exec(admin, `insert into public.collection_cards (key, collection_key, name_fr, name_en, unlock_kind) values ('x_bad', 'test_col', 'a', 'b', 'category_correct')`))).toMatch(/collection_cards_ref/);
    const p = await newPlayer();
    let col = (await rpc(p, 'collections_overview')).find((c: Json) => c.key === 'test_col');
    expect(col).toMatchObject({ unlocked: 0, total: 2, claimed: false });
    expect(col.cards[0]).toMatchObject({ unlocked: false, progress: 0, image_path: null, description: null });
    expect(col.cards[0].unlock_label.fr).toBeTruthy();
    expect(await err(rpc(p, 'collection_claim', ['test_col']))).toBe('collection_incomplete');
    await categoryGame(p);
    await give(p, 150, 0);
    col = (await rpc(p, 'collections_overview')).find((c: Json) => c.key === 'test_col');
    expect(col.unlocked).toBe(2);
    expect(col.cards[0]).toMatchObject({ unlocked: true, image_path: 'collections/test/carte.webp', description: { fr: 'Description de test' } });
    expect(col.cards[1]).toMatchObject({ unlocked: true, image_path: null }); // droits non vérifiés
    const before = await coins(p);
    expect((await rpc(p, 'collection_claim', ['test_col'])).claimed).toBe(true);
    expect(await coins(p)).toBe(before + 40);
    expect(await err(rpc(p, 'collection_claim', ['test_col']))).toBe('collection_already_claimed');
  });
});

describe('mini-jeux', () => {
  const KEYS = ['mystery_map', 'who_am_i', 'chronology', 'flags_symbols', 'photo', 'true_false'];
  const closed = (k: string) => ({ key: k, question_count: null, enabled: false, reward: { xp: 0, coins: 0 }, rewarded_today: false });

  it('fermés par défaut ; Vrai ou faux express : questions du bon format, aucune vie perdue', async () => {
    const p = await newPlayer();
    const cat = await rpc(p, 'minigames_catalog');
    expect(cat.map((c: Json) => c.key)).toEqual(KEYS);
    for (const c of cat) expect(c).toMatchObject(closed(c.key));
    expect(cat.find((c: Json) => c.key === 'true_false').available).toBe(2);
    expect(await err(rpc(p, 'quiz_start_minigame', ['true_false', uuid()]))).toBe('minigame_disabled');
    expect(await err(rpc(p, 'quiz_start_minigame', ['inconnu', uuid()]))).toBe('invalid_request');
    await setting('minigame_rules', { true_false: { question_count: 2 }, photo: { question_count: 3 } });
    expect((await rpc(p, 'minigames_catalog')).find((c: Json) => c.key === 'true_false').enabled).toBe(true);
    expect(await err(rpc(p, 'quiz_start_minigame', ['photo', uuid()]))).toBe('not_enough_questions');
    const s = await rpc(p, 'quiz_start_minigame', ['true_false', uuid()]);
    expect(s.attempt).toMatchObject({ mode: 'minigame', minigame_key: 'true_false', question_count: 2 });
    const formats = await priv(`select q.format from public.quiz_attempt_questions aq join public.questions q on q.id = aq.question_id where aq.attempt_id = $1`, [s.attempt.id]);
    expect(formats.every((f) => f.format === 'true_false')).toBe(true);
    const end = await playAll(p, s.attempt.id, false);
    expect(end.status).toBe('passed'); // aucun seuil
    expect((await rpc(p, 'get_my_lives')).current).toBe(3);
    expect((await rpc(p, 'minigame_result', [s.attempt.id])).reward).toEqual({ xp: 0, coins: 0 }); // récompense non définie
    expect(await err(exec(admin, `insert into public.quiz_attempts (player_id, mode, request_id, question_count) values ($1, 'minigame', $2, 1)`, [p, uuid()]))).toMatch(/permission denied|quiz_attempts_minigame/);
  });

  it('questions rattachées par l’équipe ; Carte mystère : point vérifié ; récompense une fois par jour', async () => {
    const i = n();
    const { id: dest } = await q1<{ id: string }>(
      admin,
      `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en,
         latitude, longitude, coordinates_source_id, coordinates_verified, on_map)
       values ($1, 'CE', '{tourist_site}', $2, $2, 'Résumé de test.', 'Test summary.', $3, $4, $5, true, true) returning id`,
      [`extras-map-${i}`, `Destination test ${i}`, TEST_POINT.latitude, TEST_POINT.longitude, sourceId],
    );
    await exec(admin, 'insert into public.destination_sources (destination_id, source_id) values ($1, $2)', [dest, sourceId]);
    await exec(admin, `update public.destinations set status = 'published' where id = $1`, [dest]);
    const ids: string[] = [];
    for (let k = 0; k < 2; k++) {
      ids.push(await newQuestion('geography', 'mcq', dest));
    }
    const who = await newQuestion('history');
    const p = await newPlayer();
    // Rattachement : administrateur uniquement ; le modérateur lit.
    expect(await err(exec(moderator, `insert into public.minigame_questions (minigame_key, question_id) values ('who_am_i', $1)`, [who]))).toMatch(/row-level security/);
    expect((await exec(p, `select * from public.minigame_questions`)).rows).toHaveLength(0); // joueur : rien (RLS)
    for (const id of ids) await exec(admin, `insert into public.minigame_questions (minigame_key, question_id) values ('mystery_map', $1)`, [id]);
    await exec(admin, `insert into public.minigame_questions (minigame_key, question_id) values ('who_am_i', $1)`, [who]);
    expect((await q1<{ n: number }>(moderator, 'select count(*)::int n from public.minigame_questions')).n).toBeGreaterThanOrEqual(3);
    expect(await err(exec(admin, `insert into public.minigame_questions (minigame_key, question_id) values ('photo', $1)`, [who]))).toMatch(/minigame_questions_minigame_key_check/);

    await setting('minigame_rules', { mystery_map: { question_count: 2, reward_xp: 30, reward_coins: 10 }, who_am_i: { question_count: 1 } });
    try {
      const cat = await rpc(p, 'minigames_catalog');
      expect(cat.find((c: Json) => c.key === 'mystery_map')).toMatchObject({ available: 2, enabled: true, reward: { xp: 30, coins: 10 }, rewarded_today: false });
      expect(cat.find((c: Json) => c.key === 'who_am_i')).toMatchObject({ available: 1, enabled: true });

      const s = await rpc(p, 'quiz_start_minigame', ['mystery_map', uuid()]);
      expect(await err(rpc(p, 'minigame_map_point', [s.attempt.id, 1]))).toBe('not_found'); // question pas encore servie
      const nx = await rpc(p, 'quiz_next_question', [s.attempt.id]);
      expect(await rpc(p, 'minigame_map_point', [s.attempt.id, nx.question.position])).toEqual({ latitude: TEST_POINT.latitude, longitude: TEST_POINT.longitude });
      const other = await newPlayer();
      expect(await err(rpc(other, 'minigame_map_point', [s.attempt.id, nx.question.position]))).toBe('not_found');
      const xp0 = (await rpc(p, 'get_my_progress')).xp as number;
      const c0 = await coins(p);
      await playAll(p, s.attempt.id);
      const res = await rpc(p, 'minigame_result', [s.attempt.id]);
      expect(res).toMatchObject({ reward: { xp: 30, coins: 10 }, rewarded_today: true, attempt: { correct_count: 2 } });
      expect(await coins(p)).toBe(c0 + 10);
      expect((await rpc(p, 'get_my_progress')).xp).toBe(xp0 + 30);
      // Deuxième partie le même jour : jouable, sans nouvelle récompense.
      const s2 = await rpc(p, 'quiz_start_minigame', ['mystery_map', uuid()]);
      await playAll(p, s2.attempt.id);
      expect((await rpc(p, 'minigame_result', [s2.attempt.id])).reward).toEqual({ xp: 0, coins: 0 });
      expect(await coins(p)).toBe(c0 + 10);
      // Partie abandonnée : aucune récompense.
      const q = await newPlayer();
      const s3 = await rpc(q, 'quiz_start_minigame', ['mystery_map', uuid()]);
      await rpc(q, 'quiz_abandon_attempt', [s3.attempt.id]);
      expect((await rpc(q, 'minigames_catalog')).find((c: Json) => c.key === 'mystery_map').rewarded_today).toBe(false);
    } finally {
      await setting('minigame_rules', Object.fromEntries(KEYS.map((k) => [k, { question_count: null, reward_xp: 0, reward_coins: 0 }])));
    }
  });
});

describe('cartes : rareté, type, catégorie', () => {
  it('exposées au joueur ; valeurs contrôlées', async () => {
    await exec(admin, `insert into public.collections (key, title_fr, title_en, is_published) values ('test_rare', 'Rareté', 'Rarity', true)`);
    await exec(admin, `insert into public.collection_cards (key, collection_key, name_fr, name_en, unlock_kind, unlock_count, card_type, rarity, category_key, region_code)
                       values ('test_legend', 'test_rare', 'Légende', 'Legend', 'level_reached', 1, 'monument_site', 'legendary', 'history', 'CE')`);
    expect(await err(exec(admin, `update public.collection_cards set rarity = 'mythique' where key = 'test_legend'`))).toMatch(/rarity_check/);
    expect(await err(exec(admin, `update public.collection_cards set card_type = 'vehicule' where key = 'test_legend'`))).toMatch(/card_type_check/);
    const p = await newPlayer();
    const col = (await rpc(p, 'collections_overview')).find((c: Json) => c.key === 'test_rare');
    expect(col.cards[0]).toMatchObject({ rarity: 'legendary', card_type: 'monument_site', region_code: 'CE', category: { key: 'history' } });
  });
});

describe('défis collectifs : classement', () => {
  it('contributeurs classés, régions, blocages respectés', async () => {
    const { id } = await q1<{ id: string }>(admin, `insert into public.collective_challenges (title_fr, title_en, metric, target, starts_at, ends_at, is_published)
      values ('Classement', 'Ranking', 'attempts_played', 100, now() - interval '1 hour', now() + interval '1 day', true) returning id`);
    const a = await newPlayer('CE');
    const b = await newPlayer('LT');
    await categoryGame(a);
    await categoryGame(a);
    await categoryGame(b);
    const r = await rpc(a, 'collective_challenge_ranking', [id]);
    const mine = r.entries.find((e: Json) => e.me);
    expect(mine).toMatchObject({ contribution: 2, region_code: 'CE' });
    expect(r.me.contribution).toBe(2);
    expect(r.entries.find((e: Json) => !e.me && e.region_code === 'LT')).toBeTruthy();
    expect(r.regions.find((g: Json) => g.region_code === 'LT').contribution).toBeGreaterThanOrEqual(1);
    expect(r.challenge.my_contribution).toBe(2);
    const bName = (await priv<{ pseudonym: string }>('select pseudonym from public.profiles where id = $1', [b]))[0]!.pseudonym;
    expect(r.entries.some((e: Json) => e.pseudonym === bName)).toBe(true);
    await rpc(a, 'player_block', [bName]);
    expect((await rpc(a, 'collective_challenge_ranking', [id])).entries.some((e: Json) => e.pseudonym === bName)).toBe(false);
    expect(await err(rpc(a, 'collective_challenge_ranking', [uuid()]))).toBe('challenge_not_found');
  });
});
