import { useCallback, useContext, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CHARACTER_IMAGE_TYPES,
  CHARACTER_LIMITS,
  CHARACTER_PRESENTATIONS,
  canActivateCharacter,
  localized,
  roleAtLeast,
  validateCharacterInput,
  type CharacterInput,
  type CharacterRecord,
  type Locale,
} from '@jcc/shared';
import { useAuth } from '../auth/AuthContext';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import { catalogErrorCode, emptyInput, toInput, type CatalogError, type CharacterCatalog } from './catalog';

type Editing = { mode: 'create' | 'edit'; input: CharacterInput; status: CharacterRecord['status'] | null };

const errorKey = (code: CatalogError | string) => `characters.error.${code}` as AdminMessageKey;

/** Vignette : visuel s'il existe, sinon silhouette neutre (aucun visuel n'est inventé). */
function Portrait({ catalog, path, label }: { catalog: CharacterCatalog; path: string | null; label: string }) {
  const url = catalog.visualUrl(path);
  return url ? (
    <img className="portrait" src={url} alt={label} width={96} height={96} loading="lazy" />
  ) : (
    <div className="portrait placeholder" role="img" aria-label={label}>
      <span aria-hidden="true">?</span>
    </div>
  );
}

/** Aperçu tel que le joueur verra le personnage, dans une langue donnée. */
function PlayerPreview({ catalog, input, locale }: { catalog: CharacterCatalog; input: CharacterInput; locale: Locale }) {
  const t = useT();
  const name = localized(input.nameFr.trim() || null, input.nameEn.trim() || null, locale) ?? '—';
  const description = localized(input.descriptionFr.trim() || null, input.descriptionEn.trim() || null, locale);
  return (
    <figure className="preview" aria-label={`${t('characters.preview')} (${locale.toUpperCase()})`}>
      <Portrait catalog={catalog} path={input.imagePath.trim() || null} label={name} />
      <figcaption>
        <strong>{name}</strong>
        <span className="muted">{locale.toUpperCase()}</span>
        {description && <p>{description}</p>}
      </figcaption>
    </figure>
  );
}

function StatusBadge({ status }: { status: CharacterRecord['status'] }) {
  const t = useT();
  return <span className={`badge badge-${status}`}>{t(`characters.status.${status}`)}</span>;
}

/**
 * Section « Personnages » du back-office.
 * Lecture : modérateur et plus. Création, modification, activation : administrateur et plus.
 * Les contrôles d'accès réels sont dans Supabase (RLS + fonctions admin_*), pas dans cette page.
 */
