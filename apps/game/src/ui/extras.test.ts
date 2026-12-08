// @vitest-environment happy-dom
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { StartResult } from '@jcc/shared';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../../../scripts/local-backend/server.mjs';
import { AdService, SupabaseAdsApi } from '../ads';
import { noAdProvider, type AdProvider } from '../ads/adProvider';
import { SupabaseEconomyApi } from '../game/economy';
import { SupabaseExtrasApi } from '../game/extras';
import { createI18n } from '../i18n';
import { SupabaseQuizApi } from '../quiz/quizApi';
import { EconomyScreen } from './economy';
import { ExtrasScreen, type ExtrasTab } from './extras';
import { initials, renderHome, type HomeContext } from './home';
import { QuizScreen } from './quiz';

/**
 * Collections, défis collectifs, mini-jeux, récompense de retour et vie contre publicité dans
 * l'interface du jeu, sur le backend local (vraies migrations, base en mémoire, contenus
 * « [DÉMO] » et barèmes VALIDÉS le 08/12/2026), avec les MÊMES adaptateurs que le jeu.
 */
let b: LocalBackend;
let seq = 0;
let root: HTMLElement;
const until = async (cond: () => boolean, label: string) => {
  for (let i = 0; i < 1000 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error(`Délai dépassé : ${label}\n${root.textContent}`);
};
const button = (label: string) => [...root.querySelectorAll('button')].find((x) => x.textContent?.trim() === label) as HTMLButtonElement | undefined;
const text = () => root.textContent!.replace(/\s+/g, ' ');

async function player(region = 'CE') {
  const n = ++seq;
  const c: SupabaseClient = createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signUp({ email: `extras${n}@test.invalid`, password: 'motdepasse-test' });
  if (error) throw error;
  const p = await c.rpc('create_my_profile', { p_pseudonym: `Ext_${n}`, p_region_code: region, p_locale: 'fr' });
  if (p.error) throw p.error;
  return { client: c, id: data.user!.id, quiz: new SupabaseQuizApi(c), extras: new SupabaseExtrasApi(c), economy: new SupabaseEconomyApi(c) };
}
type Player = Awaited<ReturnType<typeof player>>;

function extrasScreen(p: Player, tab: ExtrasTab) {
  const played: Pick<StartResult, 'attempt' | 'resumed'>[] = [];
  let changed = 0;
  const screen: ExtrasScreen = new ExtrasScreen(
    {
      i18n: createI18n('fr'),
      mode: 'local',
      extras: p.extras,
      quiz: p.quiz,
      onLocaleChange: () => {},
      onBack: () => {},
      onPlay: (s) => played.push(s),
      onResume: () => {},
      onChanged: () => changed++,
      rerender: () => screen.render(root),
    },
    tab,
  );
  return { screen, played, changed: () => changed };
}

/** Bonne réponse de la question servie, lue par l'administration de la base. */
const correct = async (attemptId: string) =>
  (
    await b.db.query<{ position: number; c: string }>(
      `select position, correct_option_id c from public.quiz_attempt_questions where attempt_id = $1 and served_at is not null and answered_at is null`,
      [attemptId],
    )
  ).rows[0]!;

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
});

