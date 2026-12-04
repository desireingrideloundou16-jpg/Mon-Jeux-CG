import type { ContentStatus } from '@jcc/shared';
import { useT, type AdminMessageKey } from '../i18n';
import type { SourceRecord } from '../geography/repository';
import type { AdminUnits } from './admin';

/** Éléments communs aux écrans des destinations. */
export const errorKey = (code: string) => `destinations.error.${code}` as AdminMessageKey;

export const formatDate = (iso: string | null, locale: string) => (iso ? new Date(iso).toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-GB') : '—');

export function StatusBadge({ status }: { status: ContentStatus }) {
  const t = useT();
  return <span className={`badge badge-d-${status}`}>{t(`destinations.status.${status}`)}</span>;
}

export interface DestinationRefs {
  units: AdminUnits;
  sources: SourceRecord[];
  /** Régions dont le contour est chargé (condition pour cartographier). */
  regionsWithBoundary: string[];
}

export const pick = (locale: string, fr: string | null, en: string | null) => (locale === 'fr' ? fr || en : en || fr) ?? '';
