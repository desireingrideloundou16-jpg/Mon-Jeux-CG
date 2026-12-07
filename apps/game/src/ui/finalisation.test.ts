// @vitest-environment happy-dom
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../../../scripts/local-backend/server.mjs';
import { SupabaseCompetitionApi } from '../game/competition';
import { createI18n } from '../i18n';
import { SupabaseQuizApi } from '../quiz/quizApi';
import { CompetitionScreen, type CompetitionTab } from './competition';
import { ModesScreen, type ModeStart, type ModesTab } from './modes';

/**
 * Finalisation des modes et de la compétition (migration 0021) dans l'interface du jeu, sur le
 * backend local. Règles : valeurs PROPOSÉES du backend local (non validées) ; questions de
 * DÉMONSTRATION (catégorie « culture ») ; tournoi à élimination créé pour le test.
 */
let b: LocalBackend;
let seq = 0;
let root: HTMLElement;
const text = () => root.textContent!.replace(/\s+/g, ' ');
const until = async (cond: () => boolean, label: string) => {
  for (let i = 0; i < 1000 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error(`Délai dépassé : ${label}\n${root.textContent}`);
};
const reset = () => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
};

async function player(region = 'CE') {
  const n = ++seq;
  const c = createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signUp({ email: `final${n}@test.invalid`, password: 'motdepasse-test' });
  if (error) throw error;
  const pseudonym = `Final_${n}`;
  const p = await c.rpc('create_my_profile', { p_pseudonym: pseudonym, p_region_code: region, p_locale: 'fr' });
  if (p.error) throw p.error;
  return { quiz: new SupabaseQuizApi(c), competition: new SupabaseCompetitionApi(c), pseudonym, region };
}
type Player = Awaited<ReturnType<typeof player>>;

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
    const r = await p.quiz.answer(attemptId, n.question.position, wrong ? k!.o.find((o) => o !== k!.c)! : k!.c);
    if (r.attempt.status !== 'in_progress') return r.attempt;
  }
  throw new Error('partie sans fin');
}

async function modes(p: Player, tab: ModesTab) {
  reset();
  const started: ModeStart[] = [];
  const resumed: string[] = [];
  const screen: ModesScreen = new ModesScreen(
    {
      i18n: createI18n('fr'),
      mode: 'local',
      quiz: p.quiz,
      livePollMs: 0,
      onLocaleChange: () => {},
      onBack: () => {},
      onPlay: (s) => started.push(s),
      onResume: (id) => resumed.push(id),
      rerender: () => screen.render(root),
    },
    tab,
  );
  screen.render(root);
  await screen.load();
  return { screen, started, resumed };
}

async function compet(p: Player, tab: CompetitionTab) {
  reset();
  const started: ModeStart[] = [];
  const screen: CompetitionScreen = new CompetitionScreen(
    {
      i18n: createI18n('fr'),
      mode: 'local',
      competition: p.competition,
      quiz: p.quiz,
      region: p.region as 'CE',
      onLocaleChange: () => {},
      onBack: () => {},
      onPlay: (s) => started.push(s),
      onResume: () => {},
      rerender: () => screen.render(root),
    },
    tab,
  );
  screen.render(root);
  await screen.load();
  return { screen, started };
}

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());
beforeEach(reset);

describe('défi du jour et quiz par catégorie', () => {
  it('classement du jour, historique, choix de la difficulté et statistiques', async () => {
    const a = await player('LT');
    let m = await modes(a, 'daily');
    expect(text()).toContain('Une seule participation par jour, vérifiée par le serveur.');
    expect(text()).toContain('Aucune participation pour le moment.');
    root.querySelector<HTMLButtonElement>('#modes-play-daily')!.click();
    await until(() => m.started.length === 1, 'défi démarré');
    await playAll(a, m.started[0]!.attempt.id);

    m = await modes(a, 'daily');
    expect(root.querySelector('#modes-daily-table tr.current')!.textContent).toContain(a.pseudonym);
    expect(text()).toMatch(/Ton rang : \d+ sur \d+/);
    expect(root.querySelector('.history-list li[data-history-day]')!.textContent).toContain('5/5 bonnes réponses');

    // Quiz par catégorie : difficulté choisie, puis statistiques de la catégorie.
    m = await modes(a, 'category');
    const level = root.querySelector<HTMLSelectElement>('select[data-level="culture"]')!;
    expect([...level.options].map((o) => o.value)).toContain('');
    const pick = [...level.options].map((o) => o.value).find((v) => v)!;
    level.value = pick;
    level.dispatchEvent(new Event('change'));
    root.querySelector<HTMLButtonElement>('[data-play-category="culture"]')!.click();
    await until(() => m.started.length === 1, 'quiz de catégorie démarré');
    expect(m.started[0]!.attempt).toMatchObject({ mode: 'category', category_key: 'culture', difficulty: pick });
    await playAll(a, m.started[0]!.attempt.id);
    await modes(a, 'category');
    expect(root.querySelector('tr[data-stat="culture"]')).not.toBeNull();
  });
});

