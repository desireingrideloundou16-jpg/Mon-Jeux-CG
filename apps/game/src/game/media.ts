import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Liens temporaires vers les médias éditoriaux (migration 0027 : compartiments privés).
 * Le serveur ne signe un lien que pour un média publié dont les droits sont vérifiés ;
 * un chemin refusé n'a simplement pas d'URL (l'image n'est pas affichée).
 * Le compartiment est le premier segment du chemin (« destinations/… », « questions/… », « collections/… »).
 */
export const MEDIA_LINK_SECONDS = 3600;
/** Marge avant expiration : un lien est renouvelé avant de devenir invalide à l'écran. */
const RENEW_MARGIN_MS = 5 * 60 * 1000;

interface Entry {
  url: string | null;
  until: number;
}

export class MediaLinks {
  private readonly cache = new Map<string, Entry>();

  constructor(
    private readonly client: Pick<SupabaseClient, 'storage'>,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** URL déjà signée et encore valide (null si absente, refusée ou expirée). */
  url(path: string): string | null {
    const e = this.cache.get(path);
    return e && e.until > this.now() ? e.url : null;
  }

  /** Signe en une requête par compartiment les chemins qui n'ont pas de lien valide. */
  async prepare(paths: readonly string[]): Promise<void> {
    const t = this.now();
    const todo = [...new Set(paths)].filter((p) => p && !((this.cache.get(p)?.until ?? 0) > t));
    const byBucket = new Map<string, string[]>();
    for (const p of todo) {
      const bucket = p.split('/')[0]!;
      byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), p]);
    }
    await Promise.all(
      [...byBucket].map(async ([bucket, list]) => {
        const { data, error } = await this.client.storage.from(bucket).createSignedUrls(list, MEDIA_LINK_SECONDS);
        if (error) throw error;
        const until = t + MEDIA_LINK_SECONDS * 1000 - RENEW_MARGIN_MS;
        const signed = new Map((data ?? []).map((d) => [d.path, d.error ? null : d.signedUrl]));
        // Chemin refusé : mémorisé sans URL pour ne pas redemander à chaque affichage.
        for (const p of list) this.cache.set(p, { url: signed.get(p) ?? null, until });
      }),
    );
  }

  /** Signe puis renvoie les URL dans l'ordre des chemins. */
  async urls(paths: readonly string[]): Promise<(string | null)[]> {
    await this.prepare(paths);
    return paths.map((p) => this.url(p));
  }
}

const shared = new WeakMap<object, MediaLinks>();
/** Instance partagée par client Supabase (un seul cache pour tout le jeu). */
export function mediaLinks(client: Pick<SupabaseClient, 'storage'>): MediaLinks {
  let m = shared.get(client);
  if (!m) shared.set(client, (m = new MediaLinks(client)));
  return m;
}
