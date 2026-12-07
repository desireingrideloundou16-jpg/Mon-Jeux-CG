// @vitest-environment happy-dom
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { StartResult } from '@jcc/shared';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../../../scripts/local-backend/server.mjs';
import { installedAdProvider, type RewardedAdProvider } from '../game/ads';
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
 * « [DÉMO] » et barèmes PROPOSÉS non validés), avec les MÊMES adaptateurs que le jeu.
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
    await until(() => text().includes('Récompense obtenue : 20 XP, 10 Quiz Coins'), 'récompense du mini-jeu');
    expect(text()).toContain('Mini-jeu terminé');
    button('Retour aux mini-jeux')!.click();
    expect(exitedTo).toBe('minigames');
    quiz.dispose();
    const prog = await p.quiz.progression();
    expect(prog.coins).toBe(10);

    // Deuxième partie le même jour : jouable, sans nouvelle récompense.
    const again = await p.extras.startMinigame('mystery_map', crypto.randomUUID());
    for (let q = 0; q < 3; q++) {
      await p.quiz.next(again.attempt.id);
      const k = await correct(again.attempt.id);
      await p.quiz.answer(again.attempt.id, k.position, k.c);
    }
    expect(await p.extras.minigameResult(again.attempt.id)).toMatchObject({ reward: { xp: 0, coins: 0 }, rewarded_today: true });
    expect((await p.quiz.progression()).coins).toBe(10);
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
      `insert into public.player_activity (player_id, last_seen_at) values ($1, now() - interval '5 days')
       on conflict (player_id) do update set last_seen_at = now() - interval '5 days'`,
      [p.id],
    );
    const ping = await p.client.rpc('activity_ping');
    expect(ping.data.comeback).toBe(true);
    const status = await p.extras.comeback();
    expect(status.offer!.days_away).toBe(5);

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
    expect(text()).toContain('Tu étais absent depuis 5 jour(s). Une récompense de retour t’attend : 30 XP, 50 Quiz Coins, 1 × Indice.');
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

describe('vie contre publicité', () => {
  it('désactivée sans régie : aucun bouton, aucune vie ; jamais de crédit sans vérification serveur', async () => {
    const p = await player();
    expect(installedAdProvider()).toBeNull();
    const screen: EconomyScreen = new EconomyScreen(
      {
        i18n: createI18n('fr'),
        mode: 'local',
        economy: p.economy,
        ads: { api: p.extras, provider: installedAdProvider() },
        onLocaleChange: () => {},
        onBack: () => {},
        onChanged: () => {},
        rerender: () => screen.render(root),
      },
      'shop',
    );
    await screen.load();
    expect(text()).toContain('Une vie contre une publicité');
    expect(text()).toContain('aucune régie publicitaire n’est configurée');
    expect(root.querySelector('#eco-watch-ad')).toBeNull();
    expect(await p.extras.adStatus()).toMatchObject({ enabled: false, provider: null });
    await expect(p.extras.adLifeClaim(crypto.randomUUID())).rejects.toMatchObject({ message: expect.stringContaining('ads_disabled') });
  });

  it('régie active côté serveur mais module client absent ou différent : indisponible', async () => {
    const p = await player();
    await b.db.query(`update public.app_settings set value = '{"provider": "regie_test", "daily_cap": 2}' where key = 'ad_rules'`);
    try {
      const fake: RewardedAdProvider = { id: 'autre_regie', showRewardedAd: async () => null };
      for (const provider of [null, fake]) {
        const screen: EconomyScreen = new EconomyScreen(
          { i18n: createI18n('fr'), mode: 'local', economy: p.economy, ads: { api: p.extras, provider }, onLocaleChange: () => {}, onBack: () => {}, onChanged: () => {}, rerender: () => screen.render(root) },
          'shop',
        );
        await screen.load();
        expect(text()).toContain('le module de la régie publicitaire n’est pas installé');
      }
      // Module présent mais publicité non terminée : aucune vie, aucun appel au serveur.
      const unfinished: RewardedAdProvider = { id: 'regie_test', showRewardedAd: async () => null };
      const screen: EconomyScreen = new EconomyScreen(
        { i18n: createI18n('fr'), mode: 'local', economy: p.economy, ads: { api: p.extras, provider: unfinished }, onLocaleChange: () => {}, onBack: () => {}, onChanged: () => {}, rerender: () => screen.render(root) },
        'shop',
      );
      await screen.load();
      expect(text()).toContain('(0/2 aujourd’hui)');
      root.querySelector<HTMLButtonElement>('#eco-watch-ad')!.click();
      await until(() => text().includes('Publicité non terminée : aucune vie accordée.'), 'refus');
      // Identifiant inventé par le client : refusé par le serveur.
      await expect(p.extras.adLifeClaim(crypto.randomUUID())).rejects.toMatchObject({ message: expect.stringContaining('ad_not_verified') });
    } finally {
      await b.db.query(`update public.app_settings set value = '{"provider": null, "daily_cap": null}' where key = 'ad_rules'`);
    }
  });
});
