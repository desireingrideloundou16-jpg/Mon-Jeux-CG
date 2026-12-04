import { useCallback, useContext, useEffect, useState } from 'react';
import { GEO_LIMITS, groupMainPath, mainPathIssues, type MainPathEntry } from '@jcc/shared';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import { destinationErrorCode, type DestinationAdmin } from './admin';
import { StatusBadge, errorKey, pick } from './ui';

/** Ligne éditable : étape (vide = hors parcours) et ordre dans l'étape. */
function PathRow({ entry, canEdit, onSave }: { entry: MainPathEntry; canEdit: boolean; onSave: (stage: number | null, order: number) => Promise<boolean> }) {
  const t = useT();
  const { locale } = useContext(LocaleContext);
  const [stage, setStage] = useState(String(entry.main_path_stage));
  const [order, setOrder] = useState(String(entry.sort_order));
  const stageOk = stage.trim() === '' || (/^\d+$/.test(stage.trim()) && Number(stage) >= 1 && Number(stage) <= GEO_LIMITS.mainPathStageMax);
  const orderOk = /^\d+$/.test(order.trim()) && Number(order) <= GEO_LIMITS.sortOrderMax;
  const changed = stage !== String(entry.main_path_stage) || order !== String(entry.sort_order);
  const name = pick(locale, entry.name_fr, entry.name_en) || entry.slug;
  return (
    <li className="path-row">
      <span>
        <strong>{name}</strong> <span className="muted">{entry.region_code}</span> <StatusBadge status={entry.status} />
      </span>
      {canEdit && (
        <span className="path-inputs">
          <label>
            {t('destinations.stage')}
            <input inputMode="numeric" value={stage} size={4} onChange={(e) => setStage(e.target.value)} aria-label={`${t('destinations.stage')} — ${name}`} />
          </label>
          <label>
            {t('destinations.photos.order')}
            <input inputMode="numeric" value={order} size={4} onChange={(e) => setOrder(e.target.value)} aria-label={`${t('destinations.photos.order')} — ${name}`} />
          </label>
          <button type="button" className="secondary small" disabled={!changed || !stageOk || !orderOk}
            onClick={() => void onSave(stage.trim() === '' ? null : Number(stage), Number(order))}>
            {t('destinations.path.save')}
          </button>
        </span>
      )}
      {(!stageOk || !orderOk) && <small className="error">{t(errorKey(stageOk ? 'destination_invalid_sort_order' : 'destination_invalid_stage'))}</small>}
    </li>
  );
}

/**
 * Parcours principal : étapes, destinations au choix dans chaque étape, alertes de cohérence.
 * Le parcours n'est pas linéaire : plusieurs destinations par étape, choix libre du joueur.
 */
export function MainPathView({ admin, canEdit, onChanged }: { admin: DestinationAdmin; canEdit: boolean; onChanged: () => void }) {
  const t = useT();
  const [entries, setEntries] = useState<MainPathEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    try {
      setEntries(await admin.mainPath());
    } catch (e) {
      setError(destinationErrorCode(e));
    }
  }, [admin]);
  useEffect(() => {
    void load();
  }, [load]);

  async function save(id: string, stage: number | null, order: number) {
    setError(null);
    setNotice(null);
    try {
      await admin.setMainPath(id, stage, order);
      setNotice('destinations.path.saved');
      await load();
      setVersion((v) => v + 1);
      onChanged();
      return true;
    } catch (e) {
      setError(destinationErrorCode(e));
      return false;
    }
  }

  if (!entries) return error ? <p role="alert" className="error">{t(errorKey(error))}</p> : <p>{t('common.loading')}</p>;
  const issues = mainPathIssues(entries);
  const groups = groupMainPath(entries);

  return (
    <section aria-labelledby="main-path-title">
      <h2 id="main-path-title">{t('destinations.path.title')}</h2>
      <p className="muted">{t('destinations.path.intro')}</p>
      {error && <p role="alert" className="error">{t(errorKey(error))}</p>}
      {notice && <p role="status" className="notice">{t(notice)}</p>}
      {entries.length === 0 ? (
        <p className="muted">{t('destinations.path.empty')}</p>
      ) : (
        <>
          <div className={issues.length ? 'issues' : 'issues ok'}>
            {issues.length ? (
              <>
                <strong>{t('destinations.path.issues')}</strong>
                <ul>
                  {issues.map((i) => (
                    <li key={`${i.kind}-${i.stage}-${'sortOrder' in i ? i.sortOrder : ''}-${'slug' in i ? i.slug : ''}`}>
                      {t(`destinations.path.${i.kind}`)} {i.stage}{'slug' in i && <> — <code>{i.slug}</code></>}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <span>{t('destinations.path.ok')}</span>
            )}
          </div>
          <ol className="path-stages">
            {groups.map((g) => (
              <li key={g.stage}>
                <h3>
                  {t('destinations.stage')} {g.stage} <span className="muted">— {g.items.length} {t('destinations.path.choices')}</span>
                </h3>
                <ul>
                  {g.items.map((e) => (
                    <PathRow key={`${e.id}:${version}`} entry={e} canEdit={canEdit} onSave={(s, o) => save(e.id, s, o)} />
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
