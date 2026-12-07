import { useCallback, useContext, useEffect, useState, type FormEvent } from 'react';
import {
  LANGUAGE_FILTERS,
  QUESTION_DIFFICULTIES,
  QUESTION_FORMATS,
  QUESTION_ORIGINS,
  QUESTION_STATUSES,
  REGION_CODES,
  canEditQuestions,
  questionBankErrorCode,
  type AdminQuestionDetail,
  type QuestionPage,
  type QuestionSearch,
} from '@jcc/shared';
import { useAuth } from '../auth/AuthContext';
import { LocaleContext, useT } from '../i18n';
import { CategoriesPanel } from './CategoriesPanel';
import { QuestionEditor } from './QuestionEditor';
import { StatusBadge, errorKey, formatDate, type ReferenceData } from './ui';

const PAGE_SIZES = [25, 50, 100] as const;
type Filters = Omit<QuestionSearch, 'limit' | 'offset'>;
type Open = { mode: 'new' } | { mode: 'edit'; detail: AdminQuestionDetail };

/**
 * Section « Banque de questions » du back-office.
 * Lecture, recherche, historique et avis : modérateur et plus. Création, modification,
 * circuit de validation : administrateur et plus. La recherche, la pagination et tous les
 * contrôles d'accès sont faits par le serveur (fonctions admin_*).
 */
