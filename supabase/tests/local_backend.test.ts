import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend } from '../../scripts/local-backend/server.mjs';

/**
 * Backend local unique (scripts/local-backend) piloté par le VRAI client Supabase, comme le jeu
 * et le back-office : authentification, tables, fonctions SQL, stockage, droits.
 * Les destinations et questions créées ici sont des données de TEST (base en mémoire).
 */
type Backend = Awaited<ReturnType<typeof startLocalBackend>>;
let b: Backend;
const accounts = { admin: ['admin@local.test', 'local-test-admin'], moderator: ['moderateur@local.test', 'local-test-moderateur'] } as const;

const client = () => createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
async function signIn(email: string, password: string) {
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return c;
}
let seq = 0;
async function newPlayer() {
  const n = ++seq;
  const c = client();
  const { data, error } = await c.auth.signUp({ email: `joueur${n}@test.invalid`, password: 'motdepasse-test' });
  expect(error).toBeNull();
  expect(data.session).not.toBeNull();
  const profile = await c.rpc('create_my_profile', { p_pseudonym: `Testeur_${n}`, p_region_code: 'CE', p_locale: 'fr' });
  expect(profile.error).toBeNull();
  return c;
}
const ok = <T>(r: { data: T; error: unknown }) => {
  if (r.error) throw new Error(JSON.stringify(r.error));
  return r.data;
};
/** Bonne réponse lue par l'administration de la base (jamais accessible au joueur). */
const correct = async (attempt: string, pos: number) =>
  (await b.db.query<{ c: string }>('select correct_option_id as c from public.quiz_attempt_questions where attempt_id = $1 and position = $2', [attempt, pos])).rows[0]!.c;

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());

describe('backend local : authentification et joueur', () => {
  it('inscription, profil, connexion ; mauvais mot de passe refusé avec le code Supabase', async () => {
    const c = await newPlayer();
    const user = ok(await c.auth.getUser()).user;
    expect(user.email).toBe('joueur1@test.invalid');
    const me = ok(await c.from('profiles').select('pseudonym, region_code').eq('id', user.id).maybeSingle());
    expect(me).toEqual({ pseudonym: 'Testeur_1', region_code: 'CE' });
    const bad = await client().auth.signInWithPassword({ email: 'joueur1@test.invalid', password: 'mauvais-mot' });
    expect(bad.error?.code).toBe('invalid_credentials');
    const dup = await client().auth.signUp({ email: 'joueur1@test.invalid', password: 'motdepasse-test' });
    expect(dup.error?.code).toBe('user_already_exists');
  });

  it('erreurs métier transmises telles quelles (code lu par l’interface)', async () => {
    const c = await newPlayer();
    const r = await c.rpc('create_my_profile', { p_pseudonym: 'Autre_1', p_region_code: 'CE', p_locale: 'fr' });
    expect(r.error?.message).toContain('profile_already_exists');
  });

  it('un anonyme ne lit que le contenu publié et ne peut pas jouer', async () => {
    const anon = client();
    const list = ok(await anon.from('destinations').select('slug, status'));
    expect(list).toEqual([{ slug: 'demo-locale-fictive', status: 'published' }]);
    expect((await anon.rpc('quiz_my_active_attempt')).error).not.toBeNull();
  });
});

