import { useEffect, useState } from 'react';

/** Durée des liens d'aperçu du back-office (compartiments privés, migration 0027). */
export const PREVIEW_LINK_SECONDS = 600;

/**
 * URL d'aperçu d'un média éditorial : lien temporaire demandé au serveur (lecture réservée à
 * l'équipe éditoriale pour les brouillons). null tant que le lien n'est pas obtenu ou s'il est refusé.
 */
export function useMediaUrl(load: (path: string) => Promise<string | null>, path: string | null): string | null {
  const [url, setUrl] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    load(path)
      .then((u) => live && setUrl({ path, url: u }))
      .catch(() => live && setUrl({ path, url: null }));
    return () => {
      live = false;
    };
  }, [load, path]);
  return path && url?.path === path ? url.url : null;
}