export function CharactersPage() {
  const t = useT();
  const { locale } = useContext(LocaleContext);
  const { adapter, session } = useAuth();
  const catalog = adapter.characters;
  const canEdit = roleAtLeast(session?.role ?? null, 'admin');

  const [items, setItems] = useState<CharacterRecord[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<CatalogError | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      setItems(await catalog.list());
    } catch {
      setLoadError(true);
    }
  }, [catalog]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = (next: Editing) => {
    setEditing(next);
    setError(null);
    setNotice(null);
    setSubmitted(false);
  };
  const patch = (p: Partial<CharacterInput>) => setEditing((e) => (e ? { ...e, input: { ...e.input, ...p } } : e));

  async function run(action: () => Promise<CharacterRecord>, done: AdminMessageKey) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await action();
      setEditing({ mode: 'edit', input: toInput(saved), status: saved.status });
      setNotice(done);
      await load();
    } catch (err) {
      // Saisie conservée : l'erreur est affichée, le formulaire reste ouvert.
      setError(catalogErrorCode(err));
    } finally {
      setBusy(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSubmitted(true);
    if (Object.keys(validateCharacterInput(editing.input)).length > 0) return;
    const input = editing.input;
    await run(() => (editing.mode === 'create' ? catalog.create(input) : catalog.update(input)), 'characters.saved');
  }

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editing) return;
    setError(null);
    setBusy(true);
    try {
      patch({ imagePath: await catalog.uploadImage(editing.input.key.trim().toLowerCase(), file) });
      setNotice('characters.uploaded');
    } catch (err) {
      setError(catalogErrorCode(err));
    } finally {
      setBusy(false);
    }
  }

  const issues = editing && submitted ? validateCharacterInput(editing.input) : {};
  const fieldError = (f: keyof CharacterInput) =>
    issues[f] ? <small className="error" id={`err-${f}`}>{t(errorKey(issues[f]!))}</small> : null;
  const keyValid = editing ? !validateCharacterInput(editing.input).key : false;

  return (
    <main className="card wide">
      <div className="title-row">
        <h1>{t('characters.title')}</h1>
        {canEdit && (
          <button type="button" onClick={() => open({ mode: 'create', input: emptyInput(), status: null })} disabled={busy}>
            {t('characters.add')}
          </button>
        )}
      </div>
      <p className="muted">{t(canEdit ? 'characters.intro' : 'characters.readOnly')}</p>

      {loadError && (
        <p role="alert" className="error">
          {t('characters.loadError')} <button type="button" onClick={() => void load()}>{t('characters.retry')}</button>
        </p>
      )}
      {items === null && !loadError && <p>{t('common.loading')}</p>}
      {items && items.length === 0 && <p className="muted">{t('characters.empty')}</p>}
      {items && items.length > 0 && !items.some((c) => c.isStarter && c.status === 'active') && (
        <p role="alert" className="error">{t('characters.noActiveStarter')}</p>
      )}

      {items && items.length > 0 && (
        <table className="list">
          <thead>
            <tr>
              <th scope="col">{t('characters.col.visual')}</th>
              <th scope="col">{t('characters.col.name')}</th>
              <th scope="col">{t('characters.col.presentation')}</th>
              <th scope="col">{t('characters.col.starter')}</th>
              <th scope="col">{t('characters.col.order')}</th>
              <th scope="col">{t('characters.col.status')}</th>
              <th scope="col"><span className="sr-only">{t('characters.col.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {items.map((c) => {
              const name = localized(c.nameFr, c.nameEn, locale) ?? c.key;
              return (
                <tr key={c.key}>
                  <td><Portrait catalog={catalog} path={c.imagePath} label={name} /></td>
                  <td>
                    <strong>{name}</strong>
                    <br />
                    <code>{c.key}</code>
                  </td>
                  <td>{c.presentation ? t(`characters.presentation.${c.presentation}`) : '—'}</td>
                  <td>{t(c.isStarter ? 'characters.yes' : 'characters.no')}</td>
                  <td>{c.sortOrder}</td>
                  <td><StatusBadge status={c.status} /></td>
                  <td>
                    <button type="button" className="secondary" onClick={() => open({ mode: 'edit', input: toInput(c), status: c.status })}>
                      {t(canEdit ? 'characters.edit' : 'characters.view')}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {editing && (
        <section className="editor" aria-labelledby="editor-title">
          <h2 id="editor-title">
            {t(editing.mode === 'create' ? 'characters.createTitle' : 'characters.editTitle')}{' '}
            {editing.status && <StatusBadge status={editing.status} />}
          </h2>
          <div className="editor-grid">
            <form onSubmit={save} noValidate>
              <fieldset disabled={!canEdit || busy}>
                <label>
                  {t('characters.field.key')}
                  <input
                    value={editing.input.key}
                    onChange={(e) => patch({ key: e.target.value })}
                    readOnly={editing.mode === 'edit'}
                    maxLength={40}
                    aria-describedby="key-help"
                  />
                  <small id="key-help" className="muted">{t('characters.field.keyHelp')}</small>
                  {fieldError('key')}
                </label>
                <div className="two">
                  <label>
                    {t('characters.field.nameFr')}
                    <input value={editing.input.nameFr} maxLength={CHARACTER_LIMITS.name} onChange={(e) => patch({ nameFr: e.target.value })} />
                    {fieldError('nameFr')}
                  </label>
                  <label>
                    {t('characters.field.nameEn')}
                    <input value={editing.input.nameEn} maxLength={CHARACTER_LIMITS.name} onChange={(e) => patch({ nameEn: e.target.value })} />
                    {fieldError('nameEn')}
                  </label>
                </div>
                <div className="two">
                  <label>
                    {t('characters.field.descriptionFr')}
                    <textarea rows={3} value={editing.input.descriptionFr} maxLength={CHARACTER_LIMITS.description} onChange={(e) => patch({ descriptionFr: e.target.value })} />
                    {fieldError('descriptionFr')}
                  </label>
                  <label>
                    {t('characters.field.descriptionEn')}
                    <textarea rows={3} value={editing.input.descriptionEn} maxLength={CHARACTER_LIMITS.description} onChange={(e) => patch({ descriptionEn: e.target.value })} />
                    {fieldError('descriptionEn')}
                  </label>
                </div>
                <div className="two">
                  <label>
                    {t('characters.field.presentation')}
                    <select value={editing.input.presentation} onChange={(e) => patch({ presentation: e.target.value as CharacterInput['presentation'] })}>
                      <option value="">{t('characters.presentation.none')}</option>
                      {CHARACTER_PRESENTATIONS.map((p) => (
                        <option key={p} value={p}>{t(`characters.presentation.${p}`)}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t('characters.field.order')}
                    <input
                      type="number"
                      min={0}
                      max={CHARACTER_LIMITS.sortOrderMax}
                      step={1}
                      value={Number.isFinite(editing.input.sortOrder) ? editing.input.sortOrder : ''}
                      onChange={(e) => patch({ sortOrder: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
                    />
                    {fieldError('sortOrder')}
                  </label>
                </div>
                <label className="check">
                  <input type="checkbox" checked={editing.input.isStarter} onChange={(e) => patch({ isStarter: e.target.checked })} />
                  {t('characters.field.starter')}
                </label>
                <label>
                  {t('characters.field.image')}
                  <input
                    type="file"
                    accept={Object.keys(CHARACTER_IMAGE_TYPES).join(',')}
                    onChange={(e) => void upload(e)}
                    disabled={!keyValid}
                    aria-describedby="image-help"
                  />
                  <small id="image-help" className="muted">{t('characters.field.imageHelp')}</small>
                  {editing.input.imagePath && <code>{editing.input.imagePath}</code>}
                  {fieldError('imagePath')}
                </label>
                <label>
                  {t('characters.field.model')}
                  <input value={editing.input.modelPath} placeholder="starters/cle/modele.glb" onChange={(e) => patch({ modelPath: e.target.value })} aria-describedby="model-help" />
                  <small id="model-help" className="muted">{t('characters.field.modelHelp')}</small>
                  {fieldError('modelPath')}
                </label>
              </fieldset>

              {error && <p role="alert" className="error">{t(errorKey(error))}</p>}
              {notice && <p role="status" className="notice">{t(notice)}</p>}

              {canEdit && (
                <div className="actions">
                  <button type="submit" disabled={busy}>{t('characters.save')}</button>
                  {editing.mode === 'edit' && editing.status !== 'active' && (
                    <button
                      type="button"
                      disabled={busy || !canActivateCharacter({ nameFr: editing.input.nameFr, nameEn: editing.input.nameEn, imagePath: editing.input.imagePath })}
                      onClick={() => void run(() => catalog.setStatus(editing.input.key, 'active'), 'characters.activated')}
                    >
                      {t('characters.activate')}
                    </button>
                  )}
                  {editing.mode === 'edit' && editing.status === 'active' && (
                    <button type="button" className="danger" disabled={busy} onClick={() => void run(() => catalog.setStatus(editing.input.key, 'inactive'), 'characters.deactivated')}>
                      {t('characters.deactivate')}
                    </button>
                  )}
                  <button type="button" className="secondary" onClick={() => setEditing(null)}>{t('characters.close')}</button>
                </div>
              )}
              {canEdit && editing.mode === 'edit' && editing.status !== 'active' && <p className="muted">{t('characters.activateHelp')}</p>}
              {!canEdit && <button type="button" className="secondary" onClick={() => setEditing(null)}>{t('characters.close')}</button>}
            </form>
            <aside>
              <h3>{t('characters.preview')}</h3>
              <PlayerPreview catalog={catalog} input={editing.input} locale="fr" />
              <PlayerPreview catalog={catalog} input={editing.input} locale="en" />
            </aside>
          </div>
        </section>
      )}
    </main>
  );
}
