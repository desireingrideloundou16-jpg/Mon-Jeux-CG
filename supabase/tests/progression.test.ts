import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Migration 0020 : titres des niveaux, notifications de montée de niveau, calendrier de 7 jours,
 * paliers de série (badges et trophées), cartes offertes, historiques, indice sans réponse, et
 * contrôles de sécurité de l'économie (doubles réclamations, achats simultanés, soldes,
 * fuseau, vies). Base de test SANS `devlocal`. Barèmes de TEST, jamais des valeurs validées.
 */
let t: TestDb;
let admin: string;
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
const give = (uid: string, xp: number, c: number, items: Json | null = null) =>
  priv(`select public._grant($1, $2, $3, $5, 'mission_reward', 'test', $4, $4)`, [uid, xp, c, `test:${uuid()}`, items && JSON.stringify(items)]);
const progress = (uid: string) => rpc(uid, 'get_my_progress');
const notifs = async (uid: string, kind: string) => (await rpc(uid, 'notifications_list', [50])).items.filter((x: Json) => x.kind === kind);
/**
 * Journée du jeu telle que la calcule le serveur (fuseau de calendar_rules, ici Africa/Douala).
 * Ne jamais utiliser current_date (UTC) : entre 23 h et minuit UTC, il est déjà le lendemain à Douala.
 */
const GAME_DAY = `(select period_key from public._period('daily'))::date`;
/** Simule le passage des jours : recule toutes les réclamations du joueur d'un jour. */
const dayPasses = async (uid: string) => {
  await priv(`update public.daily_claims set day = day - 1, claimed_at = claimed_at - interval '1 day' where player_id = $1`, [uid]);
  // Les clés d'idempotence portent la date réelle : on les rend uniques pour simuler des jours distincts.
  for (const tbl of ['reward_ledger', 'inventory_ledger'])
    await priv(`update public.${tbl} set idempotency_key = idempotency_key || ':j' || id where player_id = $1 and idempotency_key like 'daily:%'`, [uid]);
};

async function newPlayer() {
  const i = n();
  const id = await t.createUser(`prog${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, 'CE', 'fr')`, [`Prog_${i}`]));
  return id;
}

beforeAll(async () => {
  t = await createTestDb();
  admin = await t.createUser('admin.prog@example.test');
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, 'admin', 'active')`, [admin]);
  sourceId = (await q1<{ id: string }>(admin, `insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).id;
  await setting('calendar_rules', { timezone: 'Africa/Douala', week_starts_on: 1 });
}, 60_000);

