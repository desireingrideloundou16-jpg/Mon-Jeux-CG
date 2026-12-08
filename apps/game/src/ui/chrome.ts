import { LOCALES, type BackendMode, type Locale, type RegionCode } from '@jcc/shared';
import type { I18n, MessageKey } from '../i18n';

export const regionKey = (code: RegionCode): MessageKey => `region.${code}` as const;

/** Ãchappe un texte avant insertion dans du HTML (pseudonymes, e-mails saisis par les joueurs). */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Bandeau du haut commun Ã  tous les Ã©crans : mention prototype, mode simulÃ© ou backend local, langue. */
export function headerHtml(i18n: I18n, mode: BackendMode | null): string {
  return `
    ${mode === 'mock' ? `<p class="mock-banner" role="alert">${i18n.t('mock.banner')}</p>` : ''}
    ${mode === 'local' ? `<p class="mock-banner local-banner" role="note">${i18n.t('local.banner')}</p>` : ''}
    <header class="top">
      <p class="badge">${i18n.t('app.prototype')}</p>
      <button type="button" class="secondary icon-btn" id="open-settings" aria-haspopup="dialog" aria-label="${i18n.t('header.settings')}"><span aria-hidden="true">⚙️</span><span class="btn-label"> ${i18n.t('header.settings')}</span></button>
      <label class="lang">
        <span>${i18n.t('settings.language')}</span>
        <select id="lang">
          ${LOCALES.map((l) => `<option value="${l}" ${l === i18n.locale ? 'selected' : ''}>${l.toUpperCase()}</option>`).join('')}
        </select>
      </label>
    </header>`;
}

export function bindHeader(root: HTMLElement, onLocaleChange: (l: Locale) => void) {
  root.querySelector('#open-settings')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('jcc:settings')));
  root.querySelector<HTMLSelectElement>('#lang')?.addEventListener('change', (e) => {
    onLocaleChange((e.target as HTMLSelectElement).value as Locale);
  });
}
