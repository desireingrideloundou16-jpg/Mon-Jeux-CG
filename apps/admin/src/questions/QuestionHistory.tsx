import { useContext, useEffect, useState } from 'react';
import { compareSnapshots, questionBankErrorCode, type FieldChange, type QuestionRevision } from '@jcc/shared';
import { LocaleContext, adminCatalogs, useT, type AdminMessageKey } from '../i18n';
import type { QuestionBank } from './bank';
import { StatusBadge, errorKey, formatDate, type ReferenceData } from './ui';

/** Libellé lisible d'un champ comparé. */
function useFieldLabel() {
  const t = useT();
  return (field: string) => {
    const m = /^option_(\d+)$/.exec(field);
    if (m) return `${t('questions.field.option')} ${m[1]}`;
    const key = `questions.field.${field}` as AdminMessageKey;
    return key in adminCatalogs.fr ? t(key) : field;
  };
}

/**
 * Historique des versions d'une question (chaque version et chaque changement de statut, avec
 * auteur et date) et comparaison de chaque entrée avec la précédente. Rien n'est jamais effacé.
 */
export function QuestionHistory({ bank, id, refs }: { bank: QuestionBank; id: string; refs: ReferenceData }) {
  const t = useT();
  const { locale } = useContext(LocaleContext);
  const label = useFieldLabel();
  const [items, setItems] = useState<QuestionRevision[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    bank.history(id).then(
      (h) => live && setItems(h),
      (e) => live && setError(questionBankErrorCode(e)),
    );
    return () => {
      live = false;
    };
  }, [bank, id]);

  // Les identifiants de sources sont affichés par leur titre.
  const readable = (c: FieldChange): FieldChange => {
    if (c.field !== 'sources' && c.field !== 'media_source_id') return c;
    const title = (v: string) => v.split('\n').map((line) => {
      const [sid, ...rest] = line.split(' ');
      const s = refs.sources.find((x) => x.id === sid);
      return s ? [s.title, ...rest].join(' ') : line;
    }).join('\n');
    return { ...c, before: title(c.before), after: title(c.after) };
  };

  if (error) return <p role="alert" className="error">{t(errorKey(error))}</p>;
  if (!items) return <p>{t('common.loading')}</p>;
  if (items.length === 0) return <p className="muted">{t('questions.history.empty')}</p>;

  return (
    <div className="history">
      <h3>{t('questions.history.title')}</h3>
      <ol>
        {items.map((r, i) => {
          const previous = items[i + 1];
          const changes = previous ? compareSnapshots(previous.snapshot, r.snapshot).filter((c) => c.field !== 'status').map(readable) : [];
          return (
            <li key={r.id}>
              <strong>{t('questions.history.version')} {r.version}</strong> <StatusBadge status={r.status} />{' '}
              <span className="muted">
                {formatDate(r.changed_at, locale)} — {t('questions.history.changedBy')} {r.changed_by_email ?? '—'}
                {r.snapshot.origin === 'human' && <> · {t('questions.history.author')} {r.author_email ?? '—'}</>}
                {' '}· {t('questions.history.createdBy')} {r.created_by_email ?? '—'}
              </span>{' '}
              {previous && (
                <button type="button" className="secondary small" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
                  {t('questions.history.compare')}
                </button>
              )}
              {open === r.id && (
                changes.length === 0 ? (
                  <p className="muted">{t('questions.history.noChanges')}</p>
                ) : (
                  <table className="list diff">
                    <thead>
                      <tr>
                        <th>{t('questions.history.field')}</th>
                        <th>{t('questions.history.before')}</th>
                        <th>{t('questions.history.after')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {changes.map((c) => (
                        <tr key={c.field}>
                          <td>{label(c.field)}</td>
                          <td><del>{c.before || '—'}</del></td>
                          <td><ins>{c.after || '—'}</ins></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
