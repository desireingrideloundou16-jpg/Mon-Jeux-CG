import { useCallback, useState, type ChangeEvent } from 'react';
import { DESTINATION_PHOTO_TYPES, GEO_LIMITS, photoPublicationIssues, type DestinationPhoto, type PhotoInput } from '@jcc/shared';
import { useT, type AdminMessageKey } from '../i18n';
import { useMediaUrl } from '../useMediaUrl';
import { destinationErrorCode, photoToInput, type DestinationAdmin, type DestinationDetail } from './admin';
import { StatusBadge, errorKey, type DestinationRefs } from './ui';

/** Une photographie : métadonnées, droits, publication. Téléversée ≠ publiable. */
function PhotoCard({
  admin,
  photo,
  refs,
  canEdit,
  onChanged,
}: {
  admin: DestinationAdmin;
  photo: DestinationPhoto;
  refs: DestinationRefs;
  canEdit: boolean;
  onChanged: () => Promise<void>;
}) {
  const t = useT();
  const [input, setInput] = useState<PhotoInput>(() => photoToInput(photo));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(input) !== JSON.stringify(photoToInput(photo));
  const issues = photoPublicationIssues(input);
  const visualUrl = useCallback((p: string) => admin.visualUrl(p), [admin]);
  const url = useMediaUrl(visualUrl, photo.storagePath);
  const text = (k: 'altFr' | 'altEn' | 'captionFr' | 'captionEn' | 'credit' | 'license', label: AdminMessageKey, max: number) => (
    <label>
      {t(label)}
      <input value={input[k] ?? ''} maxLength={max} onChange={(e) => setInput({ ...input, [k]: e.target.value })} />
    </label>
  );

  async function run(fn: () => Promise<unknown>, ok: AdminMessageKey) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(ok);
      await onChanged();
    } catch (e) {
      setError(destinationErrorCode(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="photo-card" aria-label={photo.storagePath}>
      <div className="photo-head">
        {url ? <img src={url} alt={photo.altFr ?? ''} className="photo-thumb" /> : <div className="photo-thumb placeholder">{t('destinations.photos.noPreview')}</div>}
        <div>
          <code>{photo.storagePath}</code>
          <div className="badges">
            <StatusBadge status={photo.status} />{' '}
            <span className={photo.rightsVerified ? 'badge badge-ok' : 'badge badge-warn'}>
              {t(photo.rightsVerified ? 'destinations.photos.verified' : 'destinations.photos.pending')}
            </span>
            {photo.isCover && <> <span className="badge badge-d-published">{t('destinations.photos.cover')}</span></>}
          </div>
        </div>
      </div>
      <fieldset disabled={!canEdit || busy}>
        <div className="two">{text('altFr', 'destinations.photos.altFr', GEO_LIMITS.photoAlt)}{text('altEn', 'destinations.photos.altEn', GEO_LIMITS.photoAlt)}</div>
        <div className="two">{text('captionFr', 'destinations.photos.captionFr', GEO_LIMITS.photoCaption)}{text('captionEn', 'destinations.photos.captionEn', GEO_LIMITS.photoCaption)}</div>
        <div className="two">{text('credit', 'destinations.photos.credit', 200)}{text('license', 'destinations.photos.license', 100)}</div>
        <div className="two">
          <label>
            {t('destinations.photos.source')}
            <select value={input.sourceId ?? ''} onChange={(e) => setInput({ ...input, sourceId: e.target.value || null })}>
              <option value="">{t('destinations.none')}</option>
              {refs.sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </label>
          <label>
            {t('destinations.photos.order')}
            <input type="number" min={0} max={GEO_LIMITS.sortOrderMax} value={input.sortOrder}
              onChange={(e) => setInput({ ...input, sortOrder: Number(e.target.value) || 0 })} />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={input.rightsVerified} onChange={(e) => setInput({ ...input, rightsVerified: e.target.checked })} />
          {t('destinations.photos.rights')}
        </label>
        <label className="check">
          <input type="checkbox" checked={input.isCover} onChange={(e) => setInput({ ...input, isCover: e.target.checked })} />
          {t('destinations.photos.cover')}
        </label>
      </fieldset>
      {issues.length > 0 && (
        <ul className="issues-inline">{issues.map((i) => <li key={i}>{t(errorKey(i))}</li>)}</ul>
      )}
      {error && <p role="alert" className="error">{t(errorKey(error))}</p>}
      {notice && <p role="status" className="notice">{t(notice)}</p>}
      {canEdit && (
        <div className="actions">
          <button type="button" disabled={busy || !dirty} onClick={() => void run(() => admin.updatePhoto(photo.id, input), 'destinations.photos.saved')}>
            {t('destinations.photos.save')}
          </button>
          {photo.status !== 'published' ? (
            <button type="button" disabled={busy || dirty || issues.length > 0} onClick={() => void run(() => admin.setPhotoStatus(photo.id, 'published'), 'destinations.statusChanged')}>
              {t('destinations.photos.publish')}
            </button>
          ) : (
            <button type="button" className="danger" disabled={busy} onClick={() => void run(() => admin.setPhotoStatus(photo.id, 'unpublished'), 'destinations.statusChanged')}>
              {t('destinations.photos.unpublish')}
            </button>
          )}
          {photo.status !== 'published' && (
            <button type="button" className="danger" disabled={busy}
              onClick={() => window.confirm(t('destinations.photos.confirmDelete')) && void run(() => admin.deletePhoto(photo.id), 'destinations.photos.deleted')}>
              {t('destinations.photos.delete')}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export function PhotosPanel({
  admin,
  detail,
  refs,
  canEdit,
  onChanged,
}: {
  admin: DestinationAdmin;
  detail: DestinationDetail;
  refs: DestinationRefs;
  canEdit: boolean;
  onChanged: () => Promise<void>;
}) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await admin.addPhoto(detail.destination.id, detail.destination.slug, file);
      setNotice('destinations.photos.added');
      await onChanged();
    } catch (err) {
      setError(destinationErrorCode(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="dest-photos-title">
      <h3 id="dest-photos-title">{t('destinations.section.photos')}</h3>
      {canEdit && (
        <label>
          {t('destinations.photos.add')}
          <input type="file" accept={Object.keys(DESTINATION_PHOTO_TYPES).join(',')} disabled={busy} onChange={(e) => void upload(e)} aria-describedby="photo-help" />
          <small id="photo-help" className="muted">{t('destinations.photos.help')}</small>
        </label>
      )}
      {error && <p role="alert" className="error">{t(errorKey(error))}</p>}
      {notice && <p role="status" className="notice">{t(notice)}</p>}
      {detail.photos.length === 0 ? (
        <p className="muted">{t('destinations.photos.empty')}</p>
      ) : (
        <ul className="photo-list">
          {detail.photos.map((p) => (
            <PhotoCard key={`${p.id}:${p.status}:${p.isCover}`} admin={admin} photo={p} refs={refs} canEdit={canEdit} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </section>
  );
}
