// @vitest-environment happy-dom
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../../../scripts/local-backend/server.mjs';
import { createI18n } from '../i18n';
import { SupabaseQuizApi } from '../quiz/quizApi';
import { PlayerScreen } from './player';

/**
 * Profil et niveaux sur le backend local. Seuils (50) et récompenses de niveau : valeurs
 * PROPOSÉES du backend local (local-settings.json), non validées. XP de TEST versée par
 * l'administration de la base.
 */
let b: LocalBackend;
let root: HTMLElement;
const text = () => root.textContent!.replace(/\s+/g, ' ');

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());

describe('profil du joueur', () => {
  it('niveau sur 50, barre d’XP, tableau des niveaux avec récompense reçue', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    const c = createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await c.auth.signUp({ email: 'profil1@test.invalid', password: 'motdepasse-test' });
    await c.rpc('create_my_profile', { p_pseudonym: 'Profil_1', p_region_code: 'LT', p_locale: 'fr' });
    // Seuils proposés : niveau 5 à 480 XP, niveau 6 à 680 XP ; récompense du niveau 5 : 50 coins + 1 indice.
    await b.db.query(
      `insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key)
       values ($1, 'xp', 500, 'test_reward', 'test', 'x', gen_random_uuid()::text)`,
      [data.user!.id],
    );
    const screen: PlayerScreen = new PlayerScreen({
      i18n: createI18n('fr'),
      mode: 'local',
      quiz: new SupabaseQuizApi(c),
      profile: { pseudonym: 'Profil_1', regionCode: 'LT', locale: 'fr' },
      onLocaleChange: () => {},
      onBack: () => {},
      rerender: () => screen.render(root),
    });
    screen.render(root);
    await screen.load();
    expect(text()).toContain('Niveau 5 sur 50');
    expect(text()).toContain('500 XP');
    expect(text()).toContain('Encore 180 XP pour le niveau 6');
    expect(root.querySelectorAll('tbody tr')).toHaveLength(50);
    const five = root.querySelector('tr[data-level="5"]')!;
    expect(five.className).toBe('current');
    expect(five.textContent).toContain('50 Quiz Coins, 1 × Indice');
    expect(five.textContent).toContain('reçue');
    expect(root.querySelector('tr[data-level="10"]')!.textContent).not.toContain('reçue');
    expect(root.querySelector('.stat dd')!.textContent).toBe('50');
  });
});
