import { useContext, useMemo, useState, type FormEvent } from 'react';
import {
  DESTINATION_CATEGORIES,
  DESTINATION_SECTIONS,
  GEO_LIMITS,
  REGION_CODES,
  isRegionCode,
  parseCoordinate,
  publicationIssues,
  requiresMapCoordinates,
  roleAtLeast,
  suggestSlug,
  validateDestinationInput,
  type ContentStatus,
  type DestinationInput,
  type DestinationSection,
} from '@jcc/shared';
import { useAuth } from '../auth/AuthContext';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import { emptyDestinationInput, toDestinationInput, type SourceRecord } from '../geography/repository';
import { destinationErrorCode, type DestinationAdmin, type DestinationDetail } from './admin';
import { PhotosPanel } from './PhotosPanel';
import { SourcesPanel } from './SourcesPanel';
import { StatusBadge, errorKey, formatDate, pick, type DestinationRefs } from './ui';

const sectionKey = (s: DestinationSection) => `destinations.field.${s}` as AdminMessageKey;
const hintKey = (s: DestinationSection) => `destinations.hint.${s}` as AdminMessageKey;
const anchor = (s: DestinationSection) => `rubrique-${s}`;

/** État de remplissage d'une rubrique (aucune langue n'est jamais recopiée dans l'autre). */
function fill(v: { fr: string; en: string }): 'empty' | 'frOnly' | 'enOnly' | 'both' {
  const fr = v.fr.trim() !== '';
  const en = v.en.trim() !== '';
  return fr && en ? 'both' : fr ? 'frOnly' : en ? 'enOnly' : 'empty';
}

/**
 * Fiche d'une destination : formulaire par sections, publication / dépublication, suppression
 * d'un brouillon, sources et photographies. Pré-contrôles identiques au serveur (S6), qui décide.
 */
