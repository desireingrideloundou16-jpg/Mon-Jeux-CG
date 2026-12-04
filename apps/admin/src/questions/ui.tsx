import type { QuestionStatus } from '@jcc/shared';
import { useT, type AdminMessageKey } from '../i18n';
import type { SourceRecord } from '../geography/repository';
import type { DestinationChoice, QuestionCategory } from './bank';

/** Éléments communs aux écrans de la banque de questions. */
export const errorKey = (code: string) => `questions.error.${code}` as AdminMessageKey;

export const formatDate = (iso: string | null, locale: string) => (iso ? new Date(iso).toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-GB') : '—');

export function StatusBadge({ status }: { status: QuestionStatus }) {
  const t = useT();
  return <span className={`badge badge-q-${status}`}>{t(`questions.status.${status}`)}</span>;
}

export interface ReferenceData {
  categories: QuestionCategory[];
  destinations: DestinationChoice[];
  sources: SourceRecord[];
}
