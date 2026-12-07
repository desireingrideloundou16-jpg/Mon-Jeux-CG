// @vitest-environment happy-dom
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../../../scripts/local-backend/server.mjs';
import { SupabaseSocialApi } from '../game/social';
import { createI18n } from '../i18n';
import { SupabaseQuizApi } from '../quiz/quizApi';
import { ReviewScreen } from './review';
import { SocialScreen, type SocialTab } from './social';

/**
 * Joueurs (recherche, profil, défi, blocage, signalement), notifications et avis sur les questions
 * dans l'interface du jeu, sur le backend local. Pas d'amis ni de messagerie (retirés).
 * Joueurs de TEST ; questions de DÉMONSTRATION du backend local.
 */
let b: LocalBackend;
let seq = 0;
let root: HTMLElement;
const text = () => root.textContent!.replace(/\s+/g, ' ');
const until = async (cond: () => boolean, label: string) => {
  for (let i = 0; i < 1000 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error(`Délai dépassé : ${label}\n${root.textContent}`);
};
const click = async (sel: string, label = sel) => {
  await until(() => !!root.querySelector(sel), label);
  (root.querySelector(sel) as HTMLElement).click();
};
async function player() {
  const n = ++seq;
  const c = createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  await c.auth.signUp({ email: `social-ui${n}@test.invalid`, password: 'motdepasse-test' });
  const pseudonym = `SocialUi_${n}`;
  await c.rpc('create_my_profile', { p_pseudonym: pseudonym, p_region_code: 'CE', p_locale: 'fr' });
  return { social: new SupabaseSocialApi(c), quiz: new SupabaseQuizApi(c), pseudonym };
}
type Player = Awaited<ReturnType<typeof player>>;
function mount() {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
}
async function openSocial(p: Player, tab: SocialTab = 'players') {
  mount();
  const calls: string[] = [];
  const screen: SocialScreen = new SocialScreen(
    {
      i18n: createI18n('fr'), mode: 'local', social: p.social,
      onLocaleChange: () => {}, onBack: () => calls.push('back'), onChallenge: (x) => calls.push(`challenge:${x}`),
      onOpenDuels: () => calls.push('duels'), onPropose: () => calls.push('propose'), rerender: () => screen.render(root),
    },
    tab,
  );
  screen.render(root);
  await screen.load();
  return { screen, calls };
}
const submit = (sel: string) => root.querySelector<HTMLFormElement>(sel)!.dispatchEvent(new Event('submit', { cancelable: true }));
const setValue = (sel: string, v: string) => ((root.querySelector(sel) as HTMLInputElement).value = v);

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());

describe('écran Social', () => {
  it('recherche, profil simple, défi, notification de duel, signalement, blocage', async () => {
    const a = await player();
    const c = await player();
    // A cherche C : profil simple, sans amitié ni statut en ligne.
    const as = await openSocial(a);
    expect(root.querySelector('[data-tab="friends"], [data-tab="messages"]')).toBeNull();
    setValue('#soc-search-form input[name=q]', c.pseudonym);
    submit('#soc-search-form');
    await click(`[data-profile="${c.pseudonym}"]`, 'résultat de recherche');
    await until(() => text().includes('Membre depuis le'), 'profil public');
    for (const gone of ['Ajouter en ami', 'En ligne', 'Hors ligne', 'Écrire']) expect(text()).not.toContain(gone);
    await click(`[data-challenge="${c.pseudonym}"]`);
    expect(as.calls).toContain(`challenge:${c.pseudonym}`);

    // Signalement du joueur.
    await click(`[data-report-player="${c.pseudonym}"]`);
    expect(text()).toContain('La modération voit seulement l’élément signalé.');
    (root.querySelector('select[name=reason]') as HTMLSelectElement).value = 'spam';
    submit('#soc-report-form');
    await until(() => text().includes('Signalement envoyé à la modération.'), 'signalé');
    const [r] = (await b.db.query<{ reason: string; target_kind: string }>(`select reason, target_kind from public.reports order by created_at desc limit 1`)).rows;
    expect(r).toEqual({ reason: 'spam', target_kind: 'player' });

    // Défi en duel (sans amitié) : notification chez C, qui ouvre ses duels.
    await b.db.query(`update public.app_settings set value = '{"question_count": 2, "expiry_hours": 24, "max_pending": 5}' where key = 'duel_rules' and (value ->> 'question_count') is null`);
    const d = await a.quiz.createDuel(c.pseudonym, null, crypto.randomUUID());
    const cs = await openSocial(c, 'notifications');
    expect(text()).toContain(`${a.pseudonym} te défie en duel.`);
    await click('[data-notif]');
    await until(() => cs.calls.includes('duels'), 'ouverture des duels');
    await a.quiz.abandon(d.attempt!.id);

    // Blocage en deux temps, puis liste des joueurs bloqués.
    await openSocial(c);
    cs.screen.openProfile(a.pseudonym);
    await click(`[data-block="${a.pseudonym}"]`);
    expect(text()).toContain('Confirmer le blocage');
    await click(`[data-block="${a.pseudonym}"]`);
    await until(() => text().includes('Joueurs bloqués'), 'bloqué');
    await click(`[data-unblock="${a.pseudonym}"]`);
    await until(() => text().includes(`${a.pseudonym} est débloqué.`), 'débloqué');
  });

  it('revue d’une partie : note, commentaire, correction, proposition de question', async () => {
    const a = await player();
    const cat = await a.quiz.categories();
    const playable = cat.enabled ? cat.categories.find((x) => x.playable) : undefined;
    expect(playable).toBeDefined();
    const s = await a.quiz.startCategory(playable!.key, crypto.randomUUID());
    for (let i = 0; i < 50; i++) {
      const n = await a.quiz.next(s.attempt.id);
      if (n.attempt.status !== 'in_progress' || !n.question) break;
      const { rows: [k] } = await b.db.query<{ c: string }>('select correct_option_id as c from public.quiz_attempt_questions where attempt_id = $1 and position = $2', [s.attempt.id, n.question.position]);
      const r = await a.quiz.answer(s.attempt.id, n.question.position, k!.c);
      if (r.attempt.status !== 'in_progress') break;
    }
    mount();
    const screen: ReviewScreen = new ReviewScreen({
      i18n: createI18n('fr'), mode: 'local', social: a.social, quiz: a.quiz, attemptId: s.attempt.id,
      onLocaleChange: () => {}, onBack: () => {}, rerender: () => screen.render(root),
    });
    screen.render(root);
    await screen.load();
    expect(root.querySelectorAll('[data-open]').length).toBeGreaterThan(0);
    await click('[data-open]');
    await until(() => !!root.querySelector('[data-rate="4"]'), 'étoiles');
    await click('[data-rate="4"]');
    await until(() => text().includes('Note enregistrée.'), 'note');
    expect(text()).toContain('Moyenne 4.0/5 (1 avis)');
    setValue('.comment-form textarea', 'Très instructif.');
    submit('.comment-form');
    await until(() => text().includes('Très instructif.'), 'commentaire');
    await click('#rev-suggest');
    setValue('.suggest-form textarea', 'La formulation pourrait être plus précise.');
    submit('.suggest-form');
    await until(() => text().includes('Suggestion envoyée à l’équipe éditoriale.'), 'correction');
    setValue('#rev-propose textarea', 'Quelle est la capitale du Cameroun ? Réponse : Yaoundé.');
    submit('#rev-propose');
    await until(() => (text().match(/En attente/g) ?? []).length >= 2, 'mes suggestions');
    expect(text()).toContain('Nouvelle question');
  });
});