export function DestinationEditor({
  admin,
  initial,
  refs,
  onChanged,
  onClose,
  onSourceCreated,
}: {
  admin: DestinationAdmin;
  initial: DestinationDetail | null;
  refs: DestinationRefs;
  onChanged: () => void;
  onClose: () => void;
  onSourceCreated: (s: SourceRecord) => void;
}) {
  const t = useT();
  const { locale } = useContext(LocaleContext);
  const { session } = useAuth();
  const canEdit = roleAtLeast(session?.role ?? null, 'admin');

  const [detail, setDetail] = useState<DestinationDetail | null>(initial);
  const [input, setInput] = useState<DestinationInput>(() => (initial ? toDestinationInput(initial.destination) : emptyDestinationInput()));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const d = detail?.destination ?? null;
  const saved = useMemo(() => JSON.stringify(detail ? toDestinationInput(detail.destination) : emptyDestinationInput()), [detail]);
  const dirty = JSON.stringify(input) !== saved;
  const fieldIssues = validateDestinationInput(input);
  const lat = parseCoordinate(input.latitude);
  const lng = parseCoordinate(input.longitude);
  const pubIssues = publicationIssues(
    {
      name: { fr: input.nameFr.trim() || null, en: input.nameEn.trim() || null },
      summary: { fr: input.summaryFr.trim() || null, en: input.summaryEn.trim() || null },
      coordinates: lat !== null && lng !== null && !Number.isNaN(lat) && !Number.isNaN(lng) ? { latitude: lat, longitude: lng } : null,
      coordinatesVerified: input.coordinatesVerified,
      coordinatesSourceId: input.coordinatesSourceId || null,
      onMap: input.onMap,
      mainPathStage: /^\d+$/.test(input.mainPathStage.trim()) ? Number(input.mainPathStage) : null,
      regionCode: isRegionCode(input.regionCode) ? input.regionCode : undefined,
    },
    detail?.sources.length ?? 0,
    refs.regionsWithBoundary,
  );
  const mapped = requiresMapCoordinates({ onMap: input.onMap, mainPathStage: input.mainPathStage.trim() === '' ? null : 1 });
  const boundaryLoaded = !!input.regionCode && refs.regionsWithBoundary.includes(input.regionCode);
  const localities = refs.units.localities.filter((l) => !input.regionCode || l.regionCode === input.regionCode);
  const unitName = (id: string | null, list: { id: string; nameFr: string; nameEn: string }[]) => {
    const u = list.find((x) => x.id === id);
    return u ? pick(locale, u.nameFr, u.nameEn) : '';
  };

  const patch = (p: Partial<DestinationInput>) => {
    setInput((i) => ({ ...i, ...p }));
    setNotice(null);
  };
  const patchSection = (s: DestinationSection, lang: 'fr' | 'en', value: string) =>
    patch({ sections: { ...input.sections, [s]: { ...input.sections[s], [lang]: value } } });

  async function reload(id: string) {
    setDetail(await admin.get(id));
  }

  async function run(fn: () => Promise<unknown>, ok: AdminMessageKey, after?: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (after) await after();
      setNotice(ok);
      onChanged();
      return true;
    } catch (e) {
      setError(destinationErrorCode(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    const first = Object.values(fieldIssues)[0];
    if (first) {
      setError(first);
      return;
    }
    void run(
      async () => {
        const rec = d ? await admin.update(d.id, input) : await admin.create(input);
        const fresh = await admin.get(rec.id);
        setDetail(fresh);
        setInput(toDestinationInput(fresh.destination));
      },
      'destinations.saved',
    );
  }

  function setStatus(status: Exclude<ContentStatus, 'draft'>) {
    if (!d) return;
    const msg = status === 'unpublished' ? 'destinations.confirm.unpublish' : 'destinations.confirm.publish';
    if (!window.confirm(t(msg))) return;
    void run(() => admin.setStatus(d.id, status), 'destinations.statusChanged', () => reload(d.id));
  }

  function remove() {
    if (!d || !window.confirm(t('destinations.confirm.delete'))) return;
    void run(() => admin.deleteDraft(d.id), 'destinations.deleted').then((ok) => ok && onClose());
  }

  const fieldError = (field: string) =>
    submitted && fieldIssues[field] ? <small className="error">{t(errorKey(fieldIssues[field]!))}</small> : null;

  return (
    <section className="editor" aria-labelledby="destination-editor-title">
      <h2 id="destination-editor-title">
        {d ? `${t('destinations.editTitle')} — ${pick(locale, d.name.fr, d.name.en) || d.slug}` : t('destinations.createTitle')}{' '}
        {d && <StatusBadge status={d.status} />}
      </h2>
      {d && (
        <p className="muted meta">
          <code>{d.slug}</code> · {t('destinations.col.updated')} {formatDate(d.updatedAt, locale)}
          {d.publishedAt && <> · {t('destinations.status.published')} {formatDate(d.publishedAt, locale)}</>}
        </p>
      )}
      {detail && (
        <p className="muted">
          {t('destinations.usage')} {detail.usage.questions} {t('destinations.usage.questions')} ({detail.usage.published_questions}{' '}
          {t('destinations.usage.published')}) · {detail.usage.discoveries} {t('destinations.usage.discoveries')} · {detail.usage.completions}{' '}
          {t('destinations.usage.completions')}
        </p>
      )}

      <form onSubmit={save} noValidate aria-label={d ? d.slug : t('destinations.createTitle')}>
        <fieldset disabled={!canEdit || busy}>
          <h3>{t('destinations.section.identity')}</h3>
          <div className="two">
            <label>
              {t('destinations.field.nameFr')}
              <input value={input.nameFr} maxLength={GEO_LIMITS.destinationName} onChange={(e) => patch({ nameFr: e.target.value })} />
              {fieldError('nameFr')}
            </label>
            <label>
              {t('destinations.field.nameEn')}
              <input value={input.nameEn} maxLength={GEO_LIMITS.destinationName} onChange={(e) => patch({ nameEn: e.target.value })} />
              {fieldError('nameEn')}
            </label>
          </div>
          <label>
            {t('destinations.field.slug')}
            <span className="inline">
              <input value={input.slug} maxLength={GEO_LIMITS.slugMax} onChange={(e) => patch({ slug: e.target.value })} aria-describedby="slug-help" />
              <button type="button" className="secondary" onClick={() => patch({ slug: suggestSlug(input.nameFr || input.nameEn) })}>
                {t('destinations.field.suggestSlug')}
              </button>
            </span>
            <small id="slug-help" className="muted">{t('destinations.field.slugHelp')}</small>
            {fieldError('slug')}
          </label>
          <fieldset className="checks" aria-label={t('destinations.field.categories')}>
            <legend>{t('destinations.field.categories')}</legend>
            {DESTINATION_CATEGORIES.map((c) => (
              <label key={c} className="check">
                <input
                  type="checkbox"
                  checked={input.categories.includes(c)}
                  onChange={(e) => patch({ categories: e.target.checked ? [...input.categories, c] : input.categories.filter((x) => x !== c) })}
                />
                {t(`destinations.category.${c}`)}
              </label>
            ))}
            {fieldError('categories')}
          </fieldset>

          <h3>{t('destinations.section.place')}</h3>
          <div className="two">
            <label>
              {t('destinations.field.region')}
              <select value={input.regionCode} onChange={(e) => patch({ regionCode: e.target.value, localityId: '' })}>
                <option value="">{t('destinations.field.choose')}</option>
                {REGION_CODES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              {fieldError('regionCode')}
            </label>
            <label>
              {t('destinations.field.locality')}
              <select value={input.localityId} onChange={(e) => patch({ localityId: e.target.value })} aria-describedby="locality-help">
                <option value="">{t('destinations.none')}</option>
                {localities.map((l) => (
                  <option key={l.id} value={l.id}>
                    {[pick(locale, l.nameFr, l.nameEn), unitName(l.arrondissementId, refs.units.arrondissements), unitName(l.departmentId, refs.units.departments)]
                      .filter(Boolean)
                      .join(' — ')}
                  </option>
                ))}
              </select>
              <small id="locality-help" className="muted">{t('destinations.field.localityHelp')}</small>
            </label>
          </div>

          <h3 id="dest-sections-title">{t('destinations.section.texts')}</h3>
          <p className="muted">{t('destinations.sections.intro')}</p>
          <nav className="section-nav" aria-label={t('destinations.sections.nav')}>
            <ol>
              {DESTINATION_SECTIONS.map((s, i) => {
                const state = fill(input.sections[s]);
                return (
                  <li key={s}>
                    <a href={`#${anchor(s)}`} onClick={(e) => { e.preventDefault(); document.getElementById(anchor(s))?.scrollIntoView({ block: 'start' }); }}>
                      {i + 1}. {t(sectionKey(s))}
                    </a>{' '}
                    <span className={`fill fill-${state}`}>{t(`destinations.sections.${state}`)}</span>
                  </li>
                );
              })}
            </ol>
          </nav>
          {DESTINATION_SECTIONS.map((s, i) => (
            <section key={s} id={anchor(s)} className="rubrique" aria-labelledby={`${anchor(s)}-title`}>
              <h4 id={`${anchor(s)}-title`}>
                {i + 1}. {t(sectionKey(s))} <span className={`fill fill-${fill(input.sections[s])}`}>{t(`destinations.sections.${fill(input.sections[s])}`)}</span>
              </h4>
              <p className="muted hint">{t(hintKey(s))}</p>
              {s === 'overview' && (
                <div className="two">
                  <label>
                    {t('destinations.field.summaryFr')}
                    <textarea rows={3} value={input.summaryFr} maxLength={GEO_LIMITS.summary} onChange={(e) => patch({ summaryFr: e.target.value })} />
                    <small className="muted count">{[...input.summaryFr].length} / {GEO_LIMITS.summary}</small>
                    {fieldError('summaryFr')}
                  </label>
                  <label>
                    {t('destinations.field.summaryEn')}
                    <textarea rows={3} value={input.summaryEn} maxLength={GEO_LIMITS.summary} onChange={(e) => patch({ summaryEn: e.target.value })} />
                    <small className="muted count">{[...input.summaryEn].length} / {GEO_LIMITS.summary}</small>
                    {fieldError('summaryEn')}
                  </label>
                </div>
              )}
              <div className="two">
                {(['fr', 'en'] as const).map((lang) => (
                  <label key={lang}>
                    {t(sectionKey(s))} ({t(`destinations.field.${lang}`)})
                    <textarea
                      rows={6}
                      lang={lang}
                      value={input.sections[s][lang]}
                      maxLength={GEO_LIMITS.section}
                      onChange={(e) => patchSection(s, lang, e.target.value)}
                    />
                    <small className="muted count">{[...input.sections[s][lang]].length} / {GEO_LIMITS.section} {t('destinations.sections.chars')}</small>
                    {fieldError(`${s}${lang === 'fr' ? 'Fr' : 'En'}`)}
                  </label>
                ))}
              </div>
              <a className="to-top small" href="#dest-sections-title" onClick={(e) => { e.preventDefault(); document.getElementById('dest-sections-title')?.scrollIntoView({ block: 'start' }); }}>
                ↑ {t('destinations.sections.nav')}
              </a>
            </section>
          ))}

          <h3>{t('destinations.section.coordinates')}</h3>
          <p className="muted">{t('destinations.field.coordinatesHelp')}</p>
          <div className="two">
            <label>
              {t('destinations.field.latitude')}
              <input inputMode="decimal" value={input.latitude} onChange={(e) => patch({ latitude: e.target.value })} />
            </label>
            <label>
              {t('destinations.field.longitude')}
              <input inputMode="decimal" value={input.longitude} onChange={(e) => patch({ longitude: e.target.value })} />
            </label>
          </div>
          {fieldError('coordinates')}
          <div className="two">
            <label>
              {t('destinations.field.coordinatesSource')}
              <select value={input.coordinatesSourceId} onChange={(e) => patch({ coordinatesSourceId: e.target.value })}>
                <option value="">{t('destinations.none')}</option>
                {refs.sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
              {fieldError('coordinatesSourceId')}
            </label>
            <label className="check">
              <input type="checkbox" checked={input.coordinatesVerified} onChange={(e) => patch({ coordinatesVerified: e.target.checked })} />
              {t('destinations.field.coordinatesVerified')}
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={input.onMap} onChange={(e) => patch({ onMap: e.target.checked })} />
            {t('destinations.field.onMap')}
          </label>
          <p className="muted">{t('destinations.field.mapHelp')}</p>
          {mapped && input.regionCode && (
            <p className={boundaryLoaded ? 'notice' : 'issues-inline'}>{t(boundaryLoaded ? 'destinations.field.boundaryOk' : 'destinations.field.boundaryMissing')}</p>
          )}

          <h3>{t('destinations.section.path')}</h3>
          <p className="muted">{t('destinations.field.pathHelp')}</p>
          <div className="two">
            <label>
              {t('destinations.field.stage')}
              <input inputMode="numeric" value={input.mainPathStage} onChange={(e) => patch({ mainPathStage: e.target.value })} />
              {fieldError('mainPathStage')}
            </label>
            <label>
              {t('destinations.field.sortOrder')}
              <input
                type="number"
                min={0}
                max={GEO_LIMITS.sortOrderMax}
                value={Number.isFinite(input.sortOrder) ? input.sortOrder : ''}
                onChange={(e) => patch({ sortOrder: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
              />
              {fieldError('sortOrder')}
            </label>
          </div>
        </fieldset>

        <div className={pubIssues.length ? 'issues' : 'issues ok'} aria-live="polite">
          {pubIssues.length ? (
            <>
              <strong>{t('destinations.issues.title')}</strong>
              <ul>{pubIssues.map((i) => <li key={i}>{t(errorKey(i))}</li>)}</ul>
            </>
          ) : (
            <span>{t('destinations.issues.none')}</span>
          )}
        </div>

        {error && <p role="alert" className="error">{t(errorKey(error))}</p>}
        {notice && <p role="status" className="notice">{t(notice)}</p>}
        {canEdit && d && dirty && <p className="muted">{t('destinations.unsaved')}</p>}

        <div className="actions">
          {canEdit && <button type="submit" disabled={busy || (!!d && !dirty)}>{t('destinations.save')}</button>}
          {canEdit && d && d.status !== 'published' && (
            <button type="button" disabled={busy || dirty || pubIssues.length > 0} onClick={() => setStatus('published')}>
              {t(d.status === 'unpublished' ? 'destinations.republish' : 'destinations.publish')}
            </button>
          )}
          {canEdit && d?.status === 'published' && (
            <button type="button" className="danger" disabled={busy || dirty} onClick={() => setStatus('unpublished')}>
              {t('destinations.unpublish')}
            </button>
          )}
          {canEdit && d?.status === 'draft' && (
            <button type="button" className="danger" disabled={busy} onClick={remove}>{t('destinations.delete')}</button>
          )}
          <button type="button" className="secondary" onClick={onClose}>{t('destinations.close')}</button>
        </div>
      </form>

      {detail ? (
        <>
          <SourcesPanel admin={admin} detail={detail} refs={refs} canEdit={canEdit} onChanged={() => reload(detail.destination.id).then(onChanged)} onSourceCreated={onSourceCreated} />
          <PhotosPanel admin={admin} detail={detail} refs={refs} canEdit={canEdit} onChanged={() => reload(detail.destination.id).then(onChanged)} />
        </>
      ) : (
        canEdit && <p className="muted">{t('destinations.saveFirst')}</p>
      )}
    </section>
  );
}
