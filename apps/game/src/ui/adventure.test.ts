// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../../../scripts/local-backend/server.mjs';
import { SupabaseDestinationAdmin } from '../../../admin/src/destinations/supabaseAdmin';
import { SupabaseContentApi } from '../game/content';
import { createI18n } from '../i18n';
import { SupabaseQuizApi, type QuizApi } from '../quiz/quizApi';
import { renderHome } from './home';
import { MapScreen } from './map';
import { QuizScreen } from './quiz';

/**
 * Parcours de bout en bout dans l'interface du jeu (carte → aperçu → partie → résultat →
 * progression), sur le backend local partagé avec le back-office (scripts/local-backend : vraies
 * migrations ; base en mémoire ici) et avec les MÊMES adaptateurs Supabase que le jeu.
 * Les bonnes réponses sont lues par l'administration de la base (jamais par le joueur).
 */
let b: LocalBackend;
let seq = 0;
let root: HTMLElement;
const flush = async (n = 30) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const until = async (cond: () => boolean, label: string) => {
  for (let i = 0; i < 1000 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error(`Délai dépassé : ${label}\n${root.textContent}`);
};
const client = () => createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const apis = (c: SupabaseClient) => ({ quiz: new SupabaseQuizApi(c), content: new SupabaseContentApi(c) });

async function player() {
  const n = ++seq;
  const c = client();
  const { error } = await c.auth.signUp({ email: `ui${n}@test.invalid`, password: 'motdepasse-test' });
  if (error) throw error;
  const p = await c.rpc('create_my_profile', { p_pseudonym: `Ui_${n}`, p_region_code: 'CE', p_locale: 'fr' });
  if (p.error) throw p.error;
  return apis(c);
}
/** Compte de test du backend local (fichier du dépôt, jamais un vrai compte). */
async function staff(email: string) {
  const file = join(process.cwd(), 'scripts/local-backend/dev-accounts.json'); // tests lancés depuis la racine
  const { accounts } = JSON.parse(readFileSync(file, 'utf8')) as { accounts: { email: string; password: string }[] };
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email, password: accounts.find((a) => a.email === email)!.password });
  if (error) throw error;
  // Pour ouvrir la carte, un membre de l'équipe joue avec un profil joueur ordinaire.
  const p = await c.rpc('create_my_profile', { p_pseudonym: 'Equipe_Edito', p_region_code: 'CE', p_locale: 'fr' });
  if (p.error && !p.error.message.includes('profile_already_exists')) throw p.error;
  return apis(c);
}

function mapScreen(api: ReturnType<typeof apis>, played: string[]) {
  const map: MapScreen = new MapScreen({
    i18n: createI18n('fr'),
    mode: 'local',
    content: api.content,
    quiz: api.quiz,
    canPlay: () => true,
    onLocaleChange: () => {},
    onBack: () => {},
    onPlay: (d) => played.push(d.slug),
    onResume: () => {},
    rerender: () => map.render(root),
  });
  return map;
}

function quizScreen(quiz: QuizApi, over: Partial<ConstructorParameters<typeof QuizScreen>[0]> = {}) {
  const exits: (string | undefined)[] = [];
  const screen: QuizScreen = new QuizScreen({
    i18n: createI18n('fr'),
    mode: 'local',
    quiz,
    onLocaleChange: () => {},
    onExit: (r) => exits.push(r),
    rerender: () => screen.render(root),
    confirm: () => true,
    ...over,
  });
  return { screen, exits };
}

const currentAttempt = async (quiz: QuizApi) => (await quiz.activeAttempt())!;
async function clickCorrect(quiz: QuizApi, correct: boolean) {
  const a = await currentAttempt(quiz);
  const {
    rows: [row],
  } = await b.db.query<{ correct_option_id: string; option_order: string[] }>(
    `select correct_option_id, option_order from public.quiz_attempt_questions
     where attempt_id = $1 and served_at is not null and answered_at is null`,
    [a.id],
  );
  const id = correct ? row!.correct_option_id : row!.option_order.find((o) => o !== row!.correct_option_id)!;
  root.querySelector<HTMLButtonElement>(`[data-option="${id}"]`)!.click();
}

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
});