export function QuestionsPage() {
  const t = useT();
  const { locale } = useContext(LocaleContext);
  const { adapter, session } = useAuth();
  const bank = adapter.questions;
  const canEdit = canEditQuestions(session?.role ?? null);

  const [filters, setFilters] = useState<Filters>({});
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState<number>(25);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<QuestionPage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refs, setRefs] = useState<ReferenceData>({ categories: [], destinations: [], sources: [] });
  const [open, setOpen] = useState<Open | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [tab, setTab] = useState<'questions' | 'categories'>('questions');
  const [refsVersion, setRefsVersion] = useState(0);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setPage(await bank.search({ ...filters, limit, offset }));
    } catch (e) {
      setLoadError(questionBankErrorCode(e));
    }
  }, [bank, filters, limit, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let live = true;
    Promise.all([bank.categories(), bank.destinations(), bank.sources()]).then(
      ([categories, destinations, sources]) => live && setRefs({ categories, destinations, sources }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [bank, refsVersion]);

  const setFilter = (p: Partial<Filters>) => {
    setFilters((f) => {
      const next = { ...f, ...p } as Record<string, unknown>;
      for (const k of Object.keys(next)) if (!next[k]) delete next[k];
      return next as Filters;
    });
    setOffset(0);
  };

  function submitQuery(e: FormEvent) {
    e.preventDefault();
    setFilter({ query: query.trim() || undefined });
  }

  async function openQuestion(id: string) {
    setOpenError(null);
    try {
      setOpen({ mode: 'edit', detail: await bank.get(id) });
    } catch (e) {
      setOpenError(questionBankErrorCode(e));
    }
  }

  const name = (c: { nameFr: string | null; nameEn: string | null }) => (locale === 'fr' ? c.nameFr || c.nameEn : c.nameEn || c.nameFr) ?? '';
  const categoryName = (key: string) => {
    const c = refs.categories.find((x) => x.key === key);
    return c ? name(c) : key;
  };
  const pages = page ? Math.max(1, Math.ceil(page.total / page.limit)) : 1;
  const current = page ? Math.floor(page.offset / page.limit) + 1 : 1;
  const select = (label: string, value: string | undefined, onChange: (v: string) => void, options: [string, string][]) => (
    <label>
      {label}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('questions.filter.all')}</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );

  return (
    <main className="card wide">
      <div className="title-row">
        <h1>{t('questions.title')}</h1>
        {canEdit && (
          <button type="button" onClick={() => setOpen({ mode: 'new' })}>{t('questions.add')}</button>
        )}
      </div>
      <p className="muted">{t('questions.intro')}</p>
      {!canEdit && <p className="notice">{t('questions.readOnly')}</p>}

      <div role="tablist" className="tabs">
        <button type="button" role="tab" aria-selected={tab === 'questions'} className={tab === 'questions' ? undefined : 'secondary'} onClick={() => setTab('questions')}>{t('questions.tab.questions')}</button>
        <button type="button" role="tab" aria-selected={tab === 'categories'} className={tab === 'categories' ? undefined : 'secondary'} onClick={() => setTab('categories')}>{t('questions.tab.categories')}</button>
      </div>
      {tab === 'categories' ? (
        <CategoriesPanel bank={bank} categories={refs.categories} canEdit={canEdit} onChanged={() => setRefsVersion((v) => v + 1)} />
      ) : (
      <>

      <section aria-label={t('questions.filters')} className="filters">
        <form className="search-row" onSubmit={submitQuery} role="search">
          <label>
            {t('questions.filter.query')}
            <input type="search" value={query} maxLength={200} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <button type="submit">{t('questions.filter.search')}</button>
          <button type="button" className="secondary" onClick={() => { setQuery(''); setFilters({}); setOffset(0); }}>
            {t('questions.filter.reset')}
          </button>
        </form>
        <div className="filter-grid">
          {select(t('questions.filter.category'), filters.category, (v) => setFilter({ category: v }),
            refs.categories.map((c) => [c.key, (c.parentKey ? '— ' : '') + name(c)]))}
          {select(t('questions.filter.region'), filters.region, (v) => setFilter({ region: v, destination: undefined }),
            REGION_CODES.map((r) => [r, r]))}
          {select(t('questions.filter.destination'), filters.destination, (v) => setFilter({ destination: v }),
            refs.destinations.filter((d) => !filters.region || d.regionCode === filters.region).map((d) => [d.id, `${d.regionCode} · ${name(d)}`]))}
          {select(t('questions.filter.difficulty'), filters.difficulty, (v) => setFilter({ difficulty: v as Filters['difficulty'] }),
            QUESTION_DIFFICULTIES.map((d) => [d, t(`questions.difficulty.${d}`)]))}
          {select(t('questions.filter.format'), filters.format, (v) => setFilter({ format: v as Filters['format'] }),
            QUESTION_FORMATS.map((f) => [f, t(`questions.format.${f}`)]))}
          {select(t('questions.filter.status'), filters.status, (v) => setFilter({ status: v as Filters['status'] }),
            QUESTION_STATUSES.map((s) => [s, t(`questions.status.${s}`)]))}
          {select(t('questions.filter.language'), filters.language, (v) => setFilter({ language: v as Filters['language'] }),
            LANGUAGE_FILTERS.map((l) => [l, t(`questions.language.${l}`)]))}
          {select(t('questions.filter.origin'), filters.origin, (v) => setFilter({ origin: v as Filters['origin'] }),
            QUESTION_ORIGINS.map((o) => [o, t(`questions.origin.${o}`)]))}
        </div>
      </section>

      {loadError && (
        <p role="alert" className="error">
          {t(loadError === 'unknown' ? 'questions.loadError' : errorKey(loadError))}{' '}
          <button type="button" className="secondary" onClick={() => void load()}>{t('questions.retry')}</button>
        </p>
      )}
      {openError && <p role="alert" className="error">{t(errorKey(openError))}</p>}
      {!page && !loadError && <p>{t('common.loading')}</p>}

      {page && (
        <>
          <p className="muted" aria-live="polite">{t('questions.total')} {page.total}</p>
          {page.items.length === 0 ? (
            <p className="muted">{t('questions.empty')}</p>
          ) : (
            <div className="table-scroll">
            <table className="list">
              <thead>
                <tr>
                  <th>{t('questions.col.ref')}</th>
                  <th>{t('questions.col.prompt')}</th>
                  <th>{t('questions.col.category')}</th>
                  <th>{t('questions.col.format')}</th>
                  <th>{t('questions.col.difficulty')}</th>
                  <th>{t('questions.col.status')}</th>
                  <th>{t('questions.col.version')}</th>
                  <th>{t('questions.col.created')}</th>
                  <th>{t('questions.col.updated')}</th>
                  <th>{t('questions.col.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((q) => (
                  <tr key={q.id}>
                    <td><code>{q.ref}</code></td>
                    <td>
                      <span lang="fr">{q.prompt_fr ?? '—'}</span>
                      <br />
                      <span lang="en" className="muted">{q.prompt_en ?? '—'}</span>
                      {q.origin !== 'human' && <> <span className="badge badge-q-archived">{t('questions.origin.ai_generated')}</span></>}
                    </td>
                    <td>{categoryName(q.category_key)}{q.region_code && <><br /><span className="muted">{q.region_code}</span></>}</td>
                    <td>{t(`questions.format.${q.format}`)}</td>
                    <td>{t(`questions.difficulty.${q.difficulty}`)}</td>
                    <td><StatusBadge status={q.status} /></td>
                    <td>{q.version}</td>
                    <td>{formatDate(q.created_at, locale)}</td>
                    <td>{formatDate(q.updated_at, locale)}</td>
                    <td>
                      <button type="button" className="secondary" onClick={() => void openQuestion(q.id)} aria-label={`${t('questions.open')} ${q.ref}`}>
                        {t('questions.open')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
          <nav className="pagination" aria-label={t('questions.page.label')}>
            <button type="button" className="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
              {t('questions.page.prev')}
            </button>
            <span>{t('questions.page.label')} {current} / {pages}</span>
            <button type="button" className="secondary" disabled={offset + limit >= page.total} onClick={() => setOffset(offset + limit)}>
              {t('questions.page.next')}
            </button>
            <label>
              {t('questions.page.size')}{' '}
              <select value={limit} onChange={(e) => { setLimit(Number(e.target.value)); setOffset(0); }}>
                {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </nav>
        </>
      )}

      {open && (
        <QuestionEditor
          key={open.mode === 'edit' ? open.detail.question.id : 'new'}
          bank={bank}
          initial={open.mode === 'edit' ? open.detail : null}
          refs={refs}
          onChanged={() => void load()}
          onClose={() => setOpen(null)}
          onSourceCreated={(s) => setRefs((r) => ({ ...r, sources: [...r.sources, s].sort((a, b) => a.title.localeCompare(b.title)) }))}
        />
      )}
      </>
      )}
    </main>
  );
}
