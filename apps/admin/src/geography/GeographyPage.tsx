import { useCallback, useContext, useEffect, useState, type FormEvent } from 'react';
import { REGION_CODES, roleAtLeast, type RegionCode } from '@jcc/shared';
import { useAuth } from '../auth/AuthContext';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import { LOCALITY_KINDS, geoAdminErrorCode, type GeographyTree, type LocalityKind } from './admin';
import type { SourceRecord } from './repository';

type Kind = 'department' | 'arrondissement' | 'locality';
interface Draft {
  kind: Kind;
  id: string | null;
  nameFr: string;
  nameEn: string;
  sourceId: string;
  sortOrder: number;
  departmentId: string;
  arrondissementId: string;
  localityKind: LocalityKind;
  latitude: string;
  longitude: string;
  coordinatesSourceId: string;
}
const EMPTY_TREE: GeographyTree = { departments: [], arrondissements: [], localities: [] };

/**
 * Section « Géographie » : départements, arrondissements et localités d'une région.
 * Modérateur : consultation. Administrateur : création et modification, avec une source
 * OBLIGATOIRE dans cet écran (les noms viennent d'une source officielle ; rien n'est pré-rempli).
 * Le rattachement (région, département) est définitif une fois créé (geo_hierarchy_locked).
 */