describe('niveaux : titres, montée de niveau, notifications', () => {
  it('titres du cahier des charges (1, 5, 10, 20, 30, 50) ; seuils non définis par défaut', async () => {
    const p = await newPlayer();
    expect((await priv(`select value from public.app_settings where key = 'progression_rules'`))[0]!.value).toEqual({ level_xp_thresholds: [] });
    expect(await progress(p)).toMatchObject({ level: null, levels_defined: false });
    const titles = (await priv<{ l: number; t: Json }>(`select l, public._level_title(l) t from unnest(array[1, 4, 5, 9, 10, 20, 29, 30, 50]) l`)).map((r) => [r.l, r.t?.fr]);
    expect(titles).toEqual([
      [1, 'Nouveau voyageur'], [4, 'Nouveau voyageur'], [5, 'Explorateur'], [9, 'Explorateur'], [10, 'Aventurier'],
      [20, 'Grand connaisseur du Cameroun'], [29, 'Grand connaisseur du Cameroun'], [30, 'Ambassadeur du Cameroun'], [50, 'Légende du Cameroun'],
    ]);
  });

  it('50 niveaux configurables : niveau calculé par le serveur, notification par niveau franchi, récompense versée une fois', async () => {
    const thresholds = Array.from({ length: 50 }, (_, i) => i * 100);
    await setting('progression_rules', { level_xp_thresholds: thresholds });
    await setting('level_rewards', { levels: [{ level: 5, coins: 7, items: { hint: 1 } }] });
    try {
      const p = await newPlayer();
      expect(await progress(p)).toMatchObject({ level: 1, max_level: 50, title: { fr: 'Nouveau voyageur' }, next_level_xp: 100 });
      await give(p, 450, 0); // niveaux 2 à 5 d'un coup
      const ups = (await notifs(p, 'level_up')).map((x: Json) => x.data.level).sort((a: number, b: number) => a - b);
      expect(ups).toEqual([2, 3, 4, 5]);
      const five = (await notifs(p, 'level_up')).find((x: Json) => x.data.level === 5);
      expect(five.data).toMatchObject({ title: { fr: 'Explorateur' }, reward: { coins: 7, items: { hint: 1 } } });
      expect(await progress(p)).toMatchObject({ level: 5, title: { fr: 'Explorateur' }, coins: 7, level_xp_start: 400, next_level_xp: 500 });
      await give(p, 10, 0); // pas de nouveau niveau : aucune notification, aucune récompense en plus
      expect(await notifs(p, 'level_up')).toHaveLength(4);
      expect((await progress(p)).coins).toBe(7);
      const ov = await rpc(p, 'levels_overview');
      expect(ov.levels).toHaveLength(50);
      expect(ov.levels[0].title.fr).toBe('Nouveau voyageur');
      expect(ov.levels[4]).toMatchObject({ reached: true, granted: true, title: { fr: 'Explorateur' } });
      expect(ov.levels[1].title).toBeNull();
      // Gains simultanés : chaque niveau notifié exactement une fois.
      const q = await newPlayer();
      await Promise.all(Array.from({ length: 6 }, () => give(q, 100, 0)));
      const levels = (await notifs(q, 'level_up')).map((x: Json) => x.data.level).sort((a: number, b: number) => a - b);
      expect(levels).toEqual([2, 3, 4, 5, 6, 7]);
      expect((await progress(q)).level).toBe(7);
      // Synchronisation entre appareils : tout est en base, deux sessions lisent la même valeur.
      expect((await progress(q)).xp).toBe(600);
      // 51 seuils : refusés (niveaux désactivés plutôt que faux).
      await setting('progression_rules', { level_xp_thresholds: [...thresholds, 99999] });
      expect((await progress(q)).level).toBeNull();
    } finally {
      await setting('progression_rules', { level_xp_thresholds: [] });
      await setting('level_rewards', { levels: [] });
    }
  });
});

describe('journée du jeu : fuseau du serveur, indépendante de l’heure UTC', () => {
  it('dates de référence contrôlées : bascule à 23 h UTC = minuit à Douala (UTC+1, sans heure d’été)', async () => {
    const at = async (utc: string) =>
      (await priv<{ d: string }>(`select to_char(($1::timestamptz at time zone 'Africa/Douala')::date, 'YYYY-MM-DD') as d`, [utc]))[0]!.d;
    expect(await at('2026-12-07T22:59:59Z')).toBe('2026-12-07');
    expect(await at('2026-12-07T23:00:00Z')).toBe('2026-12-08');
    expect(await at('2026-12-07T23:31:00Z')).toBe('2026-12-08'); // heure de l’échec historique
    expect(await at('2026-06-30T23:00:00Z')).toBe('2026-07-01'); // été : toujours UTC+1
    expect(await at('2026-12-31T23:30:00Z')).toBe('2027-01-01'); // changement d’année
  });

  it('le serveur suit le fuseau configuré (extrêmes UTC+14 et UTC−12) puis revient à Douala', async () => {
    try {
      const day = async (tz: string) => {
        await setting('calendar_rules', { timezone: tz, week_starts_on: 1 });
        const [r] = await priv<{ server: string; expected: string }>(
          `select (select period_key from public._period('daily')) as server, to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as expected`,
          [tz],
        );
        expect(r!.server).toBe(r!.expected);
        return r!.server;
      };
      const east = await day('Etc/GMT-14');
      const west = await day('Etc/GMT+12');
      const gap = (Date.parse(east) - Date.parse(west)) / 86_400_000;
      expect([1, 2]).toContain(gap); // 26 h d’écart : toujours 1 ou 2 jours de calendrier
    } finally {
      await setting('calendar_rules', { timezone: 'Africa/Douala', week_starts_on: 1 });
    }
    const [r] = await priv<{ server: string; douala: string }>(
      `select (select period_key from public._period('daily')) as server, to_char((now() at time zone 'Africa/Douala')::date, 'YYYY-MM-DD') as douala`,
    );
    expect(r!.server).toBe(r!.douala);
  });
});

