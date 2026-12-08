import { bilingual } from '@jcc/shared';
import type { FeaturedPhoto } from '../game/content';
import type { I18n } from '../i18n';
import { escapeHtml, regionKey } from './chrome';

/**
 * Photographie réelle mise en avant : toujours avec texte alternatif dans la langue du joueur,
 * auteur, licence et lieu (destination publiée du Cameroun). Chargement différé, sans bloquer.
 */
export function featuredPhotoHtml(i18n: I18n, photo: FeaturedPhoto, cls = 'featured-photo'): string {
  const l = i18n.locale;
  const caption = bilingual(photo.caption, l);
  const place = i18n.t('photo.place', { place: escapeHtml(bilingual(photo.destination.name, l) ?? ''), region: i18n.t(regionKey(photo.destination.regionCode)) });
  const credit = i18n.t('photo.credit', { credit: escapeHtml(photo.credit), license: escapeHtml(photo.license) });
  const src = photo.source?.url && /^https:\/\//.test(photo.source.url)
    ? `<a href="${escapeHtml(photo.source.url)}" target="_blank" rel="noopener noreferrer">${credit}</a>`
    : credit;
  return `<figure class="${cls}">
    <img src="${escapeHtml(photo.url)}" alt="${escapeHtml(bilingual(photo.alt, l) ?? '')}" loading="lazy" decoding="async" />
    <figcaption>${caption ? `<span>${escapeHtml(caption)}</span> ` : ''}<span class="place">${place}</span> <small>${src}</small></figcaption>
  </figure>`;
}

/** Choisit une photo de façon stable sur une période (évite de changer à chaque rendu). */
export function pickPhoto<T>(list: readonly T[], seed = Math.floor(Date.now() / 60_000)): T | null {
  return list.length ? list[seed % list.length]! : null;
}
