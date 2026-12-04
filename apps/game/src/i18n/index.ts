import { DEFAULT_LOCALE, type Locale } from '@jcc/shared';
import { en } from './en';
import { fr, type MessageKey, type Messages } from './fr';

export const catalogs: Record<Locale, Messages> = { fr, en };

/**
 * Traduit une clé ; remplace les paramètres `{nom}`.
 * Une clé manquante dans la langue choisie retombe sur le français (ne devrait pas arriver :
 * le typage et les tests vérifient la parité FR/EN).
 */
export function translate(locale: Locale, key: MessageKey, params: Record<string, string | number> = {}): string {
  const template = catalogs[locale][key] ?? catalogs[DEFAULT_LOCALE][key];
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

type Listener = (locale: Locale) => void;

/** Petit état de langue observable, changeable à tout moment (§3.3). */
export function createI18n(initial: Locale) {
  let current = initial;
  const listeners = new Set<Listener>();
  return {
    get locale() {
      return current;
    },
    t: (key: MessageKey, params?: Record<string, string | number>) => translate(current, key, params),
    setLocale(next: Locale) {
      if (next === current) return;
      current = next;
      listeners.forEach((l) => l(next));
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type I18n = ReturnType<typeof createI18n>;
export type { MessageKey };