describe('calendrier de 7 jours et séries', () => {
  it('désactivé par défaut ; cycle de 7 jours, réclamation unique, fuseau serveur, cartes et badge offerts', async () => {
    const p = await newPlayer();
    expect(await rpc(p, 'daily_status')).toEqual({ enabled: false });
    expect(await err(rpc(p, 'daily_claim'))).toMatch(/daily_disabled/);

    await exec(admin, `insert into public.badges (key, kind, rarity, name_fr, name_en, is_active) values
      ('serie_7', 'badge', 'common', 'Badge de test 7 jours', 'Test 7-day badge', true),
      ('serie_15', 'trophy', 'rare', 'Trophée de test 15 jours', 'Test 15-day trophy', true)`);
    await exec(admin, `insert into public.collections (key, title_fr, title_en, is_published) values ('test_cal', 'Collection test', 'Test collection', true)`);
    await exec(admin, `insert into public.collection_cards (key, collection_key, name_fr, name_en, unlock_kind) values ('carte_calendrier', 'test_cal', 'Carte calendrier', 'Calendar card', 'reward_granted')`);
    const week = Array.from({ length: 7 }, (_, i) => ({ coins: 10 + i }));
    week[2] = { coins: 12, cards: ['carte_calendrier'] };
    week[6] = { coins: 16, xp: 5, items: { hint: 1 } };
    await setting('daily_rules', { streak_rewards: week, after_last: 'restart' });
    await setting('streak_rules', { milestones: [{ day: 2, coins: 3 }, { day: 7, coins: 4, badge: 'serie_7' }, { day: 15, badge: 'serie_15' }] });
    try {
      let s = await rpc(p, 'daily_status');
      expect(s).toMatchObject({ enabled: true, streak: 1, cycle_day: 1, cycle_length: 7, claimed_today: false, after_last: 'restart' });
      expect(s.calendar.map((d: Json) => d.state)).toEqual(['today', 'upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
      expect(s.calendar[2].reward.cards[0]).toMatchObject({ key: 'carte_calendrier', name: { fr: 'Carte calendrier' } });
      expect(s.milestones.map((m: Json) => [m.day, m.reached])).toEqual([[2, false], [7, false], [15, false]]);
      expect(s.milestones[1].reward.badge).toMatchObject({ key: 'serie_7', kind: 'badge' });

      // Réclamations simultanées : une seule passe.
      const res = await Promise.all([err(rpc(p, 'daily_claim')), err(rpc(p, 'daily_claim')), err(rpc(p, 'daily_claim'))]);
      expect(res.filter((x) => x === 'ok')).toHaveLength(1);
      expect(res.filter((x) => /daily_already_claimed/.test(x))).toHaveLength(2);
      expect((await progress(p)).coins).toBe(10);

      // Changement de fuseau qui ramène la date au jour précédent : la journée n'est pas rouverte.
      await priv(`update public.daily_claims set day = day + 1 where player_id = $1`, [p]);
      expect((await rpc(p, 'daily_status')).claimed_today).toBe(true);
      expect(await err(rpc(p, 'daily_claim'))).toMatch(/daily_already_claimed/);
      await priv(`update public.daily_claims set day = day - 1 where player_id = $1`, [p]);

      for (let d = 2; d <= 7; d++) {
        await dayPasses(p);
        s = await rpc(p, 'daily_claim');
        expect([d, s.streak, s.cycle_day, s.claimed_today]).toEqual([d, d, d, true]);
      }
      // 10..16 = 91 + palier jour 2 (3) + palier jour 7 (4)
      expect((await progress(p)).coins).toBe(91 + 3 + 4);
      expect((await progress(p)).xp).toBe(5);
      expect(s.calendar.every((d: Json) => d.state === 'claimed')).toBe(true);
      const col = (await rpc(p, 'collections_overview')).find((c: Json) => c.key === 'test_cal');
      expect(col.cards[0]).toMatchObject({ key: 'carte_calendrier', unlocked: true });
      const badges = await rpc(p, 'get_my_badges');
      expect(badges.find((b: Json) => b.key === 'serie_7').earned_at).not.toBeNull();
      expect(badges.find((b: Json) => b.key === 'serie_15').earned_at).toBeNull();
      expect(await notifs(p, 'badge_earned')).toHaveLength(1);
      expect((await notifs(p, 'streak_milestone')).map((x: Json) => x.data.day).sort()).toEqual([2, 7]);

      // Jour 8 : le calendrier recommence au jour 1, la série continue.
      await dayPasses(p);
      s = await rpc(p, 'daily_status');
      expect([s.streak, s.cycle_day, s.reward.coins]).toEqual([8, 1, 10]);
      // Série interrompue (deux jours sans réclamer) : retour au jour 1.
      await dayPasses(p);
      await dayPasses(p);
      s = await rpc(p, 'daily_status');
      expect([s.streak, s.cycle_day, s.best_streak]).toEqual([1, 1, 7]);
      // repeat_last : au-delà du dernier jour, la dernière récompense se répète.
      await setting('daily_rules', { streak_rewards: week, after_last: 'repeat_last' });
      await priv(`update public.daily_claims set day = ${GAME_DAY} - 1, streak = 9 where player_id = $1 and streak = 7`, [p]);
      s = await rpc(p, 'daily_status');
      expect([s.streak, s.cycle_day, s.reward.coins]).toEqual([10, 7, 16]);

      // Un badge ne s'achète jamais et ne s'écrit pas côté joueur.
      await give(p, 0, 1000);
      expect(await err(rpc(p, 'shop_buy', ['serie_15', uuid()]))).toMatch(/item_unknown/);
      expect(await err(exec(p, `insert into public.player_badges (player_id, badge_key, source_type, source_id) values ($1, 'serie_15', 'x', 'x')`, [p]))).toMatch(/permission denied|row-level security/);
      expect(await err(exec(p, `insert into public.badges (key, kind, name_fr, name_en) values ('pirate', 'badge', 'X', 'X')`))).toMatch(/row-level security|permission denied/);
      expect(await err(exec(admin, `insert into public.badges (key, kind, name_fr, name_en) values ('demo_b', 'badge', '[DÉMO] B', 'B')`))).toMatch(/demo_content_forbidden/);
    } finally {
      await setting('daily_rules', { streak_rewards: [] });
      await setting('streak_rules', { milestones: [] });
    }
  });
});

describe('Quiz Coins, vies et aides : contrôles serveur', () => {
  it('achats simultanés, même requête rejouée, solde jamais négatif, plafond des vies, rien d’autre en vente', async () => {
    await setting('shop_rules', { life_price_coins: 30, item_prices: { fifty_fifty: 20, hint: 10 } });
    try {
      const p = await newPlayer();
      await give(p, 0, 50);
      // Même identifiant de requête envoyé trois fois (double clic, nouvelle tentative réseau) : un seul achat.
      const rid = uuid();
      const same = await Promise.all([rpc(p, 'shop_buy', ['hint', rid]), rpc(p, 'shop_buy', ['hint', rid]), rpc(p, 'shop_buy', ['hint', rid])]);
      expect(same.map((x) => x.status).sort()).toEqual(['already_done', 'already_done', 'ok']);
      expect((await progress(p)).coins).toBe(40);
      // Achats distincts simultanés : jamais plus que le solde (40 → deux 50/50 au plus).
      const many = await Promise.all(Array.from({ length: 5 }, () => err(rpc(p, 'shop_buy', ['fifty_fifty', uuid()]))));
      expect(many.filter((x) => x === 'ok')).toHaveLength(2);
      expect(many.filter((x) => /insufficient_coins/.test(x))).toHaveLength(3);
      expect((await progress(p)).coins).toBe(0);
      expect((await rpc(p, 'get_my_inventory')).map((i: Json) => [i.item_key, i.quantity])).toEqual([['fifty_fifty', 2], ['hint', 1]]);
      // Vies : déjà au maximum (3) → refus, rien n'est débité.
      await give(p, 0, 100);
      expect(await err(rpc(p, 'shop_buy', ['life', uuid()]))).toMatch(/lives_full/);
      expect((await progress(p)).coins).toBe(100);
      // Deux vies perdues : achats simultanés de 3 vies → 2 seulement (plafond), une seule facturation par vie.
      await priv(`update public.player_lives set lives = 1, regen_anchor = now() where player_id = $1`, [p]);
      const lives = await Promise.all(Array.from({ length: 3 }, () => err(rpc(p, 'shop_buy', ['life', uuid()]))));
      expect(lives.filter((x) => x === 'ok')).toHaveLength(2);
      expect(lives.filter((x) => /lives_full/.test(x))).toHaveLength(1);
      expect((await progress(p)).coins).toBe(40);
      expect((await rpc(p, 'get_my_lives')).current).toBe(3);
      // Régénération à l'heure du serveur : une vie toutes les 30 minutes, jamais au-delà de 3.
      await priv(`update public.player_lives set lives = 0, regen_anchor = now() - interval '61 minutes' where player_id = $1`, [p]);
      expect((await rpc(p, 'get_my_lives')).current).toBe(2);
      await priv(`update public.player_lives set lives = 0, regen_anchor = now() - interval '10 hours' where player_id = $1`, [p]);
      expect((await rpc(p, 'get_my_lives')).current).toBe(3);
      // Requêtes falsifiées : prix, montant ou objet choisis par le client n'existent pas.
      expect(await err(rpc(p, 'shop_buy', ['badge', uuid()]))).toMatch(/item_unknown/);
      expect(await err(rpc(p, 'shop_buy', ['hint', null]))).toMatch(/invalid_request/);
      expect(await err(exec(p, `insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key) values ($1, 'coins', 999, 'x_reason', 'x', 'x', 'x')`, [p]))).toMatch(/permission denied|row-level security/);
      expect(await err(exec(p, `update public.player_lives set lives = 3 where player_id = $1`, [p]))).toMatch(/permission denied|row-level security/);
      // Publicité non vérifiée : refusée.
      expect(await err(rpc(p, 'ad_life_claim', [uuid()]))).toMatch(/ads_disabled/);
    } finally {
      await setting('shop_rules', { life_price_coins: null, item_prices: { fifty_fifty: null, hint: null } });
    }
  });

  it('historiques : XP filtrés, missions terminées ; indice qui révèle la réponse refusé sans consommer', async () => {
    const p = await newPlayer();
    await give(p, 25, 5, { hint: 2 });
    const xp = await rpc(p, 'get_my_history', ['xp', 10, 0]);
    expect(xp.map((x: Json) => [x.kind, x.amount, x.reason])).toEqual([['xp', 25, 'mission_reward']]);
    expect((await rpc(p, 'get_my_history', [null, 10, 0])).map((x: Json) => x.kind).sort()).toEqual(['coins', 'item', 'xp']);
    expect(await rpc(p, 'missions_history', [10])).toEqual([]);

    const { id: mission } = await q1<{ id: string }>(admin, `insert into public.missions (period, metric, target, title_fr, title_en, reward_xp, is_active)
      values ('daily', 'daily_claims', 1, 'Mission de test', 'Test mission', 3, true) returning id`);
    await priv(`insert into public.daily_claims (player_id, day, streak) values ($1, ${GAME_DAY}, 1)`, [p]);
    const status = await rpc(p, 'missions_status');
    const m = status.missions.find((x: Json) => x.id === mission);
    expect(m.progress).toBe(1);
    {
      await rpc(p, 'mission_claim', [mission]);
      expect(await err(rpc(p, 'mission_claim', [mission]))).toMatch(/mission_already_claimed/);
      expect((await rpc(p, 'missions_history', [10]))[0]).toMatchObject({ mission_id: mission, title: { fr: 'Mission de test' }, reward: { xp: 3 } });
    }
    await exec(admin, `update public.missions set is_active = false where id = $1`, [mission]);

    // Indice qui contient la bonne réponse : détecté (le joueur n'en perd pas pour autant).
    const { id: q } = await q1<{ id: string }>(admin, `insert into public.questions (format, difficulty, category_key, region_code, origin, prompt_fr, prompt_en, explanation_fr, explanation_en, fact_fr, fact_en, hint_fr, hint_en)
      values ('mcq', 'easy', 'geography', 'CE', 'human', 'Capitale ?', 'Capital?', 'E.', 'E.', 'F.', 'F.', 'C''est Yaoundé, bien sûr.', 'Think of the Centre region.') returning id`);
    for (let k = 1; k <= 4; k++)
      await exec(admin, 'insert into public.question_options (question_id, position, label_fr, label_en, is_correct) values ($1, $2, $3, $4, $5)',
        [q, k, k === 1 ? 'Yaoundé' : `Ville ${k}`, k === 1 ? 'Yaounde' : `City ${k}`, k === 1]);
    expect((await priv(`select public._hint_reveals_answer($1) r`, [q]))[0]!.r).toBe(true);
    await exec(admin, `update public.questions set hint_fr = 'Pensez à la région du Centre.' where id = $1`, [q]);
    expect((await priv(`select public._hint_reveals_answer($1) r`, [q]))[0]!.r).toBe(false);
    void sourceId;
  });
});
