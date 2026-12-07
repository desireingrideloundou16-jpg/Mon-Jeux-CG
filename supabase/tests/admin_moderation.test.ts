import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SupabaseModerationAdmin, moderationAdminErrorCode } from '../../apps/admin/src/moderation/admin';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../scripts/local-backend/server.mjs';

/**
 * Modération par l'adaptateur RÉEL du back-office, sur le backend local. Joueurs de TEST,
 * base en mémoire.
 */
let b: LocalBackend;
const { accounts } = JSON.parse(readFileSync(join(process.cwd(), 'scripts/local-backend/dev-accounts.json'), 'utf8')) as {
  accounts: { email: string; password: string }[];
};
const newClient = () => createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
async function staff(email: string) {
  const c = newClient();
  const { error } = await c.auth.signInWithPassword({ email, password: accounts.find((a) => a.email === email)!.password });
  if (error) throw error;
  return c;
}
async function player(n: number): Promise<[SupabaseClient, string]> {
  const c = newClient();
  await c.auth.signUp({ email: `moder${n}@test.invalid`, password: 'motdepasse-test' });
  const p = `Moder_${n}`;
  await c.rpc('create_my_profile', { p_pseudonym: p, p_region_code: 'CE', p_locale: 'fr' });
  return [c, p];
}
const ok = async <T>(p: PromiseLike<{ data: T; error: unknown }>) => {
  const { data, error } = await p;
  if (error) throw error;
  return data;
};

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());

describe('modération (back-office réel)', () => {
  it('signalement d’un joueur → restriction ; levée ; joueur sans accès', async () => {
    const [a, pa] = await player(1);
    const [c, pc] = await player(2);
    await ok(c.rpc('report_create', { p_kind: 'player', p_target: pa, p_reason: 'insult', p_details: 'Insulte en duel' }));

    const mod = new SupabaseModerationAdmin(await staff('moderateur@local.test'));
    expect((await mod.status()).open_reports).toBeGreaterThanOrEqual(1);
    const rep = (await mod.reports('open')).find((r) => r.target_player === pa)!;
    expect(rep).toMatchObject({ target_kind: 'player', details: 'Insulte en duel', reporter: pc });
    expect(await mod.resolve(rep.id, 'restrict', 'Test', 0).then(() => 'ok', moderationAdminErrorCode)).toBe('invalid_data');
    await mod.resolve(rep.id, 'restrict', 'Test', 3);
    expect(await mod.resolve(rep.id, 'dismiss', null, null).then(() => 'ok', moderationAdminErrorCode)).toBe('report_closed');
    expect((await mod.restrictions()).map((r) => r.pseudonym)).toContain(pa);
    expect((await a.rpc('suggestion_create', { p_kind: 'new_question', p_question_id: null, p_category_key: 'history', p_body: 'Proposition de question restreinte ?' })).error?.message).toContain('social_restricted');
    await mod.lift(pa);
    expect((await mod.restrictions()).map((r) => r.pseudonym)).not.toContain(pa);
    expect((await mod.reports('actioned')).some((r) => r.id === rep.id)).toBe(true);
    expect(Array.isArray(await mod.feedback())).toBe(true);
    expect(await new SupabaseModerationAdmin(a).status().then(() => 'ok', moderationAdminErrorCode)).toBe('forbidden');
  });
});
