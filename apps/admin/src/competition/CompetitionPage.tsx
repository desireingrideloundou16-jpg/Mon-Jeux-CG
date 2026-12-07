import { useCallback, useContext, useEffect, useState, type FormEvent } from 'react';
import { LEAGUES, REGION_CODES, SEASON_THEMES, TOURNAMENT_KINDS, roleAtLeast, type TournamentFormat, type TournamentKind, type TournamentReward, type TournamentStandings } from '@jcc/shared';
import { useAuth } from '../auth/AuthContext';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import type { QuestionCategory } from '../questions/bank';
import { competitionAdminErrorCode, type CompetitionStatus, type SeasonThemeRecord, type TournamentInput, type TournamentRecord } from './admin';

interface RewardDraft {
  from: string;
  to: string;
  coins: string;
  xp: string;
  hint: string;
  fifty: string;
}
interface Draft {
  id: string | null;
  started: boolean;
  kind: TournamentKind;
  nameFr: string;
  nameEn: string;
  descriptionFr: string;
  descriptionEn: string;
  regionCode: string;
  categoryKey: string;
  questionCount: string;
  startsAt: string;
  endsAt: string;
  maxParticipants: string;
  qualifierIds: string[];
  qualifiersPerTournament: string;
  regionTopN: string;
  rewards: RewardDraft[];
  isPublished: boolean;
  format: TournamentFormat;
  bracketSize: string;
  roundHours: string;
  edition: string;
  championBadge: string;
}
interface ThemeDraft {
  seasonNumber: string;
  theme: SeasonThemeRecord['theme'];
  categoryKey: string;
  nameFr: string;
  nameEn: string;
  descriptionFr: string;
  descriptionEn: string;
}
const EMPTY_THEME: ThemeDraft = { seasonNumber: '', theme: 'general', categoryKey: '', nameFr: '', nameEn: '', descriptionFr: '', descriptionEn: '' };
const BRACKET_SIZES = [2, 4, 8, 16, 32, 64];
const EMPTY: Draft = {
  id: null, started: false, kind: 'tournament', nameFr: '', nameEn: '', descriptionFr: '', descriptionEn: '', regionCode: '', categoryKey: '',
  questionCount: '', startsAt: '', endsAt: '', maxParticipants: '', qualifierIds: [], qualifiersPerTournament: '', regionTopN: '', rewards: [], isPublished: false,
  format: 'single', bracketSize: '', roundHours: '', edition: '', championBadge: '',
};
const isInt = (s: string, min: number, max: number) => /^\d+$/.test(s.trim()) && Number(s) >= min && Number(s) <= max;
const optInt = (s: string) => (s.trim() ? Number(s) : null);
function toLocalInput(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function problems(d: Draft): AdminMessageKey[] {
  const out: AdminMessageKey[] = [];
  if (d.nameFr.trim().length < 3 || d.nameEn.trim().length < 3) out.push('compet.problem.names');
  if (!isInt(d.questionCount, 1, 50)) out.push('compet.problem.questions');
  if (!d.startsAt || !d.endsAt) out.push('compet.problem.dates');
  else if (new Date(d.endsAt) <= new Date(d.startsAt)) out.push('compet.problem.order');
  if (d.maxParticipants.trim() && !isInt(d.maxParticipants, 1, 1_000_000)) out.push('compet.problem.capacity');
  if (d.kind === 'regional_championship' && !d.regionCode) out.push('compet.problem.region');
  if (d.kind === 'cup' && (!d.qualifierIds.length || !isInt(d.qualifiersPerTournament, 1, 10_000))) out.push('compet.problem.cup');
  if (d.kind === 'interregional' && !isInt(d.regionTopN, 1, 1000)) out.push('compet.problem.inter');
  if (d.format === 'knockout' && (!BRACKET_SIZES.includes(Number(d.bracketSize)) || !isInt(d.roundHours, 1, 720))) out.push('compet.problem.knockout');
  if (d.edition.trim() && !isInt(d.edition, 1, 1000)) out.push('compet.problem.edition');
  if (
    d.rewards.some(
      (r) => !isInt(r.from, 1, 100_000) || !isInt(r.to, 1, 100_000) || Number(r.to) < Number(r.from) ||
        [r.coins, r.xp, r.hint, r.fifty].some((v) => v.trim() !== '' && !isInt(v, 0, 1_000_000)),
    )
  )
    out.push('compet.problem.rewards');
  return out;
}

/**
 * Section « Compétition » : saisons et ligues (lecture seule, §21), tournois, championnats
 * régionaux, Coupe du Cameroun et compétitions interrégionales. Administrateur : création,
 * modification, publication (un tournoi commencé garde ses questions et son format).
 * Modérateur : consultation et classements.
 */
export function CompetitionPage() {
  const t = useT();
  const tf = (key: AdminMessageKey, p: Record<string, string | number>) => t(key).replace(/\{(\w+)\}/g, (m, n: string) => (n in p ? String(p[n]) : m));
  const { locale } = useContext(LocaleContext);
  const { adapter, session } = useAuth();
  const api = adapter.competition;
  const canEdit = roleAtLeast(session?.role ?? null, 'admin');
  const [rows, setRows] = useState<TournamentRecord[]>([]);
  const [status, setStatus] = useState<CompetitionStatus | null>(null);
  const [cats, setCats] = useState<QuestionCategory[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [standings, setStandings] = useState<{ id: string; data: TournamentStandings } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [trophies, setTrophies] = useState<{ key: string; nameFr: string; nameEn: string }[]>([]);
  const [theme, setTheme] = useState<ThemeDraft | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.list());
      setStatus(await api.status());
    } catch (e) {
      setError(competitionAdminErrorCode(e));
    }
  }, [api]);
  useEffect(() => {
    void load();
    adapter.questions.categories().then(setCats, () => setCats([]));
    adapter.extras.badges().then((b) => setTrophies(b.filter((x) => x.kind === 'trophy' && x.isActive)), () => setTrophies([]));
  }, [adapter, load]);

  const name = (r: { nameFr: string; nameEn: string }) => (locale === 'fr' ? r.nameFr : r.nameEn);
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const reward = (r: { xp?: number; coins?: number; items?: Record<string, number> }) =>
    [r.coins ? tf('compet.coins', { n: r.coins }) : null, r.xp ? tf('compet.xp', { n: r.xp }) : null,
      ...Object.entries(r.items ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} × ${k === 'hint' || k === 'fifty_fifty' ? t(`missions.item.${k}`) : k}`)]
      .filter(Boolean).join(', ') || t('compet.none');
  const rewardsText = (rs: TournamentReward[]) =>
    rs.length ? rs.map((r) => `${r.rank_from === r.rank_to ? r.rank_from : `${r.rank_from}–${r.rank_to}`} : ${reward(r)}`).join(' · ') : t('compet.none');

  function edit(r: TournamentRecord) {
    setError(null);
    setNotice(null);
    setDraft({
      id: r.id, started: r.started, kind: r.kind, nameFr: r.nameFr, nameEn: r.nameEn, descriptionFr: r.descriptionFr ?? '', descriptionEn: r.descriptionEn ?? '',
      regionCode: r.regionCode ?? '', categoryKey: r.categoryKey ?? '', questionCount: String(r.questionCount), startsAt: toLocalInput(r.startsAt), endsAt: toLocalInput(r.endsAt),
      maxParticipants: r.maxParticipants ? String(r.maxParticipants) : '', qualifierIds: r.qualifierIds, qualifiersPerTournament: r.qualifiersPerTournament ? String(r.qualifiersPerTournament) : '',
      regionTopN: r.regionTopN ? String(r.regionTopN) : '', isPublished: r.isPublished,
      format: r.format, bracketSize: r.bracketSize ? String(r.bracketSize) : '', roundHours: r.roundHours ? String(r.roundHours) : '',
      edition: r.edition ? String(r.edition) : '', championBadge: r.championBadge ?? '',
      rewards: r.rewards.map((x) => ({ from: String(x.rank_from), to: String(x.rank_to), coins: String(x.coins ?? ''), xp: String(x.xp ?? ''), hint: String(x.items?.hint ?? ''), fifty: String(x.items?.fifty_fifty ?? '') })),
    });
  }
  const set = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const setReward = (i: number, p: Partial<RewardDraft>) => setDraft((d) => (d ? { ...d, rewards: d.rewards.map((r, j) => (j === i ? { ...r, ...p } : r)) } : d));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft || problems(draft).length) return;
    const d = draft;
    const input: TournamentInput = {
      kind: d.kind, nameFr: d.nameFr, nameEn: d.nameEn, descriptionFr: d.descriptionFr || null, descriptionEn: d.descriptionEn || null,
      regionCode: d.regionCode || null, categoryKey: d.categoryKey || null, questionCount: Number(d.questionCount),
      startsAt: new Date(d.startsAt).toISOString(), endsAt: new Date(d.endsAt).toISOString(), maxParticipants: optInt(d.maxParticipants),
      qualifierIds: d.qualifierIds, qualifiersPerTournament: optInt(d.qualifiersPerTournament), regionTopN: optInt(d.regionTopN), isPublished: d.isPublished,
      format: d.format, bracketSize: d.format === 'knockout' ? optInt(d.bracketSize) : null, roundHours: d.format === 'knockout' ? optInt(d.roundHours) : null,
      edition: optInt(d.edition), championBadge: d.championBadge || null,
      rewards: d.rewards.map((r) => {
        const items: Record<string, number> = {};
        if (Number(r.hint) > 0) items.hint = Number(r.hint);
        if (Number(r.fifty) > 0) items.fifty_fifty = Number(r.fifty);
        return { rank_from: Number(r.from), rank_to: Number(r.to), coins: Number(r.coins) || 0, xp: Number(r.xp) || 0, items };
      }),
    };
    setBusy(true);
    setError(null);
    try {
      await api.save(input, d.id);
      setDraft(null);
      setNotice('compet.saved');
      await load();
    } catch (err) {
      setError(competitionAdminErrorCode(err));
    } finally {
      setBusy(false);
    }
  }

  const themeIssues = (th: ThemeDraft): AdminMessageKey[] => [
    ...(!isInt(th.seasonNumber, 1, 100_000) ? (['compet.theme.problem.number'] as const) : []),
    ...(th.nameFr.trim().length < 3 || th.nameEn.trim().length < 3 ? (['compet.problem.names'] as const) : []),
  ];
  async function submitTheme(e: FormEvent) {
    e.preventDefault();
    if (!theme || themeIssues(theme).length) return;
    setBusy(true);
    setError(null);
    try {
      await api.saveTheme({
        seasonNumber: Number(theme.seasonNumber), theme: theme.theme, categoryKey: theme.categoryKey || null, nameFr: theme.nameFr.trim(), nameEn: theme.nameEn.trim(),
        descriptionFr: theme.descriptionFr.trim() || null, descriptionEn: theme.descriptionEn.trim() || null,
      });
      setTheme(null);
      setNotice('compet.theme.saved');
      await load();
    } catch (err) {
      setError(competitionAdminErrorCode(err));
    } finally {
      setBusy(false);
    }
  }

  async function showStandings(id: string) {
    if (standings?.id === id) return setStandings(null);
    try {
      setStandings({ id, data: await api.standings(id) });
    } catch (err) {
      setError(competitionAdminErrorCode(err));
    }
  }

  const statusCard = (
    <section className="card" aria-labelledby="compet-status">
      <h2 id="compet-status">{t('compet.status.title')}</h2>
      <p className="muted">{t('compet.status.intro')}</p>
      {status ? (
        <ul className="checklist">
          <li>{status.seasonStart ? tf('compet.status.start', { date: when(status.seasonStart), days: status.lengthDays }) : tf('compet.status.startOff', { days: status.lengthDays })}</li>
          <li>{status.currentSeason ? tf('compet.status.current', { n: status.currentSeason.number, from: when(status.currentSeason.startsAt), to: when(status.currentSeason.endsAt) }) : t('compet.status.noSeason')}</li>
          <li>{tf('compet.status.closed', { n: status.closedSeasons })}</li>
          <li>
            {status.leaguesDefined
              ? tf('compet.status.leagues', { list: LEAGUES.map((l, i) => `${t(`compet.league.${l}`)} ≥ ${status.leagueThresholds[i]}`).join(' · ') })
              : t('compet.status.leaguesOff')}
          </li>
          <li>
            {Object.keys(status.leagueRewards).length
              ? tf('compet.status.rewards', { list: LEAGUES.filter((l) => status.leagueRewards[l]).map((l) => `${t(`compet.league.${l}`)} : ${reward(status.leagueRewards[l]!)}`).join(' · ') })
              : t('compet.status.rewardsOff')}
          </li>
          <li>
            {status.relegationDefined
              ? tf('compet.status.maintenance', { list: LEAGUES.slice(1).map((l, i) => `${t(`compet.league.${l}`)} ≥ ${status.maintenancePoints[i + 1]}`).join(' · ') })
              : t('compet.status.maintenanceOff')}
          </li>
          <li>
            {status.regional.topN !== null && status.regional.minPlayers !== null
              ? tf('compet.status.regional', { n: status.regional.topN, min: status.regional.minPlayers })
              : t('compet.status.regionalOff')}
          </li>
          <li>
            {status.liveDuel.enabled
              ? tf('compet.status.live', {
                  invite: status.liveDuel.inviteSeconds ?? 0, countdown: status.liveDuel.countdownSeconds ?? 0,
                  duration: status.liveDuel.maxDurationSeconds ?? 0, pct: Math.round(status.liveDuel.speedMaxRatio * 100),
                })
              : t('compet.status.liveOff')}
          </li>
          <li>
            {LEAGUES.some((l) => status.leagueCounts[l])
              ? tf('compet.status.leagueCounts', { list: LEAGUES.map((l) => `${t(`compet.league.${l}`)} : ${status.leagueCounts[l] ?? 0}`).join(' · ') })
              : t('compet.status.leagueCountsNone')}
          </li>
        </ul>
      ) : (
        <p className="muted">{t('compet.status.unavailable')}</p>
      )}
    </section>
  );

  const d = draft;
  const issues = d ? problems(d) : [];
  return (
    <main className="card wide">
      <div className="title-row">
        <h1>{t('compet.title')}</h1>
        {canEdit && (
          <button type="button" onClick={() => { setError(null); setNotice(null); setDraft({ ...EMPTY, rewards: [] }); }}>
            {t('compet.add')}
          </button>
        )}
      </div>
      <p className="muted">{t('compet.intro')}</p>
      {!canEdit && <p className="notice">{t('compet.readOnly')}</p>}
      {notice && <p className="notice" role="status">{t(notice)}</p>}
      {error && !d && <p className="form-error" role="alert">{t(`compet.error.${error}` as AdminMessageKey)}</p>}
      {statusCard}
      <section className="card" aria-labelledby="compet-themes">
        <div className="title-row">
          <h2 id="compet-themes">{t('compet.theme.title')}</h2>
          {canEdit && (
            <button type="button" className="secondary" onClick={() => { setError(null); setNotice(null); setTheme({ ...EMPTY_THEME, seasonNumber: status?.currentSeason ? String(status.currentSeason.number) : '' }); }}>
              {t('compet.theme.add')}
            </button>
          )}
        </div>
        <p className="muted">{t('compet.theme.intro')}</p>
        {status?.themes.length ? (
          <table className="table">
            <thead><tr><th>{t('compet.theme.season')}</th><th>{t('compet.theme.kind')}</th><th>{t('compet.col.name')}</th><th>{t('compet.field.category')}</th><th>{t('compet.col.actions')}</th></tr></thead>
            <tbody>
              {status.themes.map((th) => (
                <tr key={th.seasonNumber}>
                  <td>{th.seasonNumber}</td>
                  <td>{t(`compet.theme.${th.theme}` as AdminMessageKey)}</td>
                  <td>{locale === 'fr' ? th.nameFr : th.nameEn}</td>
                  <td>{th.categoryKey ?? t('compet.allCategories')}</td>
                  <td>
                    {canEdit && (
                      <button type="button" className="link" onClick={() => setTheme({
                        seasonNumber: String(th.seasonNumber), theme: th.theme, categoryKey: th.categoryKey ?? '', nameFr: th.nameFr, nameEn: th.nameEn,
                        descriptionFr: th.descriptionFr ?? '', descriptionEn: th.descriptionEn ?? '',
                      })}>{t('compet.edit')}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="muted">{t('compet.theme.none')}</p>}
        {theme && (
          <form onSubmit={submitTheme} className="form-grid" aria-label={t('compet.theme.form')}>
            <label>{t('compet.theme.season')}<input inputMode="numeric" value={theme.seasonNumber} onChange={(e) => setTheme({ ...theme, seasonNumber: e.target.value })} /></label>
            <label>
              {t('compet.theme.kind')}
              <select value={theme.theme} onChange={(e) => setTheme({ ...theme, theme: e.target.value as ThemeDraft['theme'] })}>
                {SEASON_THEMES.map((k) => <option key={k} value={k}>{t(`compet.theme.${k}` as AdminMessageKey)}</option>)}
              </select>
            </label>
            <label>
              {t('compet.field.category')}
              <select value={theme.categoryKey} onChange={(e) => setTheme({ ...theme, categoryKey: e.target.value })}>
                <option value="">{t('compet.allCategories')}</option>
                {cats.filter((c) => c.isActive).map((c) => <option key={c.key} value={c.key}>{locale === 'fr' ? c.nameFr : c.nameEn}</option>)}
              </select>
            </label>
            <label>{t('compet.field.nameFr')}<input value={theme.nameFr} maxLength={120} onChange={(e) => setTheme({ ...theme, nameFr: e.target.value })} /></label>
            <label>{t('compet.field.nameEn')}<input value={theme.nameEn} maxLength={120} onChange={(e) => setTheme({ ...theme, nameEn: e.target.value })} /></label>
            <label>{t('compet.field.descFr')}<textarea value={theme.descriptionFr} onChange={(e) => setTheme({ ...theme, descriptionFr: e.target.value })} /></label>
            <label>{t('compet.field.descEn')}<textarea value={theme.descriptionEn} onChange={(e) => setTheme({ ...theme, descriptionEn: e.target.value })} /></label>
            {themeIssues(theme).length > 0 && <ul className="checklist">{themeIssues(theme).map((i) => <li key={i}>{t(i)}</li>)}</ul>}
            {error && <p className="form-error" role="alert">{t(`compet.error.${error}` as AdminMessageKey)}</p>}
            <div className="actions">
              <button type="submit" disabled={busy || themeIssues(theme).length > 0}>{t('compet.theme.save')}</button>
              <button type="button" className="secondary" onClick={() => setTheme(null)}>{t('compet.cancel')}</button>
            </div>
          </form>
        )}
      </section>
      {status && (
        <section className="card" aria-labelledby="compet-titles">
          <h2 id="compet-titles">{t('compet.titles.title')}</h2>
          <p className="muted">{t('compet.titles.intro')}</p>
          <table className="table">
            <thead><tr><th>{t('compet.col.name')}</th><th>{t('compet.titles.criteria')}</th><th>{t('compet.titles.holders')}</th></tr></thead>
            <tbody>
              {status.titles.map((h) => {
                const rule = status.titleRules[h.key];
                const crit =
                  h.criterion === 'cup_champion'
                    ? t('compet.titles.cup')
                    : h.criterion === 'titles'
                      ? rule?.min_titles ? tf('compet.titles.titles', { n: rule.min_titles }) : t('compet.titles.pending')
                      : rule?.min_correct
                        ? tf('compet.titles.category', { cat: rule.category ?? '', n: rule.min_correct, pct: rule.min_accuracy ?? 0 })
                        : t('compet.titles.pending');
                return <tr key={h.key} data-title={h.key}><td>{h.nameFr}</td><td>{crit}</td><td>{h.holders}</td></tr>;
              })}
            </tbody>
          </table>
        </section>
      )}
      <section className="card" aria-labelledby="compet-list">
        <h2 id="compet-list">{tf('compet.list', { n: rows.length })}</h2>
        <table className="table">
          <thead>
            <tr>
              <th>{t('compet.col.name')}</th>
              <th>{t('compet.col.kind')}</th>
              <th>{t('compet.col.dates')}</th>
              <th>{t('compet.col.state')}</th>
              <th>{t('compet.col.activity')}</th>
              <th>{t('compet.col.rewards')}</th>
              <th>{t('compet.col.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const st = status?.tournaments[r.id];
              return (
                <tr key={r.id}>
                  <td>{name(r)}</td>
                  <td>
                    {t(`compet.kind.${r.kind}`)}{r.regionCode ? ` (${r.regionCode})` : ''}
                    {r.format === 'knockout' ? ` · ${tf('compet.knockoutShort', { n: r.bracketSize ?? 0 })}` : ''}
                    {r.edition ? ` · ${tf('compet.editionShort', { n: r.edition })}` : ''}
                  </td>
                  <td>{when(r.startsAt)} → {when(r.endsAt)}</td>
                  <td>{st ? t(`compet.state.${st.state}`) : '—'}</td>
                  <td>
                    {st ? tf('compet.activity', { joined: st.participants, played: st.played }) : '—'}
                    {st?.matches ? ` · ${tf('compet.matchesDone', { done: st.matchesDone, n: st.matches })}` : ''}
                  </td>
                  <td>{rewardsText(r.rewards)}</td>
                  <td>
                    {canEdit && !r.closedAt && (
                      <button type="button" className="link" onClick={() => edit(r)} aria-label={`${t('compet.edit')} ${name(r)}`}>{t('compet.edit')}</button>
                    )}{' '}
                    <button type="button" className="link" onClick={() => void showStandings(r.id)} aria-label={`${t('compet.standings')} ${name(r)}`}>{t('compet.standings')}</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p className="muted">{t('compet.empty')}</p>}
      </section>

      {standings && (
        <section className="card" aria-labelledby="compet-standings">
          <h2 id="compet-standings">{tf('compet.standingsOf', { name: locale === 'fr' ? standings.data.tournament.name.fr ?? '' : standings.data.tournament.name.en ?? '' })}</h2>
          {standings.data.entries.length ? (
            <table className="table">
              <thead><tr><th>#</th><th>{t('compet.col.player')}</th><th>{t('compet.col.region')}</th><th>{t('compet.col.score')}</th></tr></thead>
              <tbody>{standings.data.entries.map((e) => <tr key={e.pseudonym}><td>{e.rank ?? '—'}</td><td>{e.pseudonym}</td><td>{e.region_code}</td><td>{e.score} ({e.correct})</td></tr>)}</tbody>
            </table>
          ) : <p className="muted">{t('compet.noResult')}</p>}
          {standings.data.matches?.length ? (
            <table className="table" aria-label={t('compet.bracket')}>
              <thead><tr><th>{t('compet.col.round')}</th><th>{t('compet.col.player')}</th><th>{t('compet.col.player')}</th><th>{t('compet.col.winner')}</th></tr></thead>
              <tbody>
                {standings.data.matches.map((m) => (
                  <tr key={m.id}>
                    <td>{m.round}</td>
                    <td>{m.a ?? '—'}{m.score_a !== null && m.score_a !== undefined ? ` (${m.score_a})` : ''}</td>
                    <td>{m.b ?? '—'}{m.score_b !== null && m.score_b !== undefined ? ` (${m.score_b})` : ''}</td>
                    <td>{m.winner ?? '—'}{m.decided_by && m.decided_by !== 'score' ? ` (${t(`compet.decided.${m.decided_by}` as AdminMessageKey)})` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {standings.data.regions?.length ? (
            <table className="table">
              <thead><tr><th>#</th><th>{t('compet.col.region')}</th><th>{t('compet.col.score')}</th></tr></thead>
              <tbody>{standings.data.regions.map((r) => <tr key={r.region_code}><td>{r.rank}</td><td>{r.region_code}</td><td>{r.points}</td></tr>)}</tbody>
            </table>
          ) : null}
        </section>
      )}

      {d && (
        <form onSubmit={submit} className="card form-grid" aria-label={t(d.id ? 'compet.editTitle' : 'compet.createTitle')}>
          <h2>{t(d.id ? 'compet.editTitle' : 'compet.createTitle')}</h2>
          {d.started && <p className="notice">{t('compet.startedNote')}</p>}
          <label>
            {t('compet.field.kind')}
            <select value={d.kind} disabled={d.started} onChange={(e) => set({ kind: e.target.value as TournamentKind })}>
              {TOURNAMENT_KINDS.map((k) => <option key={k} value={k}>{t(`compet.kind.${k}`)}</option>)}
            </select>
          </label>
          <label>{t('compet.field.nameFr')}<input value={d.nameFr} maxLength={120} onChange={(e) => set({ nameFr: e.target.value })} /></label>
          <label>{t('compet.field.nameEn')}<input value={d.nameEn} maxLength={120} onChange={(e) => set({ nameEn: e.target.value })} /></label>
          <label>{t('compet.field.descFr')}<textarea value={d.descriptionFr} onChange={(e) => set({ descriptionFr: e.target.value })} /></label>
          <label>{t('compet.field.descEn')}<textarea value={d.descriptionEn} onChange={(e) => set({ descriptionEn: e.target.value })} /></label>
          {d.kind === 'regional_championship' && (
            <label>
              {t('compet.field.region')}
              <select value={d.regionCode} onChange={(e) => set({ regionCode: e.target.value })}>
                <option value="">—</option>
                {REGION_CODES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
          )}
          <label>
            {t('compet.field.category')}
            <select value={d.categoryKey} disabled={d.started} onChange={(e) => set({ categoryKey: e.target.value })}>
              <option value="">{t('compet.allCategories')}</option>
              {cats.filter((c) => c.isActive).map((c) => <option key={c.key} value={c.key}>{locale === 'fr' ? c.nameFr : c.nameEn}</option>)}
            </select>
          </label>
          <label>{t('compet.field.questions')}<input inputMode="numeric" value={d.questionCount} disabled={d.started} onChange={(e) => set({ questionCount: e.target.value })} /></label>
          <label>
            {t('compet.field.format')}
            <select value={d.format} disabled={d.started} onChange={(e) => set({ format: e.target.value as TournamentFormat })}>
              <option value="single">{t('compet.format.single')}</option>
              <option value="knockout">{t('compet.format.knockout')}</option>
            </select>
          </label>
          {d.format === 'knockout' && (
            <>
              <label>
                {t('compet.field.bracketSize')}
                <select value={d.bracketSize} disabled={d.started} onChange={(e) => set({ bracketSize: e.target.value })}>
                  <option value="">—</option>
                  {BRACKET_SIZES.map((n) => <option key={n} value={String(n)}>{n}</option>)}
                </select>
              </label>
              <label>{t('compet.field.roundHours')}<input inputMode="numeric" value={d.roundHours} onChange={(e) => set({ roundHours: e.target.value })} /></label>
              <p className="muted">{t('compet.knockoutNote')}</p>
            </>
          )}
          <label>{t('compet.field.edition')}<input inputMode="numeric" value={d.edition} onChange={(e) => set({ edition: e.target.value })} /></label>
          <label>
            {t('compet.field.trophy')}
            <select value={d.championBadge} onChange={(e) => set({ championBadge: e.target.value })}>
              <option value="">{t('compet.none')}</option>
              {trophies.map((b) => <option key={b.key} value={b.key}>{locale === 'fr' ? b.nameFr : b.nameEn}</option>)}
            </select>
          </label>
          <label>{t('compet.field.startsAt')}<input type="datetime-local" value={d.startsAt} disabled={d.started} onChange={(e) => set({ startsAt: e.target.value })} /></label>
          <label>{t('compet.field.endsAt')}<input type="datetime-local" value={d.endsAt} onChange={(e) => set({ endsAt: e.target.value })} /></label>
          <label>{t('compet.field.capacity')}<input inputMode="numeric" value={d.maxParticipants} onChange={(e) => set({ maxParticipants: e.target.value })} /></label>
          {d.kind === 'cup' && (
            <>
              <fieldset>
                <legend>{t('compet.field.qualifiers')}</legend>
                {rows.filter((r) => r.id !== d.id && r.kind !== 'cup').map((r) => (
                  <label key={r.id} className="checkbox">
                    <input type="checkbox" checked={d.qualifierIds.includes(r.id)}
                      onChange={(e) => set({ qualifierIds: e.target.checked ? [...d.qualifierIds, r.id] : d.qualifierIds.filter((x) => x !== r.id) })} />
                    {name(r)}
                  </label>
                ))}
              </fieldset>
              <label>{t('compet.field.qualifiersPer')}<input inputMode="numeric" value={d.qualifiersPerTournament} onChange={(e) => set({ qualifiersPerTournament: e.target.value })} /></label>
            </>
          )}
          {d.kind === 'interregional' && (
            <label>{t('compet.field.regionTopN')}<input inputMode="numeric" value={d.regionTopN} onChange={(e) => set({ regionTopN: e.target.value })} /></label>
          )}
          <fieldset>
            <legend>{t('compet.field.rewards')}</legend>
            {d.rewards.map((r, i) => (
              <div key={i} className="reward-row">
                <label>{t('compet.field.rankFrom')}<input inputMode="numeric" value={r.from} onChange={(e) => setReward(i, { from: e.target.value })} /></label>
                <label>{t('compet.field.rankTo')}<input inputMode="numeric" value={r.to} onChange={(e) => setReward(i, { to: e.target.value })} /></label>
                <label>{t('compet.field.coins')}<input inputMode="numeric" value={r.coins} onChange={(e) => setReward(i, { coins: e.target.value })} /></label>
                <label>{t('compet.field.xp')}<input inputMode="numeric" value={r.xp} onChange={(e) => setReward(i, { xp: e.target.value })} /></label>
                <label>{t('missions.item.hint')}<input inputMode="numeric" value={r.hint} onChange={(e) => setReward(i, { hint: e.target.value })} /></label>
                <label>{t('missions.item.fifty_fifty')}<input inputMode="numeric" value={r.fifty} onChange={(e) => setReward(i, { fifty: e.target.value })} /></label>
                <button type="button" className="link" onClick={() => set({ rewards: d.rewards.filter((_, j) => j !== i) })}>{t('compet.removeReward')}</button>
              </div>
            ))}
            <button type="button" className="secondary" onClick={() => set({ rewards: [...d.rewards, { from: '', to: '', coins: '', xp: '', hint: '', fifty: '' }] })}>
              {t('compet.addReward')}
            </button>
          </fieldset>
          <label className="checkbox">
            <input type="checkbox" checked={d.isPublished} onChange={(e) => set({ isPublished: e.target.checked })} />
            {t('compet.field.published')}
          </label>
          <p className="muted">{t('compet.valuesNote')}</p>
          {issues.length > 0 && <ul className="checklist">{issues.map((i) => <li key={i}>{t(i)}</li>)}</ul>}
          {error && <p className="form-error" role="alert">{t(`compet.error.${error}` as AdminMessageKey)}</p>}
          <div className="actions">
            <button type="submit" disabled={busy || issues.length > 0}>{t('compet.save')}</button>
            <button type="button" className="secondary" onClick={() => setDraft(null)}>{t('compet.cancel')}</button>
          </div>
        </form>
      )}
    </main>
  );
}