export function GeographyPage() {
  const t = useT();
  const { locale } = useContext(LocaleContext);
  const { adapter, session } = useAuth();
  const geo = adapter.geography;
  const canEdit = roleAtLeast(session?.role ?? null, 'admin');
  const [region, setRegion] = useState<RegionCode>('CE');
  const [tree, setTree] = useState<GeographyTree>(EMPTY_TREE);
  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setTree(await geo.tree(region));
    } catch (e) {
      setError(geoAdminErrorCode(e));
    }
  }, [geo, region]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    geo.sources().then(setSources, () => {});
  }, [geo]);

  const name = (x: { nameFr: string; nameEn: string }) => (locale === 'fr' ? x.nameFr : x.nameEn);
  const depName = (id: string | null) => (id ? name(tree.departments.find((d) => d.id === id) ?? { nameFr: '?', nameEn: '?' }) : '—');
  const arrName = (id: string | null) => (id ? name(tree.arrondissements.find((a) => a.id === id) ?? { nameFr: '?', nameEn: '?' }) : '—');
  const sourceTitle = (id: string | null) => sources.find((s) => s.id === id)?.title ?? '—';

  const open = (kind: Kind, patch: Partial<Draft> = {}) => {
    setError(null);
    setNotice(null);
    setDraft({
      kind, id: null, nameFr: '', nameEn: '', sourceId: '', sortOrder: 0, departmentId: '', arrondissementId: '', localityKind: 'city',
      latitude: '', longitude: '', coordinatesSourceId: '', ...patch,
    });
  };
  const set = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));

  const problems = (d: Draft): AdminMessageKey[] => {
    const p: AdminMessageKey[] = [];
    if (!d.nameFr.trim() || !d.nameEn.trim() || d.nameFr.length > 80 || d.nameEn.length > 80) p.push('geo.check.names');
    if (!d.sourceId) p.push('geo.check.source');
    if (d.kind === 'arrondissement' && !d.departmentId) p.push('geo.check.department');
    if (d.kind === 'locality' && (d.latitude.trim() !== '') !== (d.longitude.trim() !== '')) p.push('geo.check.pair');
    if (d.kind === 'locality' && d.latitude.trim() && !d.coordinatesSourceId) p.push('geo.check.coordSource');
    return p;
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft || problems(draft).length) return;
    setBusy(true);
    setError(null);
    const base = { nameFr: draft.nameFr.trim(), nameEn: draft.nameEn.trim(), sourceId: draft.sourceId || null };
    try {
      if (draft.kind === 'department') await geo.saveDepartment({ ...base, regionCode: region, sortOrder: draft.sortOrder }, draft.id);
      else if (draft.kind === 'arrondissement') await geo.saveArrondissement({ ...base, departmentId: draft.departmentId, sortOrder: draft.sortOrder }, draft.id);
      else {
        const coord = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
        await geo.saveLocality(
          {
            ...base, kind: draft.localityKind, regionCode: region, departmentId: draft.departmentId || null, arrondissementId: draft.arrondissementId || null,
            latitude: coord(draft.latitude), longitude: coord(draft.longitude), coordinatesSourceId: draft.coordinatesSourceId || null,
          },
          draft.id,
        );
      }
      setDraft(null);
      setNotice('geo.saved');
      await load();
    } catch (err) {
      setError(geoAdminErrorCode(err));
    } finally {
      setBusy(false);
    }
  }

  const sourceSelect = (label: AdminMessageKey, value: string, onChange: (v: string) => void) => (
    <label>
      {t(label)}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('geo.choose')}</option>
        {sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
      </select>
    </label>
  );
  const editButton = (label: string, onClick: () => void) =>
    canEdit && <button type="button" className="link" aria-label={`${t('geo.edit')} ${label}`} onClick={onClick}>{t('geo.edit')}</button>;

  const issues = draft ? problems(draft) : [];
  const lockedParent = !!draft?.id;
  return (
    <main className="card wide">
      <h1>{t('geo.title')}</h1>
      <p className="muted">{t('geo.intro')}</p>
      {!canEdit && <p className="notice">{t('geo.readOnly')}</p>}
      <label>
        {t('geo.region')}
        <select value={region} onChange={(e) => { setRegion(e.target.value as RegionCode); setDraft(null); }}>
          {REGION_CODES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </label>
      {notice && <p className="notice" role="status">{t(notice)}</p>}
      {error && !draft && <p className="form-error" role="alert">{t(`geo.error.${error}` as AdminMessageKey)}</p>}

      <section aria-labelledby="geo-deps">
        <div className="title-row">
          <h2 id="geo-deps">{t('geo.departments')} ({tree.departments.length})</h2>
          {canEdit && <button type="button" onClick={() => open('department')}>{t('geo.addDepartment')}</button>}
        </div>
        <table className="table">
          <thead><tr><th>{t('geo.name')}</th><th>{t('geo.source')}</th><th>{t('geo.arrondissements')}</th><th /></tr></thead>
          <tbody>
            {tree.departments.map((d) => (
              <tr key={d.id}>
                <td>{name(d)}</td>
                <td>{sourceTitle(d.sourceId)}</td>
                <td>{tree.arrondissements.filter((a) => a.departmentId === d.id).map(name).join(', ') || '—'}</td>
                <td>
                  {editButton(d.nameFr, () => open('department', { id: d.id, nameFr: d.nameFr, nameEn: d.nameEn, sourceId: d.sourceId ?? '', sortOrder: d.sortOrder }))}
                  {canEdit && <button type="button" className="link" aria-label={`${t('geo.addArrondissement')} ${d.nameFr}`} onClick={() => open('arrondissement', { departmentId: d.id })}>{t('geo.addArrondissement')}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {tree.arrondissements.length > 0 && (
          <table className="table">
            <thead><tr><th>{t('geo.arrondissement')}</th><th>{t('geo.department')}</th><th>{t('geo.source')}</th><th /></tr></thead>
            <tbody>
              {tree.arrondissements.map((a) => (
                <tr key={a.id}>
                  <td>{name(a)}</td>
                  <td>{depName(a.departmentId)}</td>
                  <td>{sourceTitle(a.sourceId)}</td>
                  <td>{editButton(a.nameFr, () => open('arrondissement', { id: a.id, departmentId: a.departmentId, nameFr: a.nameFr, nameEn: a.nameEn, sourceId: a.sourceId ?? '', sortOrder: a.sortOrder }))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="geo-locs">
        <div className="title-row">
          <h2 id="geo-locs">{t('geo.localities')} ({tree.localities.length})</h2>
          {canEdit && <button type="button" onClick={() => open('locality')}>{t('geo.addLocality')}</button>}
        </div>
        <table className="table">
          <thead><tr><th>{t('geo.name')}</th><th>{t('geo.kind')}</th><th>{t('geo.department')}</th><th>{t('geo.arrondissement')}</th><th>{t('geo.coordinates')}</th><th>{t('geo.source')}</th><th /></tr></thead>
          <tbody>
            {tree.localities.map((l) => (
              <tr key={l.id}>
                <td>{name(l)}</td>
                <td>{t(`geo.kind.${l.kind}` as AdminMessageKey)}</td>
                <td>{depName(l.departmentId)}</td>
                <td>{arrName(l.arrondissementId)}</td>
                <td>{l.latitude !== null ? `${l.latitude}, ${l.longitude}` : '—'}</td>
                <td>{sourceTitle(l.sourceId)}</td>
                <td>
                  {editButton(l.nameFr, () =>
                    open('locality', {
                      id: l.id, nameFr: l.nameFr, nameEn: l.nameEn, sourceId: l.sourceId ?? '', localityKind: l.kind, departmentId: l.departmentId ?? '',
                      arrondissementId: l.arrondissementId ?? '', latitude: l.latitude?.toString() ?? '', longitude: l.longitude?.toString() ?? '',
                      coordinatesSourceId: l.coordinatesSourceId ?? '',
                    }),
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {draft && (
        <form className="card form-grid" onSubmit={submit} aria-label={t(`geo.form.${draft.kind}` as AdminMessageKey)}>
          <h2>{t(`geo.form.${draft.kind}` as AdminMessageKey)} — {region}</h2>
          {draft.kind === 'arrondissement' && (
            <label>
              {t('geo.department')}
              <select value={draft.departmentId} disabled={lockedParent} onChange={(e) => set({ departmentId: e.target.value })}>
                <option value="">{t('geo.choose')}</option>
                {tree.departments.map((d) => <option key={d.id} value={d.id}>{name(d)}</option>)}
              </select>
            </label>
          )}
          {draft.kind === 'locality' && (
            <>
              <label>
                {t('geo.kind')}
                <select value={draft.localityKind} onChange={(e) => set({ localityKind: e.target.value as LocalityKind })}>
                  {LOCALITY_KINDS.map((k) => <option key={k} value={k}>{t(`geo.kind.${k}` as AdminMessageKey)}</option>)}
                </select>
              </label>
              <label>
                {t('geo.department')}
                <select value={draft.departmentId} onChange={(e) => set({ departmentId: e.target.value, arrondissementId: '' })}>
                  <option value="">—</option>
                  {tree.departments.map((d) => <option key={d.id} value={d.id}>{name(d)}</option>)}
                </select>
              </label>
              <label>
                {t('geo.arrondissement')}
                <select value={draft.arrondissementId} onChange={(e) => set({ arrondissementId: e.target.value })}>
                  <option value="">—</option>
                  {tree.arrondissements.filter((a) => !draft.departmentId || a.departmentId === draft.departmentId).map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}
                </select>
              </label>
            </>
          )}
          <label>
            {t('geo.nameFr')}
            <input value={draft.nameFr} maxLength={80} onChange={(e) => set({ nameFr: e.target.value })} />
          </label>
          <label>
            {t('geo.nameEn')}
            <input value={draft.nameEn} maxLength={80} onChange={(e) => set({ nameEn: e.target.value })} />
          </label>
          {sourceSelect('geo.source', draft.sourceId, (v) => set({ sourceId: v }))}
          {draft.kind === 'locality' && (
            <>
              <label>
                {t('geo.latitude')}
                <input inputMode="decimal" value={draft.latitude} onChange={(e) => set({ latitude: e.target.value })} />
              </label>
              <label>
                {t('geo.longitude')}
                <input inputMode="decimal" value={draft.longitude} onChange={(e) => set({ longitude: e.target.value })} />
              </label>
              {sourceSelect('geo.coordinatesSource', draft.coordinatesSourceId, (v) => set({ coordinatesSourceId: v }))}
            </>
          )}
          {issues.length > 0 && <ul className="checklist">{issues.map((i) => <li key={i}>{t(i)}</li>)}</ul>}
          {error && <p className="form-error" role="alert">{t(`geo.error.${error}` as AdminMessageKey)}</p>}
          <div className="actions">
            <button type="submit" disabled={busy || issues.length > 0}>{t('geo.save')}</button>
            <button type="button" className="secondary" onClick={() => setDraft(null)}>{t('geo.cancel')}</button>
          </div>
        </form>
      )}
    </main>
  );
}
