import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SupabaseDestinationAdmin } from '../../apps/admin/src/destinations/supabaseAdmin';
import { SupabaseGeographyAdmin, geoAdminErrorCode } from '../../apps/admin/src/geography/admin';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../scripts/local-backend/server.mjs';

/**
 * Géographie administrative et photos de destination par les adaptateurs RÉELS du back-office,
 * sur le backend local (RLS, déclencheurs, stockage). Noms de TEST, base en mémoire.
 */
let b: LocalBackend;
const { accounts } = JSON.parse(readFileSync(join(process.cwd(), 'scripts/local-backend/dev-accounts.json'), 'utf8')) as {
  accounts: { email: string; password: string }[];
};
async function clientAs(email: string) {
  const c = createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: accounts.find((a) => a.email === email)!.password });
  if (error) throw error;
  return c;
}
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => geoAdminErrorCode(e));

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());

describe('géographie administrative (back-office réel)', () => {
  it('administrateur : département → arrondissement → localité sourcés ; hiérarchie contrôlée par la base', async () => {
    const geo = new SupabaseGeographyAdmin(await clientAs('admin@local.test'));
    const [source] = await geo.sources();
    await geo.saveDepartment({ regionCode: 'LT', nameFr: 'Département test', nameEn: 'Test department', sourceId: source!.id, sortOrder: 0 }, null);
    let tree = await geo.tree('LT');
    const dep = tree.departments.find((d) => d.nameFr === 'Département test')!;
    await geo.saveArrondissement({ departmentId: dep.id, nameFr: 'Arrondissement test', nameEn: 'Test arrondissement', sourceId: source!.id, sortOrder: 0 }, null);
    tree = await geo.tree('LT');
    const arr = tree.arrondissements.find((a) => a.departmentId === dep.id)!;
    await geo.saveLocality(
      { kind: 'town', regionCode: 'LT', departmentId: null, arrondissementId: arr.id, nameFr: 'Localité test', nameEn: 'Test locality', latitude: 4.05, longitude: 9.7, coordinatesSourceId: source!.id, sourceId: source!.id },
      null,
    );
    tree = await geo.tree('LT');
    // Le département est déduit de l'arrondissement par la base.
    expect(tree.localities.find((l) => l.nameFr === 'Localité test')).toMatchObject({ departmentId: dep.id, arrondissementId: arr.id, latitude: 4.05 });

    expect(await code(geo.saveDepartment({ regionCode: 'LT', nameFr: 'département TEST', nameEn: 'x', sourceId: source!.id, sortOrder: 0 }, null))).toBe('geo_duplicate');
    expect(await code(geo.saveLocality({ kind: 'village', regionCode: 'CE', departmentId: dep.id, arrondissementId: null, nameFr: 'Incohérente', nameEn: 'x', latitude: null, longitude: null, coordinatesSourceId: null, sourceId: source!.id }, null))).toBe('geo_hierarchy_mismatch');
    expect(await code(geo.saveLocality({ kind: 'village', regionCode: 'LT', departmentId: null, arrondissementId: null, nameFr: 'Hors pays', nameEn: 'x', latitude: 20, longitude: 9.7, coordinatesSourceId: source!.id, sourceId: source!.id }, null))).toBe('localities_coordinates_bbox');
    expect(await code(geo.saveDepartment({ regionCode: 'CE', nameFr: 'Département test', nameEn: 'Test department', sourceId: source!.id, sortOrder: 0 }, dep.id))).toBe('geo_hierarchy_locked');
    const logs = await b.db.query<{ n: number }>(`select count(*)::int as n from public.audit_logs where target_type in ('departments', 'arrondissements', 'localities')`);
    expect(logs.rows[0]!.n).toBeGreaterThanOrEqual(3);
  });

  it('modérateur : lecture seule', async () => {
    const geo = new SupabaseGeographyAdmin(await clientAs('moderateur@local.test'));
    expect((await geo.tree('CE')).departments.length).toBeGreaterThan(0); // Mfoundi (fiche Yaoundé)
    expect(await code(geo.saveDepartment({ regionCode: 'CE', nameFr: 'Tentative', nameEn: 'x', sourceId: null, sortOrder: 0 }, null))).toBe('forbidden');
  });
});

describe('photos de destination dans le stockage local', () => {
  it('téléversement (admin), publication seulement avec droits vérifiés, lecture par lien signé (brouillon : équipe seulement), suppression d’une photo publiée refusée', async () => {
    const admin = new SupabaseDestinationAdmin(await clientAs('admin@local.test'));
    const page = await admin.search({ query: 'demo-locale-fictive', limit: 25, offset: 0 });
    const dest = page.items[0]!;
    const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])], 'test.png', { type: 'image/png' });
    const photo = await admin.addPhoto(dest.id, 'demo-locale-fictive', png);
    expect(photo).toMatchObject({ status: 'draft', rightsVerified: false });
    // Compartiment privé (0027) : brouillon visible par l'équipe, jamais par un visiteur.
    const visitor = createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false } });
    expect(await admin.visualUrl(photo.storagePath)).toBeTruthy();
    expect((await visitor.storage.from('destinations').createSignedUrl(photo.storagePath, 60)).error).not.toBeNull();
    await expect(admin.setPhotoStatus(photo.id, 'published')).rejects.toBeTruthy();
    const [source] = await admin.sources();
    await admin.updatePhoto(photo.id, {
      altFr: 'Image de test', altEn: 'Test image', captionFr: null, captionEn: null, credit: 'Test', license: 'CC0 (test)', sourceId: source!.id, rightsVerified: true, isCover: true, sortOrder: 0,
    });
    expect((await admin.setPhotoStatus(photo.id, 'published')).status).toBe('published');
    expect((await visitor.storage.from('destinations').createSignedUrl(photo.storagePath, 60)).error).toBeNull();
    const res = await fetch((await admin.visualUrl(photo.storagePath))!);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer()).slice(0, 4)).toEqual(new Uint8Array([137, 80, 78, 71]));
    await expect(admin.deletePhoto(photo.id)).rejects.toThrow(/photo_published/);

    const mod = new SupabaseDestinationAdmin(await clientAs('moderateur@local.test'));
    await expect(mod.addPhoto(dest.id, 'demo-locale-fictive', png)).rejects.toThrow(/forbidden/);
  });
});