describe('duels', () => {
  it('duel en direct : invitation, acceptation, compte à rebours, ouverture au top départ', async () => {
    const a = await player();
    const bob = await player();
    let ma = await modes(a, 'duels');
    const live = root.querySelector<HTMLInputElement>('input[name="format"][value="live"]')!;
    live.checked = true;
    live.dispatchEvent(new Event('change'));
    const form = root.querySelector<HTMLFormElement>('#modes-duel-form')!;
    (form.elements.namedItem('opponent') as HTMLInputElement).value = bob.pseudonym;
    form.requestSubmit();
    await until(() => text().includes('Défi en direct envoyé'), 'invitation envoyée');
    expect(ma.started).toHaveLength(0);
    expect(root.querySelector('li[data-format="live"]')!.textContent).toContain('En attente de l’acceptation');

    const mb = await modes(bob, 'duels');
    root.querySelector<HTMLButtonElement>('li[data-format="live"] [data-accept]')!.click();
    await until(() => text().includes('Défi accepté'), 'acceptation');
    expect(mb.started).toHaveLength(0);
    expect(root.querySelector('[data-countdown]')!.textContent).toMatch(/Début dans \d+ s/);
    const duelId = root.querySelector<HTMLElement>('li[data-format="live"]')!.dataset.duel!;

    // Top départ (le serveur fixe l'heure) : la partie s'ouvre d'elle-même, une seule fois.
    await b.db.query(`update public.duels set live_starts_at = now() - interval '1 second' where id = $1`, [duelId]);
    ma = await modes(a, 'duels');
    expect(ma.resumed).toHaveLength(1);
    const attempt = ma.resumed[0]!;
    await playAll(a, attempt);
    const mb2 = await modes(bob, 'duels');
    expect(mb2.resumed).toHaveLength(1);
    await playAll(bob, mb2.resumed[0]!, true);
    await modes(a, 'duels');
    expect(root.querySelector(`li[data-duel="${duelId}"]`)!.textContent).toContain('Victoire');
    expect(root.querySelector('#modes-duel-stats')!.textContent).toContain('1 victoire(s)');
  });

  it('égalité : question subsidiaire jouée depuis l’écran des duels', async () => {
    const a = await player();
    const bob = await player();
    const d = await a.quiz.createDuel(bob.pseudonym, 'culture', crypto.randomUUID());
    await playAll(a, d.attempt!.id);
    const acc = await bob.quiz.acceptDuel(d.duel.id, crypto.randomUUID());
    await playAll(bob, acc.attempt!.id);

    const ma = await modes(a, 'duels');
    const li = root.querySelector(`li[data-duel="${d.duel.id}"]`)!;
    expect(li.getAttribute('data-status')).toBe('tiebreak');
    expect(text()).toContain('une question subsidiaire');
    li.querySelector<HTMLButtonElement>('[data-tiebreak]')!.click();
    await until(() => ma.started.length === 1, 'question subsidiaire démarrée');
    expect(ma.started[0]!.attempt).toMatchObject({ is_tiebreak: true, question_count: 1 });
    await playAll(a, ma.started[0]!.attempt.id);
    const mb = await modes(bob, 'duels');
    root.querySelector<HTMLButtonElement>(`li[data-duel="${d.duel.id}"] [data-tiebreak]`)!.click();
    await until(() => mb.started.length === 1, 'question subsidiaire (B)');
    await playAll(bob, mb.started[0]!.attempt.id, true);
    await modes(a, 'duels');
    const done = root.querySelector(`li[data-duel="${d.duel.id}"]`)!.textContent!;
    expect(done).toContain('Victoire');
    expect(done).toContain('départagé par la question subsidiaire');
  });
});

