// @vitest-environment happy-dom
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../../../scripts/local-backend/server.mjs';
import { SupabaseEconomyApi } from '../game/economy';
import { createI18n } from '../i18n';
import { SupabaseQuizApi } from '../quiz/quizApi';
import { EconomyScreen, type EconomyTab } from './economy';
import { renderHome, type HomeContext } from './home';
import { QuizScreen } from './quiz';

/**
 * Récompenses, missions, boutique, inventaire, historique et bonus en partie, dans l'interface
 * du jeu, sur le backend local (vraies migrations, base en mémoire) avec les MÊMES adaptateurs
 * Supabase que le jeu. Les barèmes utilisés sont les valeurs PROPOSÉES du backend local
 * (scripts/local-backend/local-settings.json), non validées ; les missions sont celles de
 * démonstration. Les bonnes réponses sont lues par l'administration de la base.
 */
let b: LocalBackend;
let seq = 0;
let root: HTMLElement;
const until = async (cond: () => boolean, label: string) => {
  for (let i = 0; i < 1000 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error(`Délai dépassé : ${label}\n${root.textContent}`);
};
const client = () => createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const apis = (c: SupabaseClient) => ({ client: c, quiz: new SupabaseQuizApi(c), economy: new SupabaseEconomyApi(c) });

async function player() {
  const n = ++seq;
  const c = client();
  const { data, error } = await c.auth.signUp({ email: `eco${n}@test.invalid`, password: 'motdepasse-test' });
  if (error) throw error;
  const p = await c.rpc('create_my_profile', { p_pseudonym: `Eco_${n}`, p_region_code: 'CE', p_locale: 'fr' });
  if (p.error) throw p.error;
  return { ...apis(c), id: data.user!.id };
}
/** Pièces de TEST versées par l'administration de la base (jamais par le joueur). */
const giveCoins = (uid: string, amount: number) =>
  b.db.query(
    `insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key)
     values ($1, 'coins', $2, 'test_reward', 'test', 'x', gen_random_uuid()::text)`,
    [uid, amount],
  );

function economyScreen(api: ReturnType<typeof apis>, tab: EconomyTab) {
  let changed = 0;
  const screen: EconomyScreen = new EconomyScreen(
    {
      i18n: createI18n('fr'),
      mode: 'local',
      economy: api.economy,
      onLocaleChange: () => {},
      onBack: () => {},
      onChanged: () => changed++,
      rerender: () => screen.render(root),
    },
    tab,
  );
  return { screen, changed: () => changed };
}
const button = (label: string) => [...root.querySelectorAll('button')].find((x) => x.textContent?.trim() === label) as HTMLButtonElement | undefined;
const text = () => root.textContent!.replace(/\s+/g, ' ');

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
});

describe('accueil', () => {
  const ctx = (over: Partial<HomeContext>): HomeContext => ({
    i18n: createI18n('fr'),
    mode: 'local',
    profile: null,
    notice: null,
    onLocaleChange: () => {},
    onSignIn: () => {},
    onSignOut: () => {},
    adventure: { available: true, resume: false, lives: null },
    onContinue: () => {},
    ...over,
  });

  it('tuiles « Récompenses et missions » et « Boutique » actives pour un joueur ; « Bientôt » sinon', () => {
    const opened: string[] = [];
    const economy = { available: true, onOpen: (t: string) => opened.push(t) };
    renderHome(root, ctx({ economy }));
    expect(button('Récompenses et missions')!.disabled).toBe(true);
    renderHome(root, ctx({ economy, profile: { pseudonym: 'Eco', regionCode: 'CE', locale: 'fr' } as HomeContext['profile'] }));
    button('Récompenses et missions')!.click();
    button('Boutique')!.click();
    expect(opened).toEqual(['rewards', 'shop']);
    expect(button('Défi du jour')!.disabled).toBe(true); // modes non fournis : « Bientôt »
  });
});

