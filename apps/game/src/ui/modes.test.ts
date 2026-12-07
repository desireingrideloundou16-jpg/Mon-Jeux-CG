// @vitest-environment happy-dom
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../../../scripts/local-backend/server.mjs';
import { createI18n } from '../i18n';
import { SupabaseQuizApi } from '../quiz/quizApi';
import { renderHome, type HomeContext } from './home';
import { ModesScreen, type ModeStart, type ModesTab } from './modes';
import { QuizScreen } from './quiz';

/**
 * Défi du jour, quiz par catégorie et duels dans l'interface du jeu, sur le backend local
 * (vraies migrations, base en mémoire) avec le MÊME adaptateur Supabase que le jeu. Les règles
 * utilisées sont les valeurs PROPOSÉES du backend local (local-settings.json), non validées ;
 * les questions sont celles de démonstration (catégorie « culture »). Les bonnes réponses sont
 * lues par l'administration de la base, jamais par le joueur.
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
const reset = () => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
};

async function player() {
  const n = ++seq;
  const c = createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signUp({ email: `modes${n}@test.invalid`, password: 'motdepasse-test' });
  if (error) throw error;
  const pseudonym = `Modes_${n}`;
  const p = await c.rpc('create_my_profile', { p_pseudonym: pseudonym, p_region_code: 'CE', p_locale: 'fr' });
  if (p.error) throw p.error;
  return { quiz: new SupabaseQuizApi(c), pseudonym };
}
type Player = Awaited<ReturnType<typeof player>>;

/** Joue toute la partie par le moteur serveur : bonnes réponses, ou mauvaises si `wrong`. */
async function playAll(p: Player, attemptId: string, wrong = false) {
  for (let i = 0; i < 50; i++) {
    const n = await p.quiz.next(attemptId);
    if (n.attempt.status !== 'in_progress' || !n.question) return n.attempt;
    const {
      rows: [k],
    } = await b.db.query<{ c: string; o: string[] }>(
      'select correct_option_id as c, option_order as o from public.quiz_attempt_questions where attempt_id = $1 and position = $2',
      [attemptId, n.question.position],
    );
    const choice = wrong ? k!.o.find((o) => o !== k!.c)! : k!.c;
    const r = await p.quiz.answer(attemptId, n.question.position, choice);
    if (r.attempt.status !== 'in_progress') return r.attempt;
  }
  throw new Error('partie sans fin');
}

function modesScreen(p: Player, tab: ModesTab) {
  const started: ModeStart[] = [];
  const resumed: string[] = [];
  const screen: ModesScreen = new ModesScreen(
    {
      i18n: createI18n('fr'),
      mode: 'local',
      quiz: p.quiz,
      onLocaleChange: () => {},
      onBack: () => {},
      onPlay: (s) => started.push(s),
      onResume: (id) => resumed.push(id),
      rerender: () => screen.render(root),
    },
    tab,
  );
  return { screen, started, resumed };
}
async function open(p: Player, tab: ModesTab) {
  reset();
  const m = modesScreen(p, tab);
  m.screen.render(root);
  await m.screen.load();
  return m;
}

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());
beforeEach(reset);

describe('accueil', () => {
  it('tuiles « Défi du jour », « Quiz par catégorie » et « Duels » actives pour un joueur', () => {
    const opened: string[] = [];
    const ctx: HomeContext = {
      i18n: createI18n('fr'),
      mode: 'local',
      profile: { pseudonym: 'M', regionCode: 'CE', locale: 'fr' } as HomeContext['profile'],
      notice: null,
      onLocaleChange: () => {},
      onSignIn: () => {},
      onSignOut: () => {},
      adventure: { available: true, resume: false, lives: null },
      onContinue: () => {},
      modes: { available: true, onOpen: (t) => opened.push(t) },
    };
    renderHome(root, ctx);
    button('Défi du jour')!.click();
    button('Quiz par catégorie')!.click();
    button('Duels')!.click();
    expect(opened).toEqual(['daily', 'category', 'duels']);
    renderHome(root, { ...ctx, profile: null });
    expect(button('Duels')!.disabled).toBe(true);
  });
});

describe('défi du jour', () => {
  it('règles du serveur affichées, partie jouée, écran de fin propre au mode, une seule partie par jour', async () => {
    const p = await player();
    const m = await open(p, 'daily');
    expect(text()).toContain('Les mêmes 5 questions pour tous les joueurs aujourd’hui');
    expect(text()).toContain('Récompense : 20 Quiz Coins, 50 XP');
    expect(text()).toContain('Ce mode ne coûte aucune vie.');
    button('Jouer le défi du jour')!.click();
    await until(() => m.started.length === 1, 'défi démarré');
    const { attempt } = m.started[0]!;
    expect(attempt.mode).toBe('daily_challenge');
    expect(attempt.question_count).toBe(5);

    await playAll(p, attempt.id);
    reset();
    let exited = 0;
    const q: QuizScreen = new QuizScreen({
      i18n: createI18n('fr'),
      mode: 'local',
      quiz: p.quiz,
      onLocaleChange: () => {},
      onExit: () => exited++,
      rerender: () => q.render(root),
    });
    await q.resume(attempt.id);
    await until(() => text().includes('Défi du jour terminé'), 'fin du défi');
    expect(text()).toContain('5 bonnes réponses sur 5');
    expect(text()).not.toContain('il en fallait');
    expect(button('Rejouer cette destination')).toBeUndefined();
    button('Retour aux modes de jeu')!.click();
    expect(exited).toBe(1);
    q.dispose();

    expect((await p.quiz.progression()).coins).toBe(20);
    await open(p, 'daily');
    expect(text()).toContain('Défi du jour joué : 5 bonnes réponses sur 5');
    expect(button('Jouer le défi du jour')).toBeUndefined();
  });
});