describe('backend local : partie complète et progression calculée par le serveur', () => {
  it('partie réussie → XP et pièces (barèmes VALIDÉS appliqués par le backend local), niveau', async () => {
    const c = await newPlayer();
    const before = ok(await c.rpc('get_my_progress'));
    expect(before).toMatchObject({ xp: 0, coins: 0, level: 1, levels_defined: true, next_level_xp: 80 });
    const [demo] = ok(await c.from('destinations').select('id').eq('slug', 'demo-locale-fictive'));
    const start = ok(await c.rpc('quiz_start_adventure', { p_destination_id: demo!.id, p_request_id: crypto.randomUUID() }));
    let attempt = start.attempt;
    for (let i = 0; i < 5; i++) {
      const nx = ok(await c.rpc('quiz_next_question', { p_attempt_id: attempt.id }));
      const res = ok(await c.rpc('quiz_submit_answer', { p_attempt_id: attempt.id, p_position: nx.question.position, p_option_id: await correct(attempt.id, nx.question.position) }));
      attempt = res.attempt;
    }
    expect(attempt.status).toBe('passed');
    const after = ok(await c.rpc('get_my_progress'));
    expect(after).toMatchObject({ xp: 100, coins: 50, level: 2, level_xp_start: 80, next_level_xp: 180, completed_destinations: 1 });
    // Rejouer ne redonne pas la récompense de première réussite (idempotence serveur).
    const again = ok(await c.rpc('quiz_start_adventure', { p_destination_id: demo!.id, p_request_id: crypto.randomUUID() }));
    await c.rpc('quiz_abandon_attempt', { p_attempt_id: again.attempt.id });
    expect(ok(await c.rpc('get_my_progress'))).toMatchObject({ xp: 100, coins: 50 });
    // Le joueur ne peut ni écrire dans le journal des récompenses, ni lire celui des autres.
    const forged = await c.from('reward_ledger').insert({ kind: 'coins', amount: 1000, reason: 'triche', source_type: 'x', source_id: 'x', idempotency_key: 'x' });
    expect(forged.error).not.toBeNull();
    const other = await newPlayer();
    expect(ok(await other.from('reward_ledger').select('amount'))).toEqual([]);
  });
});

