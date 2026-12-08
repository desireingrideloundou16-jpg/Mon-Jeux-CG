import { describe, expect, it } from 'vitest';
import { MediaLinks, MEDIA_LINK_SECONDS } from './media';

function fakeClient(refused: string[] = []) {
  const calls: { bucket: string; paths: string[] }[] = [];
  const client = {
    storage: {
      from: (bucket: string) => ({
        createSignedUrls: async (paths: string[], seconds: number) => {
          expect(seconds).toBe(MEDIA_LINK_SECONDS);
          calls.push({ bucket, paths });
          return {
            data: paths.map((p) => (refused.includes(p) ? { path: p, signedUrl: null, error: 'denied' } : { path: p, signedUrl: `https://x/${p}?token=t`, error: null })),
            error: null,
          };
        },
      }),
    },
  };
  return { client: client as never, calls };
}

describe('liens temporaires des médias (compartiments privés)', () => {
  it('une requête par compartiment, puis cache jusqu’à l’expiration', async () => {
    let now = 0;
    const { client, calls } = fakeClient();
    const m = new MediaLinks(client, () => now);
    const urls = await m.urls(['destinations/a/1.webp', 'questions/b/2.webp', 'destinations/a/3.webp']);
    expect(urls).toEqual(['https://x/destinations/a/1.webp?token=t', 'https://x/questions/b/2.webp?token=t', 'https://x/destinations/a/3.webp?token=t']);
    expect(calls.map((c) => c.bucket).sort()).toEqual(['destinations', 'questions']);
    await m.prepare(['destinations/a/1.webp']);
    expect(calls).toHaveLength(2);
    now = MEDIA_LINK_SECONDS * 1000; // lien bientôt expiré : renouvelé avant de devenir invalide
    expect(m.url('destinations/a/1.webp')).toBeNull();
    await m.prepare(['destinations/a/1.webp']);
    expect(calls).toHaveLength(3);
  });

  it('média refusé par le serveur (brouillon, droits non vérifiés) : aucune URL, aucune relance immédiate', async () => {
    const { client, calls } = fakeClient(['destinations/a/brouillon.webp']);
    const m = new MediaLinks(client, () => 0);
    expect(await m.urls(['destinations/a/brouillon.webp'])).toEqual([null]);
    await m.prepare(['destinations/a/brouillon.webp']);
    expect(calls).toHaveLength(1);
  });
});