describe('carte et aperçu des destinations', () => {
  it('joueur : seule la destination publiée (démo) apparaît, jouable', async () => {
    const played: string[] = [];
    const map = mapScreen(await player(), played);
    await map.load();
    expect(root.querySelector('svg.map path.region')).not.toBeNull();
    expect(root.textContent).toContain('Contours affichés : Centre');
    const markers = [...root.querySelectorAll<SVGGElement>('g.marker')];
    expect(markers).toHaveLength(1); // Yaoundé (brouillon) invisible pour un joueur
    markers[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(root.querySelector('.preview-banner')).toBeNull();
    root.querySelector<HTMLButtonElement>('#play')!.click();
    expect(played).toEqual(['demo-locale-fictive']);
  });

  it('photo publiée dans le back-office (droits vérifiés) et sources : visibles sur la fiche du joueur', async () => {
    const c = client();
    const accounts = JSON.parse(readFileSync(join(process.cwd(), 'scripts/local-backend/dev-accounts.json'), 'utf8')).accounts as { email: string; password: string }[];
    await c.auth.signInWithPassword({ email: 'admin@local.test', password: accounts.find((a) => a.email === 'admin@local.test')!.password });
    const admin = new SupabaseDestinationAdmin(c);
    const dest = (await admin.search({ query: 'demo-locale-fictive', limit: 25, offset: 0 })).items[0]!;
    const draft = await admin.addPhoto(dest.id, 'demo-locale-fictive', new File([new Uint8Array([137, 80, 78, 71])], 'x.png', { type: 'image/png' }));
    const [source] = await admin.sources();
    const shown = await admin.addPhoto(dest.id, 'demo-locale-fictive', new File([new Uint8Array([137, 80, 78, 71])], 'y.png', { type: 'image/png' }));
    await admin.updatePhoto(shown.id, { altFr: 'Photo de démonstration', altEn: 'Demo photo', captionFr: 'Légende (démo)', captionEn: 'Caption (demo)', credit: 'Auteur test', license: 'CC0 (test)', sourceId: source!.id, rightsVerified: true, isCover: true, sortOrder: 0 });
    await admin.setPhotoStatus(shown.id, 'published');

    const played: string[] = [];
    const map = mapScreen(await player(), played);
    await map.load();
    root.querySelector('g.marker')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await until(() => !!root.querySelector('.dest-photo img'), 'photo');
    const imgs = [...root.querySelectorAll<HTMLImageElement>('.dest-photo img')];
    expect(imgs).toHaveLength(1); // le brouillon (droits non vérifiés) n'est jamais montré
    expect(imgs[0]!.alt).toBe('Photo de démonstration');
    expect(imgs[0]!.getAttribute('src')).toContain(shown.storagePath);
    expect(imgs[0]!.getAttribute('src')).not.toContain(draft.storagePath);
    expect(root.querySelector('.dest-photo figcaption')!.textContent).toContain('Crédit : Auteur test · CC0 (test)');
    expect(root.querySelector('.dest-sources summary')!.textContent).toMatch(/^Sources \(\d+\)$/);
  });

  it('modérateur : Yaoundé en aperçu éditorial, non jouable, 12 rubriques', async () => {
    const played: string[] = [];
    const map = mapScreen(await staff('moderateur@local.test'), played);
    await map.load();
    const markers = [...root.querySelectorAll<SVGGElement>('g.marker')];
    expect(markers).toHaveLength(2);
    markers.find((m) => m.classList.contains('m-preview'))!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(root.querySelector('.preview-banner')!.textContent).toContain('NON publiée');
    expect(root.querySelector('#play')).toBeNull();
    expect(root.querySelectorAll('details.rubric')).toHaveLength(12);
  });
});

describe('partie complète dans l’écran de quiz', () => {
  it('question, chronomètre, correction, vie perdue, score, réussite, puis progression sur l’accueil', async () => {
    const { quiz, content } = await player();
    const [demo] = await content.destinations();
    const { screen, exits } = quizScreen(quiz);
    await screen.start(demo!.id);
    await until(() => !!root.querySelector('[data-option]'), 'première question');
    expect(root.textContent).toContain('Question 1 sur 5');
    expect(root.textContent).toContain('Vies : 3/3');
    expect(root.querySelector('#quiz-time')!.textContent).toMatch(/^\d+ s$/);

    for (let i = 0; i < 5; i++) {
      await clickCorrect(quiz, i !== 0);
      await until(() => !!root.querySelector('#quiz-verdict'), `correction ${i + 1}`);
      expect(root.querySelector('#quiz-verdict')!.textContent).toBe(i === 0 ? 'Mauvaise réponse' : 'Bonne réponse !');
      expect(root.textContent).toContain('Explication');
      expect(root.textContent).toContain('Le savais-tu ?');
      if (i === 0) {
        expect(root.textContent).toContain('Une vie perdue');
        expect(root.textContent).toContain('Vies : 2/3');
        expect(root.querySelector('.option.right')).not.toBeNull();
      }
      root.querySelector<HTMLButtonElement>('#quiz-next')!.click();
      await until(() => !!root.querySelector('[data-option]') || root.textContent!.includes('Destination'), `suite ${i + 1}`);
    }
    expect(root.textContent).toContain('Destination réussie !');
    expect(root.textContent).toMatch(/Bonnes réponses : 4\/5 \(il en fallait 4\) · score [1-9]\d*/);
    // Progression réelle relue sur le serveur en fin de partie (aucun gain calculé côté client).
    await until(() => root.textContent!.includes('Ta progression'), 'progression');
    root.querySelector<HTMLButtonElement>('#quiz-replay')!.click();
    expect(exits).toEqual([demo!.id]);
    screen.dispose();

    // Accueil : valeurs calculées par le serveur (barèmes PROPOSÉS du backend local).
    const progression = await quiz.progression();
    expect(progression).toMatchObject({ xp: 100, coins: 50, level: 2, next_level_xp: 180, completed_destinations: 1 });
    renderHome(root, {
      i18n: createI18n('fr'),
      mode: 'local',
      profile: { id: 'x', pseudonym: 'Ui', regionCode: 'CE', locale: 'fr' } as never,
      notice: null,
      onLocaleChange: () => {},
      onSignIn: () => {},
      onSignOut: () => {},
      adventure: { available: true, resume: false, lives: await quiz.lives(), progression },
      onContinue: () => {},
    });
    const stat = (k: string) => root.querySelector(`[data-stat="${k}"] dd`)!.textContent;
    expect([stat('level'), stat('xp'), stat('coins'), stat('lives')]).toEqual(['2 · Nouveau voyageur', '100', '50', '2/3']);
    expect(root.querySelector('[data-stat="xp"] dd')!.getAttribute('title')).toBe('Niveau suivant à 180 XP');
  });

  it('question IA non relue (bêta, migration 0033) : mention visible ; question relue : aucune mention', async () => {
    const { quiz, content } = await player();
    const [demo] = await content.destinations();
    const q1 = quizScreen(quiz);
    await q1.screen.start(demo!.id);
    await until(() => !!root.querySelector('[data-option]'), 'question relue');
    expect(root.querySelector('.unreviewed')).toBeNull();
    q1.screen.dispose();

    // Marquage posé directement par l'administration de la base (la mise en bêta est testée côté SQL).
    const mark = (on: boolean) =>
      b.db.exec(`alter table public.questions disable trigger user;
        update public.questions set beta_unreviewed_at = ${on ? 'now()' : 'null'} where status = 'published';
        alter table public.questions enable trigger user;`);
    await mark(true);
    try {
      const other = await player();
      const q2 = quizScreen(other.quiz);
      await q2.screen.start(demo!.id);
      await until(() => !!root.querySelector('[data-option]'), 'question non relue');
      expect(root.querySelector('.unreviewed')!.textContent).toContain('pas encore relue par une personne');
      q2.screen.dispose();
    } finally {
      await mark(false);
    }
  });

  it('délai écoulé : l’écran demande la correction, le serveur compte une erreur', async () => {
    const { quiz, content } = await player();
    const [demo] = await content.destinations();
    let shift = 0;
    const { screen } = quizScreen(quiz, { now: () => Date.now() + shift });
    await screen.start(demo!.id);
    await until(() => !!root.querySelector('[data-option]'), 'question');
    shift = 60_000; // l'horloge affichée dépasse l'échéance
    screen.tick();
    await until(() => !!root.querySelector('#quiz-verdict'), 'correction après délai');
    expect(root.querySelector('.option.right')).not.toBeNull();
    expect(root.textContent).toContain('Vies : 2/3');
    screen.dispose();
  });

  it('reprise après rechargement : même question, même échéance, puis abandon', async () => {
    const { quiz, content } = await player();
    const [demo] = await content.destinations();
    const first = quizScreen(quiz);
    await first.screen.start(demo!.id);
    await until(() => !!root.querySelector('[data-option]'), 'question');
    const prompt = root.querySelector('#quiz-prompt')!.textContent;
    first.screen.dispose();

    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    const again = quizScreen(quiz);
    await again.screen.resume((await currentAttempt(quiz)).id);
    await until(() => !!root.querySelector('[data-option]'), 'question reprise');
    expect(root.querySelector('#quiz-prompt')!.textContent).toBe(prompt);
    expect(root.textContent).toContain('Partie reprise là où tu l’avais laissée.');

    root.querySelector<HTMLButtonElement>('#quiz-abandon')!.click();
    await until(() => root.textContent!.includes('Partie abandonnée'), 'abandon');
    expect(await quiz.activeAttempt()).toBeNull();
    again.screen.dispose();
  });

  it('erreur métier traduite (destination non publiée), jamais le message brut', async () => {
    const { quiz } = await player();
    const {
      rows: [y],
    } = await b.db.query<{ id: string }>(`select id from public.destinations where slug = 'yaounde'`);
    const { screen } = quizScreen(quiz);
    await screen.start(y!.id);
    await flush();
    await until(() => !!root.querySelector('[role="alert"]'), 'erreur');
    expect(root.querySelector('[role="alert"]')!.textContent).toBe('Cette destination n’est pas disponible.');
    screen.dispose();
  });
});
