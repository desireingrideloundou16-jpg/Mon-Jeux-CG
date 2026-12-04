import { useState } from 'react';
import { SOURCE_KINDS, SOURCE_TOPICS, type SourceKind, type SourceTopic } from '@jcc/shared';
import { useT, type AdminMessageKey } from '../i18n';
import type { SourceRecord } from '../geography/repository';
import { destinationErrorCode, type DestinationAdmin, type DestinationDetail } from './admin';
import { errorKey, type DestinationRefs } from './ui';

/** Sources documentaires d'une destination : liées par partie de la fiche (S6). */
export function SourcesPanel({
  admin,
  detail,
  refs,
  canEdit,
  onChanged,
  onSourceCreated,
}: {
  admin: DestinationAdmin;
  detail: DestinationDetail;
  refs: DestinationRefs;
  canEdit: boolean;
  onChanged: () => Promise<void>;
  onSourceCreated: (s: SourceRecord) => void;
}) {
  const t = useT();
  const id = detail.destination.id;
  const [sourceId, setSourceId] = useState('');
  const [topic, setTopic] = useState<SourceTopic>('general');
  const [fresh, setFresh] = useState<{ kind: SourceKind; title: string; url: string }>({ kind: 'book', title: '', url: '' });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>, ok: AdminMessageKey) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(ok);
    } catch (e) {
      setError(destinationErrorCode(e));
    } finally {
      setBusy(false);
    }
  }
  const title = (sid: string) => refs.sources.find((s) => s.id === sid)?.title ?? sid;

  return (
    <section aria-labelledby="dest-sources-title">
      <h3 id="dest-sources-title">{t('destinations.section.sources')}</h3>
      {detail.sources.length === 0 ? (
        <p className="muted">{t('destinations.sources.empty')}</p>
      ) : (
        <ul className="link-list">
          {detail.sources.map((s) => (
            <li key={`${s.sourceId}:${s.topic}`}>
              <span>{title(s.sourceId)} — <em>{t(`destinations.topic.${s.topic}`)}</em></span>
              {canEdit && (
                <button type="button" className="secondary small" disabled={busy}
                  onClick={() => void run(async () => { await admin.unlinkSource(id, s.sourceId, s.topic); await onChanged(); }, 'destinations.sources.unlinked')}>
                  {t('destinations.sources.unlink')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <>
          <div className="source-link-row">
            <label>
              {t('destinations.sources.source')}
              <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                <option value="">{t('destinations.field.choose')}</option>
                {refs.sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </label>
            <label>
              {t('destinations.sources.topic')}
              <select value={topic} onChange={(e) => setTopic(e.target.value as SourceTopic)}>
                {SOURCE_TOPICS.map((x) => <option key={x} value={x}>{t(`destinations.topic.${x}`)}</option>)}
              </select>
            </label>
            <button type="button" disabled={busy || !sourceId}
              onClick={() => void run(async () => { await admin.linkSource(id, sourceId, topic); setSourceId(''); await onChanged(); }, 'destinations.sources.linked')}>
              {t('destinations.sources.link')}
            </button>
          </div>
          <details>
            <summary>{t('destinations.sources.new')}</summary>
            <div className="two">
              <label>
                {t('destinations.sources.title')}
                <input value={fresh.title} maxLength={300} onChange={(e) => setFresh({ ...fresh, title: e.target.value })} />
              </label>
              <label>
                {t('destinations.sources.url')}
                <input type="url" value={fresh.url} maxLength={500} onChange={(e) => setFresh({ ...fresh, url: e.target.value })} />
              </label>
              <label>
                {t('destinations.sources.kind')}
                <select value={fresh.kind} onChange={(e) => setFresh({ ...fresh, kind: e.target.value as SourceKind })}>
                  {SOURCE_KINDS.map((k) => <option key={k} value={k}>{t(`destinations.sourceKind.${k}`)}</option>)}
                </select>
              </label>
            </div>
            <button type="button" className="secondary" disabled={busy || !fresh.title.trim()}
              onClick={() => void run(async () => {
                const s = await admin.createSource({ kind: fresh.kind, title: fresh.title.trim(), url: fresh.url.trim() || null });
                onSourceCreated(s);
                setSourceId(s.id);
                setFresh({ ...fresh, title: '', url: '' });
              }, 'destinations.sources.created')}>
              {t('destinations.sources.create')}
            </button>
          </details>
        </>
      )}
      {error && <p role="alert" className="error">{t(errorKey(error))}</p>}
      {notice && <p role="status" className="notice">{t(notice)}</p>}
    </section>
  );
}
