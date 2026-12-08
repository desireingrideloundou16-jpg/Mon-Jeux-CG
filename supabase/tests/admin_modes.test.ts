import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SupabaseModesAdmin, modesOpen } from '../../apps/admin/src/modes/admin';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../scripts/local-backend/server.mjs';

/**
 * État des modes de jeu par l'adaptateur RÉEL du back-office, sur le backend local. Règles :
 * valeurs VALIDÉES (08/12/2026) appliquées par le backend local. Données de TEST, base en mémoire.
 */
let b: LocalBackend;
const { accounts } = JSON.parse(readFileSync(join(process.cwd(), 'scripts/local-backend/dev-accounts.json'), 'utf8')) as {
  accounts: { email: string; password: string }[];
};
const newClient = () => createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
async function clientAs(email: string) {
  const c = newClient();
  const { error } = await c.auth.signInWithPassword({ email, password: accounts.find((a) => a.email === email)!.password });
  if (error) throw error;
  return c;
}

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());

describe('modes de jeu (back-office réel)', () => {
  it('modérateur : règles proposées, tirage du jour après la première partie, compteurs de duels ; joueur refusé', async () => {
    const admin = new SupabaseModesAdmin(await clientAs('moderateur@local.test'));
    const before = await admin.status();
    expect(before).toMatchObject({
      daily: { questionCount: 5, rewardXp: 50, rewardCoins: 20 },
      category: { questionCount: 5, passThreshold: null },
      duel: { questionCount: 5, expiryHours: 48, maxPending: 5, winXp: 50, winCoins: 20 },
      timezone: 'Africa/Douala',
      todayQuestions: [],
      todayPlayers: 0,
    });
    expect(before.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(modesOpen(before)).toEqual({ daily: true, category: true, duel: true });

    const players = [];
    for (const n of [1, 2]) {
      const p = newClient();
      await p.auth.signUp({ email: `modes-admin-${n}@test.invalid`, password: 'motdepasse-test' });
      await p.rpc('create_my_profile', { p_pseudonym: `ModesAdm_${n}`, p_region_code: 'CE', p_locale: 'fr' });
      players.push(p);
    }
    const daily = await players[0]!.rpc('quiz_start_daily_challenge', { p_request_id: crypto.randomUUID() });
    expect(daily.error).toBeNull();
    await players[0]!.rpc('quiz_abandon_attempt', { p_attempt_id: daily.data.attempt.id });
    const duel = await players[0]!.rpc('duel_create', { p_opponent: 'ModesAdm_2', p_category_key: null, p_request_id: crypto.randomUUID() });
    expect(duel.error).toBeNull();

    const after = await admin.status();
    expect(after.todayPlayers).toBe(1);
    expect(after.todayQuestions).toHaveLength(5);
    expect(after.todayQuestions.every((q) => q.status === 'published' && q.promptFr.length > 0)).toBe(true);
    expect(after.duels).toEqual({ pending: 1 });

    await expect(new SupabaseModesAdmin(players[1]!).status()).rejects.toThrow(/forbidden/);
  });
});