describe('collections de cartes', () => {
  it('cartes obtenues et à découvrir, rareté, type, progression, filtres ; réclamation impossible tant que la collection est incomplète', async () => {
    const p = await player();
    const { screen } = extrasScreen(p, 'collections');
    await screen.load();
    expect(text()).toContain('[DÉMO] Collection de démonstration');
    expect(text()).toContain('pas de doublon, ni vente ni échange');
    const owned = root.querySelector('[data-card="demo_carte_niveau"]')!;
    expect(owned.className).toContain('owned');
    expect(owned.textContent).toContain('Commune');
    expect(owned.textContent).toContain('Culture et région');
    expect(owned.textContent).toContain('Carte FICTIVE'); // informations révélées une fois obtenue
    const locked = root.querySelector('[data-card="demo_carte_culture"]')!;
    expect(locked.className).toContain('unknown');
    expect(locked.textContent).toContain('Rare');
    expect(locked.textContent).toContain('À découvrir');
    expect(locked.textContent).not.toContain('Carte FICTIVE'); // informations cachées
    expect(locked.textContent).toContain('3 bonne(s) réponse(s) en Culture et traditions');
    expect(locked.textContent).toContain('Progression : 0/3');
    expect(text()).toContain('1/3 cartes');
    expect(button('Réclamer la récompense')!.disabled).toBe(true);
    expect(root.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('1');

    const form = root.querySelector<HTMLFormElement>('#col-filters')!;
    (form.elements.namedItem('filter') as HTMLSelectElement).value = 'unknown';
    form.dispatchEvent(new Event('change'));
    expect(root.querySelectorAll('.game-card')).toHaveLength(2);
    (form.elements.namedItem('rarity') as HTMLSelectElement).value = 'epic';
    form.dispatchEvent(new Event('change'));
    expect([...root.querySelectorAll('.game-card')].map((c) => (c as HTMLElement).dataset.card)).toEqual(['demo_carte_destination']);

    // Appel direct : le serveur refuse aussi.
    await expect(p.extras.claimCollection('demo_collection')).rejects.toMatchObject({ message: expect.stringContaining('collection_incomplete') });
  });
});

describe('défis collectifs', () => {
  it('objectif, progression, contribution, classement et récompense une seule fois', async () => {
    const p = await player('CE');
    const other = await player('LT');
    const { screen } = extrasScreen(p, 'collective');
    await screen.load();
    expect(text()).toContain('[DÉMO] Défi national : 30 bonnes réponses');
    expect(text()).toContain('Tous les joueurs du Cameroun');
    expect(text()).toContain('Joueurs de la région : Centre');
    expect(text()).toContain('Ma contribution : 0 (minimum 1 pour la récompense)');
    const claims = [...root.querySelectorAll<HTMLButtonElement>('[data-claim-challenge]')];
    expect(claims.every((x) => x.disabled)).toBe(true);

    // Cinq parties de mini-jeu (aucune vie en jeu) : le défi du Centre est atteint.
    for (let i = 0; i < 5; i++) {
      const s = await p.extras.startMinigame('who_am_i', crypto.randomUUID());
      for (let q = 0; q < 3; q++) {
        await p.quiz.next(s.attempt.id);
        const k = await correct(s.attempt.id);
        await p.quiz.answer(s.attempt.id, k.position, k.c);
      }
    }
    await screen.load();
    const centre = [...root.querySelectorAll<HTMLElement>('[data-challenge]')].find((x) => x.textContent!.includes('Défi du Centre'))!;
    expect(centre.textContent).toContain('5/5 parties jouées');
    expect(centre.textContent).toContain('Objectif atteint');
    centre.querySelector<HTMLButtonElement>('[data-ranking-toggle]')!.click();
    await until(() => !!root.querySelector('.ranking table'), 'classement');
    expect(root.querySelector('.ranking tr.me')!.textContent).toContain(`Ext_${seq - 1}`);
    expect(root.querySelector('.ranking')!.textContent).toContain('Mon rang : 1 (5)');

    const xp0 = (await p.quiz.progression()).xp;
    root.querySelector<HTMLElement>(`[data-challenge="${centre.dataset.challenge}"] [data-claim-challenge]`)!.click();
    await until(() => text().includes('Défi collectif réussi : récompense obtenue !'), 'récompense');
    expect((await p.quiz.progression()).xp).toBe(xp0 + 20);
    expect(root.querySelector(`[data-challenge="${centre.dataset.challenge}"] [data-claim-challenge]`)).toBeNull();
    await expect(p.extras.claimCollective(centre.dataset.challenge!)).rejects.toMatchObject({ message: expect.stringContaining('challenge_not_claimable') });

    // Joueur d'une autre région : suit le défi régional, sans bouton de récompense.
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    const o = extrasScreen(other, 'collective');
    await o.screen.load();
    const c2 = [...root.querySelectorAll<HTMLElement>('[data-challenge]')].find((x) => x.textContent!.includes('Défi du Centre'))!;
    expect(c2.textContent).toContain('Défi réservé à une autre région');
    expect(c2.querySelector('[data-claim-challenge]')).toBeNull();
  });
});

describe('mini-jeux', () => {
  it('sélection, Carte mystère (point sur la carte), correction, résultat et récompense quotidienne', async () => {
    const p = await player();
    const { screen, played } = extrasScreen(p, 'minigames');
    await screen.load();
    const names = [...root.querySelectorAll('.minigame h2')].map((h) => h.textContent);
    expect(names).toEqual(['Carte mystère', 'Qui suis-je ?', 'Chronologie', 'Drapeaux et symboles', 'Photo mystère', 'Vrai ou faux express']);
    expect(root.querySelector<HTMLButtonElement>('[data-play-minigame="photo"]')!.disabled).toBe(true);
    expect(root.querySelector('[data-minigame="photo"]')!.textContent).toContain('Pas encore assez de questions publiées (0/3)');
    root.querySelector<HTMLButtonElement>('[data-play-minigame="mystery_map"]')!.click();
    await until(() => played.length === 1, 'partie créée');
    expect(played[0]!.attempt).toMatchObject({ mode: 'minigame', minigame_key: 'mystery_map', question_count: 3 });

    let exitedTo = '';
    const quiz: QuizScreen = new QuizScreen({
      i18n: createI18n('fr'),
      mode: 'local',
      quiz: p.quiz,
      extras: p.extras,
      regions: async () => [],
      onLocaleChange: () => {},
      onExit: () => (exitedTo = 'minigames'),
      rerender: () => quiz.render(root),
    });
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    await quiz.startWith(() => Promise.resolve(played[0]!));
    for (let i = 0; i < 3; i++) {
      await until(() => !!root.querySelector('svg.mystery-map .player-dot'), 'point de la carte mystère');
      expect(text()).toContain('Carte mystère');
      const k = await correct(played[0]!.attempt.id);
      root.querySelector<HTMLButtonElement>(`[data-option="${k.c}"]`)!.click();
      await until(() => !!root.querySelector('#quiz-next'), 'correction');
      expect(text()).toContain('Bonne réponse');
      root.querySelector<HTMLButtonElement>('#quiz-next')!.click();
      if (i < 2) await until(() => !!root.querySelector('[data-option]'), 'question suivante');
    }
    await until(() => text().includes('Récompense obtenue : 20 XP, 5 Quiz Coins'), 'récompense du mini-jeu');
    expect(text()).toContain('Mini-jeu terminé');
    button('Retour aux mini-jeux')!.click();
    expect(exitedTo).toBe('minigames');
    quiz.dispose();
    const prog = await p.quiz.progression();
    expect(prog.coins).toBe(5);

    // Deuxième partie le même jour : jouable, sans nouvelle récompense.
    const again = await p.extras.startMinigame('mystery_map', crypto.randomUUID());
    for (let q = 0; q < 3; q++) {
      await p.quiz.next(again.attempt.id);
      const k = await correct(again.attempt.id);
      await p.quiz.answer(again.attempt.id, k.position, k.c);
    }
    expect(await p.extras.minigameResult(again.attempt.id)).toMatchObject({ reward: { xp: 0, coins: 0 }, rewarded_today: true });
    expect((await p.quiz.progression()).coins).toBe(5);
    await screen.load();
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    screen.render(root);
    expect(root.querySelector('[data-minigame="mystery_map"]')!.textContent).toContain('Récompense du jour déjà obtenue');
  });
});

describe('récompense de retour', () => {
  it('détectée par le serveur après l’absence, affichée à l’accueil, réclamée une seule fois', async () => {
    const p = await player();
    await b.db.query(
      `insert into public.player_activity (player_id, last_seen_at) values ($1, now() - interval '8 days')
       on conflict (player_id) do update set last_seen_at = now() - interval '8 days'`,
      [p.id],
    );
    const ping = await p.client.rpc('activity_ping');
    expect(ping.data.comeback).toBe(true);
    const status = await p.extras.comeback();
    expect(status.offer!.days_away).toBe(8);

    let claimed = 0;
    const ctx: HomeContext = {
      i18n: createI18n('fr'),
      mode: 'local',
      profile: { userId: p.id, pseudonym: 'Retour_Test', regionCode: 'CE', locale: 'fr' } as HomeContext['profile'],
      notice: null,
      onLocaleChange: () => {},
      onSignIn: () => {},
      onSignOut: () => {},
      adventure: { available: true, resume: false, lives: null },
      onContinue: () => {},
      comeback: { status, busy: false, done: null, error: null, onClaim: () => claimed++ },
    };
    renderHome(root, ctx);
    expect(text()).toContain('Bon retour !');
    expect(text()).toContain('Tu étais absent depuis 8 jour(s). Une récompense de retour t’attend : 30 XP, 50 Quiz Coins, 1 × Indice.');
    root.querySelector<HTMLButtonElement>('#comeback-claim')!.click();
    expect(claimed).toBe(1);
    expect(root.querySelector('.initials')!.textContent).toBe('RT');

    await p.extras.claimComeback();
    expect((await p.quiz.progression()).coins).toBe(50);
    await expect(p.extras.claimComeback()).rejects.toMatchObject({ message: expect.stringContaining('no_comeback_offer') });
    renderHome(root, { ...ctx, comeback: { status: await p.extras.comeback(), busy: false, done: null, error: null, onClaim: () => {} } });
    expect(root.querySelector('#comeback-claim')).toBeNull();
  });

  it('initiales du pseudonyme', () => {
    expect(initials('Testeur_Local')).toBe('TL');
    expect(initials('Retour_Test')).toBe('RT');
    expect(initials('awa')).toBe('AW');
  });
});

describe('publicités récompensées dans la boutique', () => {
  const settings = async (platforms: unknown, audience: string | null, placements: unknown) => {
    await b.db.query(`update public.app_settings set value = $1 where key = 'ad_platforms'`, [JSON.stringify(platforms)]);
    await b.db.query(`update public.app_settings set value = $1 where key = 'ad_audience_rules'`, [JSON.stringify({ audience, max_content_rating: 'T', personalized_min_age_band: null })]);
    await b.db.query(`update public.app_settings set value = $1 where key = 'ad_placements'`, [JSON.stringify(placements)]);
  };
  const CLOSED = { web: { provider: null, mode: 'test' }, android: { provider: null, mode: 'test' } };
  const OPEN = { rewarded_life: { daily_cap: 3 }, rewarded_coins: { daily_cap: 2, coins: 10 }, rewarded_aid: { daily_cap: 2, items: ['fifty_fifty', 'hint'] } };
  const shop = async (p: Player, ads: AdService | null) => {
    const screen: EconomyScreen = new EconomyScreen(
      { i18n: createI18n('fr'), mode: 'local', economy: p.economy, ads, onLocaleChange: () => {}, onBack: () => {}, onChanged: () => {}, rerender: () => screen.render(root) },
      'shop',
    );
    await screen.load();
    return screen;
  };
  /** Double de test d'une régie (aucun SDK) : la vidéo « se termine » mais aucun rappel signé n'arrive. */
  const testProvider = (outcome: 'completed' | 'dismissed'): AdProvider => ({
    ...noAdProvider('web'),
    id: 'regie_test',
    init: async () => true,
    showRewarded: async () => ({ outcome, started: true }),
  });
  const service = (p: Player, provider: AdProvider) => new AdService(new SupabaseAdsApi(p.client), provider, { sleep: async () => {}, claimAttempts: 2, claimDelayMs: 0 });

  it('désactivée sans régie ni audience : aucun bouton, aucune récompense', async () => {
    const p = await player();
    await shop(p, service(p, noAdProvider('web')));
    expect(text()).toContain('Publicités récompensées');
    expect(text()).toContain('aucune régie publicitaire n’est configurée');
    expect(root.querySelector('[data-ad-watch]')).toBeNull();
    await shop(p, null);
    expect(text()).toContain('aucune régie publicitaire n’est configurée');
  });

  it('régie active côté serveur mais module de l’appareil absent : indisponible', async () => {
    const p = await player();
    await settings({ ...CLOSED, web: { provider: 'regie_test', mode: 'test' } }, 'adults', OPEN);
    try {
      await shop(p, service(p, noAdProvider('web')));
      expect(text()).toContain('le module de la régie publicitaire n’est pas installé');
      expect(root.querySelector('[data-ad-watch]')).toBeNull();
    } finally {
      await settings(CLOSED, null, {});
    }
  });

  it('récompenses annoncées ; vidéo non terminée ou non vérifiée : rien n’est crédité', async () => {
    const p = await player();
    await settings({ ...CLOSED, web: { provider: 'regie_test', mode: 'test' } }, 'adults', OPEN);
    try {
      const coinsBefore = (await p.client.rpc('get_my_progress')).data.coins;
      await shop(p, service(p, testProvider('dismissed')));
      expect(text()).toContain('Regarder une publicité : +1 vie');
      expect(text()).toContain('Regarder une publicité : +10 Quiz Coins');
      expect(text()).toContain('Regarder une publicité : +1 Bonus 50/50');
      expect(text()).toContain('Regarder une publicité : +1 Indice');
      // Vies pleines : bouton désactivé (jamais plus de 3 vies).
      expect(root.querySelector<HTMLButtonElement>('[data-ad-watch="rewarded_life"]')!.disabled).toBe(true);
      root.querySelector<HTMLButtonElement>('[data-ad-watch="rewarded_coins"]')!.click();
      await until(() => text().includes('Publicité non terminée : aucune récompense accordée.'), 'non terminée');

      await shop(p, service(p, testProvider('completed')));
      root.querySelector<HTMLButtonElement>('[data-ad-watch="rewarded_coins"]')!.click();
      await until(() => text().includes('Publicité non vérifiée par le serveur'), 'non vérifiée');
      expect((await p.client.rpc('get_my_progress')).data.coins).toBe(coinsBefore);
    } finally {
      await settings(CLOSED, null, {});
    }
  });

  it('audience mixte : écran d’âge neutre avant toute publicité', async () => {
    const p = await player();
    await settings({ ...CLOSED, web: { provider: 'regie_test', mode: 'test' } }, 'mixed', OPEN);
    try {
      await shop(p, service(p, testProvider('dismissed')));
      expect(text()).toContain('Quelle est ta tranche d’âge ?');
      const select = root.querySelector<HTMLSelectElement>('#eco-age-band')!;
      expect(select.value).toBe(''); // aucune tranche présélectionnée
      expect(root.querySelector('[data-ad-watch]')).toBeNull();
      select.value = '13_15';
      root.querySelector<HTMLFormElement>('#eco-age')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await until(() => !!root.querySelector('[data-ad-watch="rewarded_coins"]'), 'offres après l’âge');
      expect(root.querySelector('#eco-age')).toBeNull();
    } finally {
      await settings(CLOSED, null, {});
    }
  });
});