describe('quiz par catégorie', () => {
  it('catégories du serveur, jouables ou non ; partie en cours signalée et nouveaux départs bloqués', async () => {
    const p = await player();
    const m = await open(p, 'category');
    expect(text()).toContain('5 questions validées tirées de la catégorie choisie.');
    const play = root.querySelector<HTMLButtonElement>('[data-play-category="culture"]')!;
    expect(play.disabled).toBe(false);
    // Les catégories sans assez de questions validées et publiées ne sont pas proposées : elles sont seulement comptées.
    expect([...root.querySelectorAll<HTMLButtonElement>('[data-play-category]')].map((x) => x.dataset.playCategory)).toEqual(['culture']);
    expect(root.querySelector("#modes-cat-waiting")!.textContent).toMatch(/\d+ catégorie\(s\) en attente de questions validées/);
    play.click();
    await until(() => m.started.length === 1, 'quiz démarré');
    expect(m.started[0]!.attempt.mode).toBe('category');
    expect(m.started[0]!.attempt.category_key).toBe('culture');

    const again = await open(p, 'category');
    expect(text()).toContain('Une partie est en cours');
    expect(root.querySelector<HTMLButtonElement>('[data-play-category="culture"]')!.disabled).toBe(true);
    button('Reprendre ma partie')!.click();
    expect(again.resumed).toEqual([m.started[0]!.attempt.id]);
  });
});

describe('duels', () => {
  it('défi par pseudonyme, résultat caché puis révélé ; refus ; pseudonyme inconnu', async () => {
    const a = await player();
    const bob = await player();
    const c = await player();

    // Pseudonyme inconnu : erreur sur l'écran des modes, aucune partie créée.
    let ma = await open(a, 'duels');
    const form = () => root.querySelector<HTMLFormElement>('#modes-duel-form')!;
    const challenge = async (m: ReturnType<typeof modesScreen>, who: string) => {
      const input = form().elements.namedItem('opponent') as HTMLInputElement;
      input.value = who;
      input.dispatchEvent(new Event('input'));
      form().requestSubmit();
      await until(() => m.started.length > 0 || !!root.querySelector('.form-error'), 'réponse au défi');
    };
    await challenge(ma, 'Personne_Inconnue');
    expect(text()).toContain('Aucun joueur ne porte ce pseudonyme.');
    expect(ma.started).toHaveLength(0);

    ma = await open(a, 'duels');
    await challenge(ma, bob.pseudonym);
    const duelA = ma.started[0]!.attempt;
    expect(duelA.mode).toBe('duel');
    await playAll(a, duelA.id);

    // A a joué : le duel attend B, aucun score adverse affiché.
    await open(a, 'duels');
    expect(text()).toContain(`Contre ${bob.pseudonym}`);
    expect(text()).toContain('En attente de la partie de ton adversaire.');
    expect(text()).not.toContain('Adversaire : score');

    // C défie aussi B ; B refuse ce défi puis accepte celui de A.
    const mc = await open(c, 'duels');
    await challenge(mc, bob.pseudonym);
    await c.quiz.abandon(mc.started[0]!.attempt.id);

    const mb = await open(bob, 'duels');
    expect(text()).toContain(`${a.pseudonym} te défie`);
    expect(text()).toContain(`${c.pseudonym} te défie`);
    root.querySelector<HTMLButtonElement>(`[aria-label="Refuser le défi de ${c.pseudonym}"]`)!.click();
    await until(() => text().includes('Défi refusé.'), 'refus');
    root.querySelector<HTMLButtonElement>(`[aria-label="Accepter le défi de ${a.pseudonym} et jouer"]`)!.click();
    await until(() => mb.started.length === 1, 'duel accepté');
    const duelB = mb.started[0]!.attempt;
    expect(duelB.duel_id).toBe(duelA.duel_id);
    await playAll(bob, duelB.id, true);

    await open(a, 'duels');
    expect(text()).toContain('Victoire');
    expect(text()).toContain('Toi : score');
    expect(text()).toContain('Adversaire : score 0, 0 bonnes réponses');
    await open(bob, 'duels');
    expect(text()).toContain('Défaite');
    expect(text()).toContain('Refusé');
  });
});
