// @vitest-environment happy-dom
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../../../scripts/local-backend/server.mjs';
import { SupabaseCompetitionApi } from '../game/competition';
import { createI18n } from '../i18n';
import { SupabaseQuizApi } from '../quiz/quizApi';
import { CompetitionScreen, type CompetitionTab } from './competition';
import type { ModeStart } from './modes';

/**
 * Classements, saison, tournois et Hall of Fame dans l'interface du jeu, sur le backend local.
 * Règles : valeurs PROPOSÉES du backend local (non validées) ; tournoi et questions de DÉMONSTRATION.
 */
let b: LocalBackend;
let seq = 0;
let root: HTMLElement;
const text = () => root.textContent!.replace(/\s+/g, ' ');
const until = async (cond: () => boolean, label: string) => {
  for (let i = 0; i < 1000 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error(`Délai dépassé : ${label}\n${root.textContent}`);
};

async function player(region = 'CE') {
  const n = ++seq;
  const c = createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  await c.auth.signUp({ email: `compet${n}@test.invalid`, password: 'motdepasse-test' });
  const pseudonym = `Compet_${n}`;
  await c.rpc('create_my_profile', { p_pseudonym: pseudonym, p_region_code: region, p_locale: 'fr' });
  return { quiz: new SupabaseQuizApi(c), competition: new SupabaseCompetitionApi(c), pseudonym, region };
}
type Player = Awaited<ReturnType<typeof player>>;
async function playAll(p: Player, attemptId: string) {
  for (let i = 0; i < 50; i++) {
    const n = await p.quiz.next(attemptId);
    if (n.attempt.status !== 'in_progress' || !n.question) return;
    const { rows: [k] } = await b.db.query<{ c: string }>('select correct_option_id as c from public.quiz_attempt_questions where attempt_id = $1 and position = $2', [attemptId, n.question.position]);
    const r = await p.quiz.answer(attemptId, n.question.position, k!.c);
    if (r.attempt.status !== 'in_progress') return;
  }
}
async function open(p: Player, tab: CompetitionTab) {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
  const started: ModeStart[] = [];
  const screen: CompetitionScreen = new CompetitionScreen(
    {
      i18n: createI18n('fr'), mode: 'local', competition: p.competition, quiz: p.quiz, region: p.region as 'CE',
      onLocaleChange: () => {}, onBack: () => {}, onPlay: (s) => started.push(s), onResume: () => {}, rerender: () => screen.render(root),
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
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
});

describe('compétition', () => {
  it('tournoi de démonstration : partie, classement, rang ; classements national et régional ; saison', async () => {
    const a = await player('LT');
    let t = await open(a, 'tournaments');
    expect(text()).toContain('[DÉMO] Tournoi de la semaine');
    expect(text()).toContain('Récompenses : 1ᵉ : 100 Quiz Coins, 1 × Indice');
    root.querySelector<HTMLButtonElement>('[data-play]')!.click();
    await until(() => t.started.length === 1, 'tournoi démarré');
    expect(t.started[0]!.attempt.mode).toBe('tournament');
    await playAll(a, t.started[0]!.attempt.id);
    const score = (await a.quiz.state(t.started[0]!.attempt.id)).attempt.score;

    t = await open(a, 'tournaments');
    expect(text()).toContain(`Ta partie : score ${score} (5/5) · rang 1`);
    expect(root.querySelector('[data-play]')).toBeNull();
    root.querySelector<HTMLButtonElement>('[data-standings]')!.click();
    await until(() => !!root.querySelector('.tournament tr.current'), 'classement du tournoi');
    expect(root.querySelector('.tournament tr.current')!.textContent).toContain(a.pseudonym);

    const lb = await open(a, 'leaderboards');
    expect(text()).toContain(`Ton rang : 1 (${score} points)`);
    expect(root.querySelector('tr.current')!.textContent).toContain('Littoral');
    const scope = root.querySelector<HTMLSelectElement>('select[name="scope"]')!;
    scope.value = 'regional';
    scope.dispatchEvent(new Event('change'));
    await until(() => !!root.querySelector('select[name="region"]') && text().includes('Ton rang'), 'classement régional');
    expect(root.querySelector('select[name="region"] option[selected]')!.getAttribute('value')).toBe('LT');
    expect(lb.screen.region).toBe('LT');

    await open(a, 'season');
    expect(text()).toContain('Saison 1');
    expect(text()).toContain(`Tes points de saison : ${score}`);
    // Chaque joueur commence en Bronze ; la ligue ne change qu'à la clôture de la saison (montée vers Argent projetée).
    expect(root.querySelector('tr[data-league="bronze"]')!.className).toBe('current');
    expect(root.querySelector('#compet-league')!.textContent).toBe('Bronze');
    expect(root.querySelector('#compet-projection')!.textContent).toContain('montée');
    expect(text()).toContain('Légende');

    await open(a, 'hall');
    expect(text()).toContain('Pas encore de champion');
  });
});
