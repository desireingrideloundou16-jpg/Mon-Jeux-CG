// @vitest-environment happy-dom
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../../../scripts/local-backend/server.mjs';
import { SupabaseEconomyApi } from '../game/economy';
import { SupabaseSocialApi } from '../game/social';
import { createI18n } from '../i18n';
import { SupabaseQuizApi } from '../quiz/quizApi';
import { EconomyScreen } from './economy';
import { renderHome, type HomeContext } from './home';
import { PlayerScreen } from './player';

/**
 * Progression dans l'interface, sur le backend local (vraies migrations, barèmes VALIDÉS le
 * 08/12/2026, vrais badges de série de la migration 0029) : calendrier de 7 jours, paliers de série, historique
 * filtré, missions terminées, badges, montée de niveau sur l'accueil.
 */
let b: LocalBackend;
let seq = 0;
let root: HTMLElement;
const until = async (cond: () => boolean, label: string) => {
  for (let i = 0; i < 1000 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error(`Délai dépassé : ${label}\n${root.textContent}`);
};
const text = () => root.textContent!.replace(/\s+/g, ' ');

async function player() {
  const n = ++seq;
  const c: SupabaseClient = createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signUp({ email: `prog${n}@test.invalid`, password: 'motdepasse-test' });
  if (error) throw error;
  const p = await c.rpc('create_my_profile', { p_pseudonym: `Prog_${n}`, p_region_code: 'CE', p_locale: 'fr' });
  if (p.error) throw p.error;
  return { client: c, id: data.user!.id, quiz: new SupabaseQuizApi(c), economy: new SupabaseEconomyApi(c), social: new SupabaseSocialApi(c) };
}
const grantXp = (id: string, xp: number) =>
  b.db.query(`select public._grant($1, $2, 0, null, 'mission_reward', 'test', $3, $3)`, [id, xp, `test:${crypto.randomUUID()}`]);

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
});

describe('récompenses : calendrier de 7 jours, séries, missions terminées, historique', () => {
  it('calendrier, réclamation unique, paliers avec badges, historique filtré', async () => {
    const p = await player();
    let changed = 0;
    const screen: EconomyScreen = new EconomyScreen({
      i18n: createI18n('fr'),
      mode: 'local',
      economy: p.economy,
      onLocaleChange: () => {},
      onBack: () => {},
      onChanged: () => changed++,
      rerender: () => screen.render(root),
    });
    await screen.load();
    const days = [...root.querySelectorAll<HTMLElement>('.cal-day')];
    expect(days).toHaveLength(7);
    expect(days[0]!.className).toContain('today');
    expect(days[0]!.getAttribute('aria-current')).toBe('date');
    expect(days[2]!.textContent).toContain('20 Quiz Coins');
    expect(days[2]!.textContent).not.toContain('Carte');
    expect(text()).toContain('Calendrier de 7 jours');
    const miles = [...root.querySelectorAll<HTMLElement>('[data-milestone]')].map((m) => m.dataset.milestone);
    expect(miles).toEqual(['2', '7', '15', '30']);
    expect(root.querySelector('[data-milestone="15"]')!.textContent).toContain('Trophée « Trophée de la quinzaine »');
    expect(text()).toContain('Aucune mission terminée pour l’instant.');

    root.querySelector<HTMLButtonElement>('#eco-claim-daily')!.click();
    await until(() => root.querySelector('.cal-day')?.className.includes('claimed') ?? false, 'jour 1 réclamé');
    expect(root.querySelector('#eco-claim-daily')).toBeNull();
    expect(changed).toBe(1);
    await expect(p.economy.claimDaily()).rejects.toMatchObject({ message: expect.stringContaining('daily_already_claimed') });

    await grantXp(p.id, 15);
    screen.setTab('history');
    await until(() => !!root.querySelector('table.history'), 'historique');
    expect(root.querySelectorAll('table.history tr')).toHaveLength(2); // XP + Quiz Coins du jour 1
    root.querySelector<HTMLButtonElement>('[data-history-kind="xp"]')!.click();
    await until(() => root.querySelector('[data-history-kind="xp"]')?.getAttribute('aria-pressed') === 'true' && !!root.querySelector('table.history'), 'filtre XP');
    const rows = [...root.querySelectorAll('table.history tr')].map((r) => r.textContent!.replace(/\s+/g, ' '));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('+15 XP');
  });
});

describe('progression : badges, derniers gains, montée de niveau', () => {
  it('écran de progression et notifications sur l’accueil', async () => {
    const p = await player();
    await grantXp(p.id, 200); // seuils proposés : 80 (niv. 2), 180 (niv. 3)
    const screen: PlayerScreen = new PlayerScreen({
      i18n: createI18n('fr'),
      mode: 'local',
      quiz: p.quiz,
      profile: { userId: p.id, pseudonym: 'Prog_Test', regionCode: 'CE', locale: 'fr' } as never,
      economy: p.economy,
      onLocaleChange: () => {},
      onBack: () => {},
      rerender: () => screen.render(root),
    });
    await screen.load();
    expect(text()).toContain('Niveau 3');
    expect(text()).toContain('Nouveau voyageur');
    const badges = [...root.querySelectorAll<HTMLElement>('.badge-item')];
    expect(badges.map((x) => x.dataset.badge)).toEqual(['serie_7_jours', 'serie_15_jours', 'serie_30_jours']);
    expect(badges.every((x) => x.className.includes('locked'))).toBe(true);
    expect(root.querySelector('#player-xp')!.parentElement!.textContent).toContain('+200 XP');
    expect(root.querySelector('tr[data-level="1"]')!.textContent).toContain('Nouveau voyageur');
    expect(root.querySelector('tr[data-level="5"]')!.textContent).toContain('Explorateur');

    const list = await p.social.notifications(30);
    const notices = list.items.filter((n) => !n.read && n.kind === 'level_up');
    expect(notices.map((n) => n.data.level).sort()).toEqual([2, 3]);
    let dismissed = 0;
    const ctx: HomeContext = {
      i18n: createI18n('fr'),
      mode: 'local',
      profile: { userId: p.id, pseudonym: 'Prog_Test', regionCode: 'CE', locale: 'fr' } as HomeContext['profile'],
      notice: null,
      onLocaleChange: () => {},
      onSignIn: () => {},
      onSignOut: () => {},
      adventure: { available: true, resume: false, lives: null },
      onContinue: () => {},
      progress: { notices, onDismiss: () => dismissed++ },
    };
    renderHome(root, ctx);
    expect(text()).toContain('Niveau 2 atteint !');
    expect(text()).toContain('Niveau 3 atteint !');
    root.querySelector<HTMLButtonElement>('#progress-dismiss')!.click();
    expect(dismissed).toBe(1);
    await p.social.markRead(notices.map((n) => n.id));
    expect((await p.social.notifications(30)).items.filter((n) => !n.read && n.kind === 'level_up')).toHaveLength(0);
    renderHome(root, { ...ctx, progress: { notices: [], onDismiss: () => {} } });
    expect(root.querySelector('.progress-notices')).toBeNull();
  });
});
