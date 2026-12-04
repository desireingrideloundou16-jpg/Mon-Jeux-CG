import { useCallback, useContext, useEffect, useState, type FormEvent } from 'react';
import {
  CONTENT_STATUSES,
  DESTINATION_CATEGORIES,
  REGION_CODES,
  roleAtLeast,
  type DestinationPage,
  type DestinationSearch,
} from '@jcc/shared';
import { useAuth } from '../auth/AuthContext';
import { LocaleContext, useT } from '../i18n';
import { destinationErrorCode, type DestinationDetail } from './admin';
import { DestinationEditor } from './DestinationEditor';
import { MainPathView } from './MainPathView';
import { StatusBadge, errorKey, formatDate, pick, type DestinationRefs } from './ui';

const PAGE_SIZES = [25, 50, 100] as const;
type Filters = Omit<DestinationSearch, 'limit' | 'offset'>;
type Open = { mode: 'new' } | { mode: 'edit'; detail: DestinationDetail };

/**
 * Section « Destinations » du back-office.
 * Lecture : modérateur et plus. Création, modification, publication, parcours : administrateur
 * et plus. Recherche, pagination et contrôles d'accès sont faits par le serveur.
 */
export function DestinationsPage() {
  const t = useT();
  const { locale } = useContext(LocaleContext);
  const { adapter, session } = useAuth();
  const admin = adapter.destinations;
  const canEdit = roleAtLeast(session?.role ?? null, 'admin');

  const [tab, setTab] = useState<'list' | 'path'>('list');
  const [filters, setFilters] = useState<Filters>({});
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState<number>(25);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<DestinationPage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refs, setRefs] = useState<DestinationRefs>({ units: { departments: [], arrondissements: [], localities: [] }, sources: [], regionsWithBoundary: [] });
  const [open, setOpen] = useState<Open | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [stages, setStages] = useState<number[]>([]);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setPage(await admin.search({ ...filters, limit, offset }));
    } catch (e) {
      setLoadError(destinationErrorCode(e));
    }
  }, [admin, filters, limit, offset]);

  useEffect(() => {
    void load();
    // Étapes existantes, pour le filtre (le parcours complet, pas seulement la page affichée).
    admin.mainPath().then((m) => setStages([...new Set(m.map((e) => e.main_path_stage))].sort((a, b) => a - b)), () => {});
  }, [load, admin]);

  useEffect(() => {
    let live = true;
    Promise.all([admin.units(), admin.sources(), admin.regionsWithBoundary()]).then(
      ([units, sources, regionsWithBoundary]) => live && setRefs({ units, sources, regionsWithBoundary }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [admin]);

  const setFilter = (p: Partial<Filters>) => {
    setFilters((f) => {
      const next = { ...f, ...p } as Record<string, unknown>;
      for (const k of Object.keys(next)) if (!next[k]) delete next[k];
      return next as Filters;
    });
    setOffset(0);
  };

  async function openDestination(id: string) {
    setOpenError(null);
    try {
      setOpen({ mode: 'edit', detail: await admin.get(id) });
    } catch (e) {
      setOpenError(destinationErrorCode(e));
    }
  }

  const name = (u: { nameFr: string; nameEn: string }) => pick(locale, u.nameFr, u.nameEn);
  const departments = refs.units.departments.filter((d) => !filters.region || d.regionCode === filters.region);
  const arrondissements = refs.units.arrondissements.filter((a) => !filters.department || a.departmentId === filters.department);
  const localities = refs.units.localities.filter(
    (l) => (!filters.region || l.regionCode === filters.region) && (!filters.department || l.departmentId === filters.department) && (!filters.arrondissement || l.arrondissementId === filters.arrondissement),
  );
  const pages = page ? Math.max(1, Math.ceil(page.total / page.limit)) : 1;
  const current = page ? Math.floor(page.offset / page.limit) + 1 : 1;
  const select = (label: string, value: string | undefined, onChange: (v: string) => void, options: [string, string][]) => (
    <label>
      {label}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('destinations.filter.all')}</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );

  return (
    <main className="card wide">
      <div className="title-row">
        <h1>{t('destinations.title')}</h1>
        {canEdit && tab === 'list' && <button type="button" onClick={() => setOpen({ mode: 'new' })}>{t('destinations.add')}</button>}
      </div>
      <p className="muted">{t('destinations.intro')}</p>
      {!canEdit && <p className="notice">{t('destinations.readOnly')}</p>}

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'list'} className={tab === 'list' ? undefined : 'secondary'} onClick={() => setTab('list')}>
          {t('destinations.tab.list')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'path'} className={tab === 'path' ? undefined : 'secondary'} onClick={() => { setTab('path'); setOpen(null); }}>
          {t('destinations.tab.path')}
        </button>
      </div>

      {tab === 'path' ? (
        <MainPathView admin={admin} canEdit={canEdit} onChanged={() => void load()} />
      ) : (
        <>
          <section aria-label={t('destinations.filters')} className="filters">
            <form className="search-row" role="search" onSubmit={(e: FormEvent) => { e.preventDefault(); setFilter({ query: query.trim() || undefined }); }}>
              <label>
                {t('destinations.filter.query')}
                <input type="search" value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <button type="submit">{t('destinations.filter.search')}</button>
              <button type="button" className="secondary" onClick={() => { setQuery(''); setFilters({}); setOffset(0); }}>
                {t('destinations.filter.reset')}
              </button>
            </form>
            <div className="filter-grid">
              {select(t('destinations.filter.region'), filters.region, (v) => setFilter({ region: v, department: undefined, arrondissement: undefined, locality: undefined }),
                REGION_CODES.map((r) => [r, r]))}
              {select(t('destinations.filter.department'), filters.department, (v) => setFilter({ department: v, arrondissement: undefined, locality: undefined }),
                departments.map((d) => [d.id, name(d)]))}
              {select(t('destinations.filter.arrondissement'), filters.arrondissement, (v) => setFilter({ arrondissement: v, locality: undefined }),
                arrondissements.map((a) => [a.id, name(a)]))}
              {select(t('destinations.filter.locality'), filters.locality, (v) => setFilter({ locality: v }), localities.map((l) => [l.id, name(l)]))}
              {select(t('destinations.filter.category'), filters.category, (v) => setFilter({ category: v as Filters['category'] }),
                DESTINATION_CATEGORIES.map((c) => [c, t(`destinations.category.${c}`)]))}
              {select(t('destinations.filter.status'), filters.status, (v) => setFilter({ status: v as Filters['status'] }),
                CONTENT_STATUSES.map((s) => [s, t(`destinations.status.${s}`)]))}
              {select(t('destinations.filter.stage'), filters.stage, (v) => setFilter({ stage: v }), [
                ['any', t('destinations.filter.stageAny')],
                ['none', t('destinations.filter.stageNone')],
                ['map', t('destinations.filter.stageMap')],
                ...[...new Set([...stages, ...(filters.stage && /^\d+$/.test(filters.stage) ? [Number(filters.stage)] : [])])]
                  .sort((a, b) => a - b)
                  .map((s): [string, string] => [String(s), `${t('destinations.filter.stageN')} ${s}`]),
              ])}
            </div>
          </section>

          {loadError && (
            <p role="alert" className="error">
              {t(loadError === 'unknown' ? 'destinations.loadError' : errorKey(loadError))}{' '}
              <button type="button" className="secondary" onClick={() => void load()}>{t('destinations.retry')}</button>
            </p>
          )}
          {openError && <p role="alert" className="error">{t(errorKey(openError))}</p>}
          {!page && !loadError && <p>{t('common.loading')}</p>}

          {page && (
            <>
              <p className="muted" aria-live="polite">{t('destinations.total')} {page.total}</p>
              {page.items.length === 0 ? (
                <p className="muted">{t('destinations.empty')}</p>
              ) : (
                <div className="table-scroll">
                  <table className="list">
                    <thead>
                      <tr>
                        <th>{t('destinations.col.name')}</th>
                        <th>{t('destinations.col.region')}</th>
                        <th>{t('destinations.col.categories')}</th>
                        <th>{t('destinations.col.status')}</th>
                        <th>{t('destinations.col.stage')}</th>
                        <th>{t('destinations.col.content')}</th>
                        <th>{t('destinations.col.updated')}</th>
                        <th>{t('destinations.col.actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {page.items.map((d) => (
                        <tr key={d.id}>
                          <td>
                            <strong>{pick(locale, d.name_fr, d.name_en) || '—'}</strong>
                            <br />
                            <code>{d.slug}</code>
                          </td>
                          <td>
                            {d.region_code}
                            {d.locality_id && <><br /><span className="muted">{pick(locale, d.locality_name_fr, d.locality_name_en)}</span></>}
                          </td>
                          <td>{d.categories.map((c) => t(`destinations.category.${c}`)).join(', ')}</td>
                          <td><StatusBadge status={d.status} /></td>
                          <td>
                            {d.main_path_stage === null ? <span className="muted">{t('destinations.outsidePath')}</span> : `${t('destinations.stage')} ${d.main_path_stage} · ${d.sort_order}`}
                            {d.on_map && <> <span className="badge badge-ok">{t('destinations.onMap')}</span></>}
                          </td>
                          <td>
                            {d.source_count} / {d.photo_count}
                            {d.photo_unverified_count > 0 && <> <span className="badge badge-warn">{d.photo_unverified_count} {t('destinations.photosPending')}</span></>}
                          </td>
                          <td>{formatDate(d.updated_at, locale)}</td>
                          <td>
                            <button type="button" className="secondary" onClick={() => void openDestination(d.id)} aria-label={`${t('destinations.open')} ${d.slug}`}>
                              {t('destinations.open')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <nav className="pagination" aria-label={t('destinations.page.label')}>
                <button type="button" className="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
                  {t('destinations.page.prev')}
                </button>
                <span>{t('destinations.page.label')} {current} / {pages}</span>
                <button type="button" className="secondary" disabled={offset + limit >= page.total} onClick={() => setOffset(offset + limit)}>
                  {t('destinations.page.next')}
                </button>
                <label>
                  {t('destinations.page.size')}{' '}
                  <select value={limit} onChange={(e) => { setLimit(Number(e.target.value)); setOffset(0); }}>
                    {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              </nav>
            </>
          )}

          {open && (
            <DestinationEditor
              key={open.mode === 'edit' ? open.detail.destination.id : 'new'}
              admin={admin}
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
