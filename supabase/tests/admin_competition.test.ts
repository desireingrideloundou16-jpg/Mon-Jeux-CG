import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SupabaseCompetitionAdmin, competitionAdminErrorCode, type TournamentInput } from '../../apps/admin/src/competition/admin';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../scripts/local-backend/server.mjs';

/**
 * Tournois par l'adaptateur RÉEL du back-office, sur le backend local. Règles de saison :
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
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => competitionAdminErrorCode(e));
const INPUT: TournamentInput = {
  kind: 'tournament', nameFr: 'Tournoi de test', nameEn: 'Test tournament', descriptionFr: null, descriptionEn: null, regionCode: null,
  categoryKey: null, questionCount: 3, startsAt: new Date(Date.now() - 3_600_000).toISOString(), endsAt: new Date(Date.now() + 3_600_000).toISOString(),
  maxParticipants: null, qualifierIds: [], qualifiersPerTournament: null, regionTopN: null, rewards: [{ rank_from: 1, rank_to: 1, coins: 10 }], isPublished: false,
};

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());

describe('compétition (back-office réel)', () => {
  it('administrateur : état des saisons, création en brouillon, publication, partie, classement ; modérateur en lecture', async () => {
    const admin = new SupabaseCompetitionAdmin(await clientAs('admin@local.test'));
    const st = await admin.status();
    expect(st).toMatchObject({ lengthDays: 30, leaguesDefined: true, leagueThresholds: [0, 500, 1500, 3000, 6000, 10000], currentSeason: { number: 1 } });
    expect((await admin.list()).some((t) => t.nameFr.startsWith('[DÉMO]'))).toBe(true);

    await admin.save(INPUT, null);
    const created = (await admin.list()).find((t) => t.nameFr === 'Tournoi de test')!;
    expect(created).toMatchObject({ isPublished: false, started: false, rewards: [{ rank_from: 1, rank_to: 1, coins: 10 }] });
    expect((await admin.status()).tournaments[created.id]).toMatchObject({ state: 'draft', participants: 0 });

    const player = newClient();
    await player.auth.signUp({ email: 'compet-admin@test.invalid', password: 'motdepasse-test' });
    await player.rpc('create_my_profile', { p_pseudonym: 'CompetAdm_1', p_region_code: 'CE', p_locale: 'fr' });
    const listed = async () => ((await player.rpc('tournaments_list')).data.tournaments as { id: string }[]).map((t) => t.id);
    expect(await listed()).not.toContain(created.id);
    await admin.save({ ...INPUT, isPublished: true }, created.id);
    expect(await listed()).toContain(created.id);
    const s = await player.rpc('quiz_start_tournament', { p_id: created.id, p_request_id: crypto.randomUUID() });
    expect(s.error).toBeNull();
    expect((await admin.list()).find((t) => t.id === created.id)!.started).toBe(true);
    expect(await code(admin.save({ ...INPUT, isPublished: true, questionCount: 4 }, created.id))).toBe('tournament_started');
    expect((await admin.status()).tournaments[created.id]).toMatchObject({ state: 'open', participants: 1, played: 0 });
    expect((await admin.standings(created.id)).tournament.participants).toBe(1);

    const moderator = new SupabaseCompetitionAdmin(await clientAs('moderateur@local.test'));
    expect((await moderator.list()).length).toBeGreaterThan(0);
    expect(await code(moderator.save(INPUT, null))).toBe('forbidden');
    expect(await code(admin.save({ ...INPUT, nameFr: '[DÉMO] Autre' }, null))).toBe('ok'); // backend local : démonstration autorisée
  });
});
