import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SupabaseMissionsAdmin, missionAdminErrorCode, type MissionInput } from '../../apps/admin/src/missions/admin';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../scripts/local-backend/server.mjs';

/**
 * Missions par l'adaptateur RÉEL du back-office, sur le backend local (RLS, déclencheurs,
 * journal). Le joueur reçoit la mission par missions_status(). Données de TEST, base en mémoire ;
 * barèmes : valeurs VALIDÉES (08/12/2026) appliquées par le backend local.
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
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => missionAdminErrorCode(e));
const INPUT: MissionInput = {
  period: 'daily', metric: 'attempts_played', target: 2, titleFr: 'Mission de test', titleEn: 'Test mission',
  rewardXp: 10, rewardCoins: 5, rewardItems: { hint: 1, fifty_fifty: 0 }, isActive: false, startsAt: null, endsAt: null,
};

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());

describe('missions (back-office réel)', () => {
  it('administrateur : liste, état des barèmes, création inactive, activation visible du joueur, journal', async () => {
    const admin = new SupabaseMissionsAdmin(await clientAs('admin@local.test'));
    const before = await admin.list();
    expect(before.filter((m) => m.titleFr.startsWith('[DÉMO]'))).toHaveLength(2);
    expect(await admin.status()).toEqual({
      timezone: 'Africa/Douala',
      weekStartsOn: 1,
      dailyRewards: expect.arrayContaining([{ coins: 10 }, { coins: 50, items: { hint: 1 } }]),
      lifePrice: 100,
      itemPrices: { fifty_fifty: 50, hint: 30 },
      levelThresholds: expect.arrayContaining([0, 38960]),
      levelRewards: expect.arrayContaining([{ level: 50, titleFr: null, titleEn: null, coins: 500, items: { hint: 1 } }]),
      levelTitles: expect.arrayContaining([{ level: 1, fr: 'Nouveau voyageur', en: 'New traveller' }, { level: 50, fr: 'Légende du Cameroun', en: 'Legend of Cameroon' }]),
      streakMilestones: expect.arrayContaining([{ day: 7, xp: 0, coins: 50, items: {}, badge: 'Semaine assidue', cards: 0 }]),
    });

    await admin.save(INPUT, null);
    const created = (await admin.list()).find((m) => m.titleFr === 'Mission de test')!;
    expect(created).toMatchObject({ isActive: false, rewardItems: { hint: 1 }, target: 2 });

    const player = newClient();
    await player.auth.signUp({ email: 'missions-joueur@test.invalid', password: 'motdepasse-test' });
    await player.rpc('create_my_profile', { p_pseudonym: 'Missions_1', p_region_code: 'CE', p_locale: 'fr' });
    const titles = async () => ((await player.rpc('missions_status')).data.missions as { title: { fr: string } }[]).map((m) => m.title.fr);
    expect(await titles()).not.toContain('Mission de test');
    await admin.save({ ...INPUT, isActive: true }, created.id);
    expect(await titles()).toContain('Mission de test');
    // Fenêtre future : la mission active n'est pas encore proposée.
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    await admin.save({ ...INPUT, isActive: true, startsAt: tomorrow }, created.id);
    expect(await titles()).not.toContain('Mission de test');

    const audit = await b.db.query(`select action from public.audit_logs where target_type = 'missions' and target_id = $1 order by id`, [created.id]);
    expect(audit.rows.map((r) => (r as { action: string }).action)).toEqual(['missions.insert', 'missions.update', 'missions.update']);
  });

  it('refus de la base : récompense invalide, titre « démo », modérateur en lecture seule, joueur sans accès', async () => {
    const admin = new SupabaseMissionsAdmin(await clientAs('admin@local.test'));
    expect(await code(admin.save({ ...INPUT, rewardItems: { inconnu: 1 } }, null))).toBe('mission_invalid_reward');
    expect(await code(admin.save({ ...INPUT, target: 0 }, null))).toBe('invalid_data');
    // Backend local : le contenu « démo » y est autorisé (schéma devlocal) ; refusé ailleurs (voir economy.test.ts).
    const moderator = new SupabaseMissionsAdmin(await clientAs('moderateur@local.test'));
    expect((await moderator.list()).length).toBeGreaterThan(0);
    expect((await moderator.status()).timezone).toBe('Africa/Douala');
    expect(await code(moderator.save(INPUT, null))).toBe('forbidden');
    const [m] = await moderator.list();
    expect(await code(moderator.save({ ...INPUT, isActive: false }, m!.id))).toBe('forbidden');

    const player = newClient();
    await player.auth.signUp({ email: 'missions-joueur2@test.invalid', password: 'motdepasse-test' });
    const asPlayer = new SupabaseMissionsAdmin(player);
    expect(await asPlayer.list()).toEqual([]);
    expect(await code(asPlayer.status())).toBe('forbidden');
  });
});