describe('compétition', () => {
  it('classement des régions, ligue et projection, titres honorifiques', async () => {
    const a = await player('NO');
    const s = await a.quiz.startCategory('culture', crypto.randomUUID());
    await playAll(a, s.attempt!.id);

    await compet(a, 'regions');
    expect(root.querySelector('#compet-reg-rule')!.textContent).toContain('moyenne des points de ses 10 meilleurs joueurs');
    expect(root.querySelectorAll('tr[data-region]')).toHaveLength(10);
    expect(root.querySelector('tr[data-region="NO"]')!.className).toBe('current');

    const lb = await compet(a, 'leaderboards');
    lb.screen.setFilters({ scope: 'league' });
    await until(() => text().includes('Classement de ta ligue : Bronze'), 'classement de ligue');

    await compet(a, 'season');
    expect(root.querySelector('#compet-league')!.textContent).toBe('Bronze');
    expect(text()).toContain('Bronze est la première ligue : pas de relégation.');
    expect(root.querySelector('tr[data-league="silver"]')!.textContent).toContain('250');

    await compet(a, 'hall');
    const titles = root.querySelectorAll('#compet-titles li[data-title]');
    expect(titles.length).toBe(8);
    expect(root.querySelector('li[data-title="historian"]')!.textContent).toContain('50 bonnes réponses dans la catégorie, avec au moins 70 % de réussite');
    expect(root.querySelector('li[data-title="cup_champion"]')!.textContent).toContain('vainqueur de la finale de la Coupe du Cameroun');
  });

  it('tournoi à élimination directe : qualification, tableau, match joué depuis l’écran', async () => {
    const [p1, p2] = [await player(), await player('LT')];
    const {
      rows: [t],
    } = await b.db.query<{ id: string }>(
      `insert into public.tournaments (kind, format, bracket_size, round_hours, edition, name_fr, name_en, question_count, category_key, starts_at, ends_at, is_published, rewards)
       values ('tournament', 'knockout', 2, 24, 1, '[DÉMO] Tournoi à élimination', '[DEMO] Knockout', 2, 'culture', now() - interval '1 hour', now() + interval '1 hour', true, '[]')
       returning id`,
    );
    let c1 = await compet(p1, 'tournaments');
    const card = () => root.querySelector(`li[data-tournament="${t!.id}"]`)!;
    expect(card().textContent).toContain('Élimination directe');
    expect(card().textContent).toContain('1ᵉ édition');
    card().querySelector<HTMLButtonElement>('[data-play]')!.click();
    await until(() => c1.started.length === 1, 'qualification démarrée');
    await playAll(p1, c1.started[0]!.attempt.id);
    const q2 = await p2.competition.startTournament(t!.id, crypto.randomUUID());
    await playAll(p2, q2.attempt!.id, true);
    await b.db.query(`update public.tournaments set ends_at = now() - interval '1 minute' where id = $1`, [t!.id]);

    c1 = await compet(p1, 'tournaments');
    expect(card().getAttribute('data-state')).toBe('knockout');
    expect(card().querySelector('[data-my-match]')!.textContent).toContain(`Finale contre ${p2.pseudonym}`);
    card().querySelector<HTMLButtonElement>('[data-match-play]')!.click();
    await until(() => c1.started.length === 1, 'match démarré');
    expect(c1.started[0]!.attempt.mode).toBe('duel');
    await playAll(p1, c1.started[0]!.attempt.id);

    c1 = await compet(p1, 'tournaments');
    expect(card().textContent).toContain('Match joué : en attente de ton adversaire.');
    card().querySelector<HTMLButtonElement>('[data-standings]')!.click();
    await until(() => !!card().querySelector('.bracket'), 'tableau');
    expect(card().querySelector('.bracket h5')!.textContent).toBe('Finale');
  });
});
