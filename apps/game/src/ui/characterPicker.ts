import { localized } from '@jcc/shared';
import type { StarterCharacter } from '../account/types';
import type { I18n } from '../i18n';
import { escapeHtml } from './chrome';

/** Nom affiché d'un personnage dans la langue courante (repli : « Personnage n »). */
export function characterName(i18n: I18n, c: StarterCharacter, index: number): string {
  return localized(c.name.fr, c.name.en, i18n.locale) ?? i18n.t('character.unnamed', { n: index + 1 });
}

/**
 * Grille de choix d'un personnage (création de profil et changement de personnage).
 * Boutons radio natifs : utilisable au clavier et au lecteur d'écran.
 * Sans visuel, une silhouette neutre est affichée (aucun visuel n'est inventé).
 */
export function characterPickerHtml(i18n: I18n, characters: readonly StarterCharacter[], selectedKey: string): string {
  return `<div class="avatar-grid" role="radiogroup">
    ${characters
      .map((c, i) => {
        const name = escapeHtml(characterName(i18n, c, i));
        const description = localized(c.description.fr, c.description.en, i18n.locale);
        const visual = c.imageUrl
          ? `<img class="avatar-face" src="${escapeHtml(c.imageUrl)}" alt="" width="72" height="72" loading="lazy" decoding="async" />`
          : `<span class="avatar-face placeholder" aria-hidden="true" title="${i18n.t('character.noImage')}">${i + 1}</span>`;
        return `
        <label class="avatar-option">
          <input type="radio" name="avatar" value="${escapeHtml(c.key)}" ${selectedKey === c.key ? 'checked' : ''} />
          ${visual}
          <span class="avatar-name">${name}</span>
          ${description ? `<small class="avatar-desc">${escapeHtml(description)}</small>` : ''}
        </label>`;
      })
      .join('')}
  </div>`;
}

export function bindCharacterPicker(root: ParentNode, onSelect: (key: string) => void) {
  root.querySelectorAll<HTMLInputElement>('input[name="avatar"]').forEach((input) =>
    input.addEventListener('change', () => onSelect(input.value)),
  );
}
