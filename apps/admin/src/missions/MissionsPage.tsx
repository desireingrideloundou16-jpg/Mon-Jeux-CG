import { useCallback, useContext, useEffect, useState, type FormEvent } from 'react';
import { roleAtLeast } from '@jcc/shared';
import { useAuth } from '../auth/AuthContext';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import {
  MISSION_METRICS,
  MISSION_PERIODS,
  missionAdminErrorCode,
  type EconomyStatus,
  type MissionInput,
  type MissionMetric,
  type MissionPeriod,
  type MissionRecord,
} from './admin';

const ITEMS = ['fifty_fifty', 'hint'] as const;
interface Draft {
  id: string | null;
  period: MissionPeriod;
  metric: MissionMetric;
  target: string;
  titleFr: string;
  titleEn: string;
  rewardXp: string;
  rewardCoins: string;
  items: Record<(typeof ITEMS)[number], string>;
  isActive: boolean;
  startsAt: string;
  endsAt: string;
}
const EMPTY: Draft = {
  id: null, period: 'daily', metric: 'correct_answers', target: '', titleFr: '', titleEn: '', rewardXp: '0', rewardCoins: '0',
  items: { fifty_fifty: '0', hint: '0' }, isActive: false, startsAt: '', endsAt: '',
};

/** « 2026-12-05T08:00:00Z » → valeur d'un champ datetime-local (heure de l'appareil). */
function toLocalInput(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const isInt = (s: string, min: number, max: number) => /^\d+$/.test(s.trim()) && Number(s) >= min && Number(s) <= max;

/**
 * Section « Missions » : missions quotidiennes et hebdomadaires proposées aux joueurs.
 * Modérateur : consultation. Administrateur : création, modification, activation.
 * La progression est calculée par le serveur depuis les parties ; aucune suppression (une
 * mission se désactive). Une mission créée est INACTIVE par défaut.
 * Les barèmes (fuseau, récompenses quotidiennes, prix) sont affichés en lecture seule : ils se
 * décident hors de l'interface (§21) et restent désactivés tant qu'ils ne sont pas définis.
 */
export function MissionsPage() {
  const t = useT();
  const tf = (key: AdminMessageKey, p: Record<string, string | number>) => t(key).replace(/\{(\w+)\}/g, (m, n: string) => (n in p ? String(p[n]) : m));
  const { locale } = useContext(LocaleContext);
  const { adapter, session } = useAuth();
  const api = adapter.missions;
  const canEdit = roleAtLeast(session?.role ?? null, 'admin');
  const [rows, setRows] = useState<MissionRecord[]>([]);
  const [status, setStatus] = useState<EconomyStatus | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await api.list());
    } catch (e) {
      setError(missionAdminErrorCode(e));
    }
  }, [api]);
  useEffect(() => {
    void load();
    api.status().then(setStatus, () => setStatus(null));
  }, [api, load]);

  const title = (m: { titleFr: string; titleEn: string }) => (locale === 'fr' ? m.titleFr : m.titleEn);
  const itemName = (k: string) => (k === 'fifty_fifty' || k === 'hint' ? t(`missions.item.${k}`) : k);
  const reward = (r: { rewardXp?: number; rewardCoins?: number; rewardItems?: Record<string, number>; xp?: number; coins?: number; items?: Record<string, number> }) => {
    const parts: string[] = [];
    const coins = r.rewardCoins ?? r.coins ?? 0;
    const xp = r.rewardXp ?? r.xp ?? 0;
    if (coins) parts.push(`${coins} Quiz Coins`);
    if (xp) parts.push(`${xp} XP`);
    for (const [k, n] of Object.entries(r.rewardItems ?? r.items ?? {})) if (n > 0) parts.push(`${n} × ${itemName(k)}`);
    return parts.length ? parts.join(', ') : t('missions.reward.none');
  };
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }) : '—');

  const set = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const edit = (m: MissionRecord) => {
    setError(null);
    setNotice(null);
    setDraft({
      id: m.id, period: m.period, metric: m.metric, target: String(m.target), titleFr: m.titleFr, titleEn: m.titleEn,
      rewardXp: String(m.rewardXp), rewardCoins: String(m.rewardCoins),
      items: { fifty_fifty: String(m.rewardItems.fifty_fifty ?? 0), hint: String(m.rewardItems.hint ?? 0) },
      isActive: m.isActive, startsAt: toLocalInput(m.startsAt), endsAt: toLocalInput(m.endsAt),
    });
  };

  const problems = (d: Draft) => {
    const p: AdminMessageKey[] = [];
    if (!isInt(d.target, 1, 1000)) p.push('missions.check.target');
    if (!d.titleFr.trim() || !d.titleEn.trim() || d.titleFr.length > 120 || d.titleEn.length > 120) p.push('missions.check.titles');
    if (!isInt(d.rewardXp, 0, 100000) || !isInt(d.rewardCoins, 0, 100000)) p.push('missions.check.amounts');
    if (ITEMS.some((k) => !isInt(d.items[k], 0, 100))) p.push('missions.check.items');
    if (d.startsAt && d.endsAt && new Date(d.endsAt) <= new Date(d.startsAt)) p.push('missions.check.window');
    return p;
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft || problems(draft).length) return;
    const input: MissionInput = {
      period: draft.period,
      metric: draft.metric,
      target: Number(draft.target),
      titleFr: draft.titleFr.trim(),
      titleEn: draft.titleEn.trim(),
      rewardXp: Number(draft.rewardXp),
      rewardCoins: Number(draft.rewardCoins),
      rewardItems: Object.fromEntries(ITEMS.map((k) => [k, Number(draft.items[k])])),
      isActive: draft.isActive,
      startsAt: draft.startsAt ? new Date(draft.startsAt).toISOString() : null,
      endsAt: draft.endsAt ? new Date(draft.endsAt).toISOString() : null,
    };
    setBusy(true);
    setError(null);
    try {
      await api.save(input, draft.id);
      setDraft(null);
      setNotice('missions.saved');
      await load();
    } catch (err) {
      setError(missionAdminErrorCode(err));
    } finally {
      setBusy(false);
    }
  }

  const statusCard = (
    <section className="card" aria-labelledby="eco-status-title">
      <h2 id="eco-status-title">{t('missions.status.title')}</h2>
      <p className="muted">{t('missions.status.intro')}</p>
      {!status ? (
        <p className="muted">{t('missions.status.unavailable')}</p>
      ) : (
        <ul className="checklist">
          <li>{status.timezone ? tf('missions.status.calendar', { tz: status.timezone }) : t('missions.status.calendarOff')}</li>
          <li>
            {status.dailyRewards.length
              ? tf('missions.status.daily', { list: status.dailyRewards.map((r) => reward(r)).join(' · ') })
              : t('missions.status.dailyOff')}
          </li>
          <li>
            {status.lifePrice || Object.values(status.itemPrices).some((v) => v)
              ? tf('missions.status.shop', {
                  list: [
                    status.lifePrice ? `${t('missions.status.life')} : ${status.lifePrice}` : null,
                    ...Object.entries(status.itemPrices).filter(([, v]) => v).map(([k, v]) => `${itemName(k)} : ${v}`),
                  ].filter(Boolean).join(' · '),
                })
              : t('missions.status.shopOff')}
          </li>
          <li>
            {status.levelThresholds.length
              ? tf('missions.status.levels', { n: status.levelThresholds.length, xp: status.levelThresholds[status.levelThresholds.length - 1]! })
              : t('missions.status.levelsOff')}
          </li>
          <li>
            {status.levelRewards.length
              ? tf('missions.status.levelRewards', {
                  list: status.levelRewards
                    .map((r) => `${r.level} : ${[locale === 'fr' ? r.titleFr : r.titleEn, reward({ coins: r.coins, items: r.items })].filter(Boolean).join(' — ')}`)
                    .join(' · '),
                })
              : t('missions.status.levelRewardsOff')}
          </li>
          <li>
            {status.levelTitles.length
              ? tf('missions.status.titles', { list: status.levelTitles.map((x) => `${x.level} : ${(locale === 'fr' ? x.fr : x.en) ?? '—'}`).join(' · ') })
              : t('missions.status.titlesOff')}
          </li>
          <li>
            {status.streakMilestones.length
              ? tf('missions.status.streak', {
                  list: status.streakMilestones
                    .map((m) => `${tf('missions.status.streakDay', { n: m.day })} : ${[m.xp || m.coins || Object.values(m.items).some(Boolean) ? reward({ xp: m.xp, coins: m.coins, items: m.items }) : null, m.badge, m.cards ? tf('missions.status.cards', { n: m.cards }) : null].filter(Boolean).join(' + ')}`)
                    .join(' · '),
                })
              : t('missions.status.streakOff')}
          </li>
        </ul>
      )}
    </section>
  );

  const d = draft;
  const issues = d ? problems(d) : [];
  return (
    <main className="card wide">
      <div className="title-row">
        <h1>{t('missions.title')}</h1>
        {canEdit && (
          <button type="button" onClick={() => { setError(null); setNotice(null); setDraft({ ...EMPTY, items: { ...EMPTY.items } }); }}>
            {t('missions.add')}
          </button>
        )}
      </div>
      <p className="muted">{t('missions.intro')}</p>
      {!canEdit && <p className="notice">{t('missions.readOnly')}</p>}
      {notice && <p className="notice" role="status">{t(notice)}</p>}
      {error && !d && <p className="form-error" role="alert">{t(`missions.error.${error}` as AdminMessageKey)}</p>}
      {statusCard}
      <section className="card" aria-labelledby="missions-list-title">
        <h2 id="missions-list-title">{tf('missions.list', { n: rows.length })}</h2>
        <div className="table-scroll"><table className="table">
          <thead>
            <tr>
              <th>{t('missions.col.title')}</th>
              <th>{t('missions.col.period')}</th>
              <th>{t('missions.col.goal')}</th>
              <th>{t('missions.col.reward')}</th>
              <th>{t('missions.col.window')}</th>
              <th>{t('missions.col.state')}</th>
              <th>{t('missions.col.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} className={m.isActive ? '' : 'muted'}>
                <td>{title(m)}</td>
                <td>{t(`missions.period.${m.period}`)}</td>
                <td>{m.target} × {t(`missions.metric.${m.metric}`)}</td>
                <td>{reward(m)}</td>
                <td>{m.startsAt || m.endsAt ? `${when(m.startsAt)} → ${when(m.endsAt)}` : t('missions.window.always')}</td>
                <td>{t(m.isActive ? 'missions.active' : 'missions.inactive')}</td>
                <td>
                  {canEdit && (
                    <button type="button" className="link" onClick={() => edit(m)} aria-label={`${t('missions.edit')} ${title(m)}`}>
                      {t('missions.edit')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {!rows.length && <p className="muted">{t('missions.empty')}</p>}
      </section>

      {d && (
        <form onSubmit={submit} className="card form-grid" aria-label={t(d.id ? 'missions.editTitle' : 'missions.createTitle')}>
          <h2>{t(d.id ? 'missions.editTitle' : 'missions.createTitle')}</h2>
          <label>
            {t('missions.field.period')}
            <select value={d.period} onChange={(e) => set({ period: e.target.value as MissionPeriod })}>
              {MISSION_PERIODS.map((p) => <option key={p} value={p}>{t(`missions.period.${p}`)}</option>)}
            </select>
          </label>
          <label>
            {t('missions.field.metric')}
            <select value={d.metric} onChange={(e) => set({ metric: e.target.value as MissionMetric })}>
              {MISSION_METRICS.map((m) => <option key={m} value={m}>{t(`missions.metric.${m}`)}</option>)}
            </select>
          </label>
          <label>
            {t('missions.field.target')}
            <input inputMode="numeric" value={d.target} onChange={(e) => set({ target: e.target.value })} />
          </label>
          <label>
            {t('missions.field.titleFr')}
            <input value={d.titleFr} maxLength={120} onChange={(e) => set({ titleFr: e.target.value })} />
          </label>
          <label>
            {t('missions.field.titleEn')}
            <input value={d.titleEn} maxLength={120} onChange={(e) => set({ titleEn: e.target.value })} />
          </label>
          <label>
            {t('missions.field.coins')}
            <input inputMode="numeric" value={d.rewardCoins} onChange={(e) => set({ rewardCoins: e.target.value })} />
          </label>
          <label>
            {t('missions.field.xp')}
            <input inputMode="numeric" value={d.rewardXp} onChange={(e) => set({ rewardXp: e.target.value })} />
          </label>
          {ITEMS.map((k) => (
            <label key={k}>
              {tf('missions.field.item', { name: itemName(k) })}
              <input inputMode="numeric" value={d.items[k]} onChange={(e) => set({ items: { ...d.items, [k]: e.target.value } })} />
            </label>
          ))}
          <label>
            {t('missions.field.startsAt')}
            <input type="datetime-local" value={d.startsAt} onChange={(e) => set({ startsAt: e.target.value })} />
          </label>
          <label>
            {t('missions.field.endsAt')}
            <input type="datetime-local" value={d.endsAt} onChange={(e) => set({ endsAt: e.target.value })} />
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={d.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
            {t('missions.field.active')}
          </label>
          <p className="muted">{t('missions.valuesNote')}</p>
          {issues.length > 0 && <ul className="checklist">{issues.map((i) => <li key={i}>{t(i)}</li>)}</ul>}
          {error && <p className="form-error" role="alert">{t(`missions.error.${error}` as AdminMessageKey)}</p>}
          <div className="actions">
            <button type="submit" disabled={busy || issues.length > 0}>{t('missions.save')}</button>
            <button type="button" className="secondary" onClick={() => setDraft(null)}>{t('missions.cancel')}</button>
          </div>
        </form>
      )}
    </main>
  );
}
