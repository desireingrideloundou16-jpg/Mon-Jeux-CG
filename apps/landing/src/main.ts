import './styles.css';

/**
 * Le bouton « Jouer » n'apparaît que si l'adresse du jeu est configurée (VITE_GAME_URL, https),
 * c'est-à-dire quand le jeu est réellement ouvert : jamais de lien vers un jeu indisponible.
 */
export function gameUrl(raw: string | undefined): string | null {
  const url = raw?.trim() ?? '';
  return /^https:\/\/[^\s/]+(\/.*)?$/.test(url) ? url : null;
}

if (typeof document !== 'undefined') {
  const url = gameUrl(import.meta.env.VITE_GAME_URL as string | undefined);
  const block = document.querySelector<HTMLElement>('[data-game-link]');
  if (url && block) {
    block.querySelector('a')!.href = url;
    block.hidden = false;
  }
}