describe('backend local : back-office et jeu sur la MÊME base', () => {
  it('l’administrateur crée et publie une destination ; le joueur la voit aussitôt', async () => {
    const admin = await signIn(...accounts.admin);
    const player = await newPlayer();
    const src = ok(await admin.from('content_sources').insert({ kind: 'website', title: 'Source de test', url: 'https://example.org/test' }).select('id').single());
    const d = ok(
      await admin
        .from('destinations')
        .insert({
          slug: 'test-partagee', region_code: 'CE', categories: ['city'], name_fr: 'Destination de test', name_en: 'Test destination',
          summary_fr: 'Résumé de test.', summary_en: 'Test summary.', overview_fr: 'Présentation de test.', overview_en: 'Test overview.',
          latitude: 4.8, longitude: 11, coordinates_source_id: src.id, on_map: true,
        })
        .select('id, status, coordinates_verified')
        .single(),
    );
    expect(d).toMatchObject({ status: 'draft', coordinates_verified: false });
    ok(await admin.from('destination_sources').insert({ destination_id: d.id, source_id: src.id, topic: 'general' }));
    ok(await admin.from('destination_sources').insert({ destination_id: d.id, source_id: src.id, topic: 'coordinates' }));
    // Publication refusée tant que les coordonnées ne sont pas vérifiées (règle serveur).
    const early = await admin.from('destinations').update({ status: 'published' }).eq('id', d.id).select('id').single();
    expect(early.error?.message).toContain('destination_coordinates_unverified');
    expect(ok(await player.from('destinations').select('slug').eq('slug', 'test-partagee'))).toEqual([]);

    ok(await admin.from('destinations').update({ coordinates_verified: true }).eq('id', d.id).select('id').single());
    ok(await admin.from('destinations').update({ status: 'published' }).eq('id', d.id).select('id').single());
    expect(ok(await player.from('destinations').select('slug, overview_fr').eq('slug', 'test-partagee'))).toEqual([
      { slug: 'test-partagee', overview_fr: 'Présentation de test.' },
    ]);
  });

  it('modérateur : lecture du back-office, aucune écriture de destination', async () => {
    const mod = await signIn(...accounts.moderator);
    const drafts = ok(await mod.from('destinations').select('slug').eq('status', 'draft'));
    expect(drafts.map((x) => x.slug)).toContain('yaounde');
    const r = await mod.from('destinations').insert({ slug: 'interdit', region_code: 'CE', categories: ['city'], name_fr: 'X', name_en: 'X' }).select('id');
    expect(r.error).not.toBeNull();
  });

  it('questions d’origine IA (Yaoundé) : en brouillon ; jamais validées sans avis obligatoires (migration 0032)', async () => {
    const admin = await signIn(...accounts.admin);
    // 5 questions de la fiche Yaoundé (hors lot) + les lots de content/questions/batches, tous d'origine IA.
    const ai = ok(await admin.from('questions').select('id, status, origin, batch_id').eq('origin', 'ai_generated'));
    expect(ai.filter((q: { batch_id: string | null }) => q.batch_id === null)).toHaveLength(5);
    expect(ai.length).toBeGreaterThan(5);
    expect(ai.every((q: { status: string }) => q.status === 'draft')).toBe(true);
    const r = await admin.from('questions').update({ status: 'in_review' }).eq('id', ai[0]!.id).select('id').single();
    const v = r.error ? r : await admin.from('questions').update({ status: 'validated' }).eq('id', ai[0]!.id).select('id').single();
    expect(v.error?.message).toContain('question_factual_review_missing');
  });

  it('stockage : envoi réservé aux administrateurs, chemin contrôlé, brouillon privé (migration 0027)', async () => {
    const admin = await signIn(...accounts.admin);
    const mod = await signIn(...accounts.moderator);
    const file = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    expect((await mod.storage.from('destinations').upload('destinations/test-partagee/a.png', file)).error).not.toBeNull();
    expect((await admin.storage.from('destinations').upload('ailleurs/a.png', file)).error).not.toBeNull();
    ok(await admin.storage.from('destinations').upload('destinations/test-partagee/a.png', file, { contentType: 'image/png' }));
    expect((await admin.storage.from('destinations').upload('destinations/test-partagee/a.png', file)).error).not.toBeNull(); // pas d'écrasement
    const path = 'destinations/test-partagee/a.png';
    // Compartiment privé : l'adresse publique ne sert plus rien.
    expect((await fetch(admin.storage.from('destinations').getPublicUrl(path).data.publicUrl)).ok).toBe(false);
    // Brouillon : aucun lien pour un visiteur, lien temporaire pour l'équipe éditoriale.
    expect((await client().storage.from('destinations').createSignedUrl(path, 60)).error).not.toBeNull();
    const [denied] = ok(await client().storage.from('destinations').createSignedUrls([path], 60));
    expect(denied!.signedUrl).toBeNull();
    const signed = ok(await mod.storage.from('destinations').createSignedUrl(path, 60)).signedUrl;
    const res = await fetch(signed);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([137, 80, 78, 71]);
    // Lien altéré : refusé.
    expect((await fetch(signed.replace(/token=(\d+)\./, (_m, e: string) => `token=${Number(e) + 1}.`))).ok).toBe(false);
  });

  it('origine non locale refusée (CORS)', async () => {
    const res = await fetch(`${b.url}/rest/v1/regions`, { headers: { Origin: 'https://exemple.com' } });
    expect(res.status).toBe(403);
    const okRes = await fetch(`${b.url}/rest/v1/regions?select=code`, { headers: { Origin: 'http://localhost:5173', apikey: LOCAL_PUBLISHABLE_KEY } });
    expect(okRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
  });
});

describe('backend local : persistance sur disque', () => {
  it('compte, profil et session survivent à un redémarrage du serveur', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'jcc-localdb-'));
    try {
      const first = await startLocalBackend({ dataDir: dir, port: 0, log: () => {} });
      expect(first.boot.created).toBe(true);
      const c1 = createClient(first.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false } });
      ok(await c1.auth.signUp({ email: 'persiste@test.invalid', password: 'motdepasse-test' }));
      ok(await c1.rpc('create_my_profile', { p_pseudonym: 'Persiste_1', p_region_code: 'LT', p_locale: 'en' }));
      await first.close();

      const second = await startLocalBackend({ dataDir: dir, port: 0, log: () => {} });
      expect(second.boot).toEqual({ created: false, applied: [] });
      const c2 = createClient(second.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false } });
      ok(await c2.auth.signInWithPassword({ email: 'persiste@test.invalid', password: 'motdepasse-test' }));
      expect(ok(await c2.from('profiles').select('pseudonym'))).toEqual([{ pseudonym: 'Persiste_1' }]);
      // Une seule destination de démo, même après plusieurs démarrages.
      expect(ok(await c2.from('destinations').select('slug').like('slug', 'demo-locale-*'))).toHaveLength(1);
      // Missions de démonstration : créées une seule fois, actives, visibles du joueur (calendrier proposé).
      expect((await second.db.query("select count(*)::int as n from public.missions where title_fr like '[DÉMO]%' and is_active")).rows[0]).toEqual({ n: 2 });
      const missions = ok(await c2.rpc('missions_status'));
      expect(missions.enabled).toBe(true);
      expect(missions.missions).toHaveLength(2);
      await second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 90_000); // deux démarrages complets sur disque (toutes les migrations)
});