describe('récompense quotidienne, boutique, inventaire et historique', () => {
  it('récupère la récompense du jour, achète un objet, retrouve tout dans l’historique', async () => {
    const p = await player();
    const { screen, changed } = economyScreen(p, 'rewards');
    screen.render(root);
    await screen.load();
    expect(text()).toContain('Série de connexion : 1 jour(s)');
    expect(text()).toContain('Récompense du jour : 10 Quiz Coins');
    button('Récupérer')!.click();
    await until(() => text().includes('Récompense ajoutée.'), 'récompense');
    expect(text()).toMatch(/Récupérée aujourd’hui\. Prochaine récompense :/);
    expect(button('Récupérer')).toBeUndefined();
    expect(changed()).toBe(1);

    // Missions de démonstration : progression serveur, pas encore réclamables.
    expect(text()).toContain('[DÉMO] Donner 3 bonnes réponses aujourd’hui');
    expect(text()).toContain('Progression : 0 sur 3');
    expect(text()).toContain('Récompense : 50 Quiz Coins, 1 × Bonus 50/50');
    expect(root.querySelector('[data-mission]')).toBeNull();

    // Boutique : 10 pièces ne suffisent pas ; avec 100 pièces de test, achat d'un indice (30).
    screen.setTab('shop');
    await until(() => text().includes('Solde : 10 Quiz Coins'), 'solde');
    expect(root.querySelector<HTMLButtonElement>('[data-buy="hint"]')!.disabled).toBe(true);
    await giveCoins(p.id, 100);
    await screen.load();
    root.querySelector<HTMLButtonElement>('[data-buy="hint"]')!.click();
    await until(() => text().includes('Achat effectué.'), 'achat');
    expect(text()).toContain('Solde : 80 Quiz Coins');
    expect(root.querySelector('[data-item="hint"] dd')!.textContent).toBe('1');
    // Vie : 100 pièces requises, 80 disponibles → bouton désactivé.
    expect(root.querySelector<HTMLButtonElement>('[data-buy="life"]')!.disabled).toBe(true);

    screen.setTab('history');
    await until(() => !!root.querySelector('table.history'), 'historique');
    const rows = [...root.querySelectorAll('table.history tr')].map((r) => r.textContent!.replace(/\s+/g, ' '));
    expect(rows.some((r) => r.includes('Achat en boutique') && r.includes('−30 Quiz Coins'))).toBe(true);
    expect(rows.some((r) => r.includes('Achat en boutique') && r.includes('+1 × Indice'))).toBe(true);
    expect(rows.some((r) => r.includes('Récompense quotidienne') && r.includes('+10 Quiz Coins'))).toBe(true);
    expect(rows.some((r) => r.includes('Autre opération') && r.includes('+100 Quiz Coins'))).toBe(true);
  });

  it('refus serveur affiché (vies déjà pleines), aucune pièce dépensée', async () => {
    const p = await player();
    await giveCoins(p.id, 150);
    const { screen } = economyScreen(p, 'shop');
    screen.render(root);
    await screen.load();
    root.querySelector<HTMLButtonElement>('[data-buy="life"]')!.click();
    await until(() => text().includes('Tes vies sont déjà au maximum.'), 'refus');
    expect(text()).toContain('Solde : 150 Quiz Coins');
  });
});

describe('bonus en partie et mission accomplie', () => {
  it('50/50 retire deux mauvaises réponses, reste appliqué à la reprise ; mission réclamée ensuite', async () => {
    const p = await player();
    await giveCoins(p.id, 50);
    await p.economy.buy('fifty_fifty', crypto.randomUUID());
    const { data: demo } = await p.client.from('destinations').select('id').eq('slug', 'demo-locale-fictive').single();

    const make = () => {
      const s: QuizScreen = new QuizScreen({
        i18n: createI18n('fr'),
        mode: 'local',
        quiz: p.quiz,
        economy: p.economy,
        onLocaleChange: () => {},
        onExit: () => {},
        rerender: () => s.render(root),
        confirm: () => true,
      });
      return s;
    };
    // Partie lancée par le moteur ; si la question servie est un vrai/faux (50/50 inapplicable),
    // on y répond pour passer à une question à 4 propositions.
    const { attempt } = await p.quiz.startAdventure(demo!.id, crypto.randomUUID());
    const served = async () =>
      (
        await b.db.query<{ position: number; correct_option_id: string; option_order: string[] }>(
          `select position, correct_option_id, option_order from public.quiz_attempt_questions where attempt_id = $1 and served_at is not null and answered_at is null`,
          [attempt.id],
        )
      ).rows[0]!;
    await p.quiz.next(attempt.id);
    let key = await served();
    if (key.option_order.length < 4) {
      await p.quiz.answer(attempt.id, key.position, key.correct_option_id);
      await p.quiz.next(attempt.id);
      key = await served();
    }
    expect(key.option_order).toHaveLength(4);
    const first = make();
    await first.resume(attempt.id);
    await until(() => !!button('50/50 (1)'), 'bouton 50/50');
    expect(button('Indice (0)')!.disabled).toBe(true);
    button('50/50 (1)')!.click();
    await until(() => root.querySelectorAll('.option.removed').length === 2, '2 propositions retirées');
    expect(button('50/50 (0)')!.disabled).toBe(true);
    expect(root.querySelector(`[data-option="${key.correct_option_id}"]`)).not.toBeNull();
    first.dispose();

    // Reprise (rechargement) : le 50/50 reste appliqué, sans nouvel objet consommé.
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    const second = make();
    await second.resume(attempt.id);
    await until(() => root.querySelectorAll('.option.removed').length === 2, 'reprise du 50/50');
    expect(button('50/50 (0)')!.disabled).toBe(true);
    second.dispose();

    // Trois bonnes réponses (moteur serveur) → la mission du jour devient réclamable.
    for (let i = 0; i < 3; i++) {
      const cur = (await p.quiz.state(attempt.id)).question ?? (await p.quiz.next(attempt.id)).question!;
      const {
        rows: [k],
      } = await b.db.query<{ c: string }>('select correct_option_id as c from public.quiz_attempt_questions where attempt_id = $1 and position = $2', [
        attempt.id,
        cur.position,
      ]);
      await p.quiz.answer(attempt.id, cur.position, k!.c);
    }
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    const { screen } = economyScreen(p, 'rewards');
    screen.render(root);
    await screen.load();
    const claim = root.querySelector<HTMLButtonElement>('[data-mission][aria-label*="3 bonnes réponses"]')!;
    expect(claim).not.toBeNull();
    claim.click();
    await until(() => text().includes('Récompense réclamée'), 'mission réclamée');
    expect((await p.economy.shop()).coins).toBe(20);
  });
});
