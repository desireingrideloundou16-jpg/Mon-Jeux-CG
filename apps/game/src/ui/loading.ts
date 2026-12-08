import type { FeaturedPhoto } from '../game/content';
import type { I18n, MessageKey } from '../i18n';
import { featuredPhotoHtml, pickPhoto } from './photo';

/**
 * Écran de chargement : n'allonge jamais l'attente (affiché seulement pendant un vrai chargement).
 * Astuce de jeu vérifiable (fonctionnalités réelles), et photo réelle de l'emplacement « loading »
 * quand le back-office en a affecté une aux droits vérifiés. Aucun fait non sourcé n'est inventé.
 */
export const LOADING_TIPS = [1, 2, 3, 4, 5, 6].map((n) => `loading.tip.${n}` as MessageKey);

let loadingPhotos: readonly FeaturedPhoto[] = [];
export function setLoadingPhotos(list: readonly FeaturedPhoto[]) {
  loadingPhotos = list;
}

export function loadingHtml(i18n: I18n, status: string, seed = Math.floor(Date.now() / 15_000)): string {
  const tip = LOADING_TIPS[seed % LOADING_TIPS.length]!;
  const photo = pickPhoto(loadingPhotos, seed);
  return `<div class="loading-screen">
    ${photo ? featuredPhotoHtml(i18n, photo, 'featured-photo loading-photo') : ''}
    <p role="status" class="loading-status"><span class="spinner" aria-hidden="true"></span>${status}</p>
    <p class="hint tip"><strong>${i18n.t('loading.tip.label')}</strong> ${i18n.t(tip)}</p>
  </div>`;
}
