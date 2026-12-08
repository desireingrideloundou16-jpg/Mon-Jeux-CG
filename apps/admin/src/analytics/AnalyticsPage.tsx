import { useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import { ANALYTICS_WINDOWS, rate, type AdAnalyticsReport, type AdPlatformReport, type AnalyticsReport } from './admin';

const MODES = ['adventure', 'daily_challenge', 'category', 'duel', 'tournament', 'event', 'minigame'] as const;

/**
 * Statistiques (administrateurs) : uniquement des agrégats d'événements réellement enregistrés.
 * Ce qui n'est pas mesuré est affiché « non mesuré », jamais estimé.
 */
export function AnalyticsPage() {
  const t = useT();
  const tf = (key: AdminMessageKey, p: Record<string, string | number>) => t(key).replace(/\{(\w+)\}/g, (m, n: string) => (n in p ? String(p[n]) : m));
  const { locale } = useContext(LocaleContext);
  const { adapter } = useAuth();
  const [days, setDays] = useState<number>(30);
  const [report, setReport] = useState<AnalyticsReport | null>(null);
  const [ads, setAds] = useState<AdAnalyticsReport | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError(false);
    try {
      setReport(await adapter.analytics.report(days));
      // Statistiques publicitaires détaillées : absentes si la migration 0030 n'est pas appliquée.
      setAds(await adapter.analytics.ads(days).catch(() => null));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }, [adapter, days]);
  useEffect(() => void load(), [load]);

  const num = (n: number | null | undefined) => (n === null || n === undefined ? t('stats.notMeasured') : n.toLocaleString(locale));
  const pct = (part: number, total: number) => {
    const r = rate(part, total);
    return r === null ? t('stats.none') : `${r.toLocaleString(locale)} % (${part.toLocaleString(locale)}/${total.toLocaleString(locale)})`;
  };
  const modeLabel = (m: string) => ((MODES as readonly string[]).includes(m) ? t(`stats.mode.${m}` as AdminMessageKey) : m);
  const r = report;

  return (
    <main className="card wide">
      <h1>{t('stats.title')}</h1>
      <p className="muted">{t('stats.intro')}</p>
      <div className="tabs" role="group" aria-label={t('stats.window')}>
        {ANALYTICS_WINDOWS.map((d) => (
          <button key={d} type="button" aria-pressed={days === d} className={days === d ? 'active' : ''} onClick={() => setDays(d)}>
            {tf('stats.days', { n: d })}
          </button>
        ))}
        <button type="button" onClick={() => void load()} disabled={busy}>{t('stats.refresh')}</button>
      </div>
      {error && <p role="alert" className="error">{t('stats.error')}</p>}
      {!r && !error && <p>{t('common.loading')}</p>}
      {r && (
        <>
          <p className="muted">{tf('stats.period', { from: r.from, to: r.today, tz: r.timezone })}</p>

          <Section title={t('stats.acquisition')}>
            <Kpis items={[
              [t('stats.accountsTotal'), num(r.acquisition.accounts_total)],
              [t('stats.accountsConfirmed'), num(r.acquisition.accounts_confirmed)],
              [t('stats.profilesTotal'), num(r.acquisition.profiles_total)],
              [t('stats.signups'), num(r.acquisition.signups_completed)],
            ]} />
            <Table caption={t('stats.signupsByRegion')} head={[t('stats.region'), t('stats.count')]}
              rows={r.acquisition.signups_by_region.map((x) => [x.region, num(x.count)])} empty={t('stats.none')} />
          </Section>

          <Section title={t('stats.engagement')}>
            <Kpis items={[
              [t('stats.dau'), num(r.engagement.dau)],
              [t('stats.wau'), num(r.engagement.wau)],
              [t('stats.mau'), num(r.engagement.mau)],
              [t('stats.games'), num(r.engagement.games_finished)],
              [t('stats.gamesPerPlayer'), num(r.engagement.games_per_player)],
              [t('stats.avgGame'), r.engagement.avg_game_seconds === null ? t('stats.none') : tf('stats.seconds', { m: Math.floor(r.engagement.avg_game_seconds / 60), s: r.engagement.avg_game_seconds % 60 })],
            ]} />
            <p className="muted">{t('stats.sessionNote')}</p>
            <details>
              <summary>{t('stats.daily')}</summary>
              <Table caption={t('stats.daily')} head={[t('stats.day'), t('stats.active'), t('stats.games')]}
                rows={r.engagement.daily.map((x) => [x.day, num(x.active), num(x.games)])} empty={t('stats.none')} />
            </details>
            <Table caption={t('stats.byMode')} head={[t('stats.mode'), t('stats.games'), t('stats.passRate')]}
              rows={r.engagement.by_mode.map((x) => [modeLabel(x.mode), num(x.games), pct(x.passed, x.games)])} empty={t('stats.none')} />
            <Table caption={t('stats.topDestinations')} head={[t('stats.destination'), t('stats.games'), t('stats.passRate')]}
              rows={r.engagement.top_destinations.map((x) => [locale === 'en' ? x.name_en : x.name_fr, num(x.games), pct(x.passed, x.games)])} empty={t('stats.none')} />
            <Table caption={t('stats.byCategory')} head={[t('stats.category'), t('stats.answered'), t('stats.correctRate')]}
              rows={r.engagement.by_category.map((x) => [x.category, num(x.answered), pct(x.correct, x.answered)])} empty={t('stats.none')} />
          </Section>

          <Section title={t('stats.retention')}>
            <Table caption={t('stats.cohorts')} head={[t('stats.dayN'), t('stats.cohort'), t('stats.retained')]}
              rows={r.retention.cohorts.map((x) => [tf('stats.dN', { n: x.day_n }), num(x.cohort), pct(x.retained, x.cohort)])} empty={t('stats.none')} />
            <p className="muted">{t('stats.cohortNote')}</p>
            <Table caption={t('stats.streaks')} head={[t('stats.streakLength'), t('stats.players')]}
              rows={r.retention.active_streaks.map((x) => [tf('stats.streakDays', { n: x.bucket }), num(x.players)])} empty={t('stats.none')} />
            <Kpis items={[
              [t('stats.claim.daily'), num(r.retention.rewards_claimed.daily)],
              [t('stats.claim.missions'), num(r.retention.rewards_claimed.missions)],
              [t('stats.claim.comeback'), num(r.retention.rewards_claimed.comeback)],
              [t('stats.claim.collections'), num(r.retention.rewards_claimed.collections)],
              [t('stats.claim.collective'), num(r.retention.rewards_claimed.collective)],
            ]} />
          </Section>

          <Section title={t('stats.quality')}>
            <Kpis items={[
              [t('stats.firstGame'), pct(r.quality.first_games_passed, r.quality.first_games)],
              [t('stats.abandoned'), pct(r.quality.games_abandoned, r.engagement.games_finished)],
              [t('stats.expired'), pct(r.quality.games_expired, r.engagement.games_finished)],
              [t('stats.questionReports'), tf('stats.withOpen', { n: num(r.quality.question_reports), open: num(r.quality.question_reports_open) })],
              [t('stats.playerReports'), tf('stats.withOpen', { n: num(r.quality.player_reports), open: num(r.quality.player_reports_open) })],
            ]} />
            <Table caption={t('stats.errors')} head={[t('stats.errorCode'), t('stats.screen'), t('stats.count')]}
              rows={r.quality.errors.map((x) => [x.code, x.screen, num(x.count)])} empty={t('stats.none')} />
            <Table caption={t('stats.exitScreens')} head={[t('stats.screen'), t('stats.count')]}
              rows={r.quality.exit_screens.map((x) => [x.screen, num(x.count)])} empty={t('stats.none')} />
            <p className="muted">{t('stats.privacyNote')}</p>
          </Section>

          <Section title={t('stats.monetization')}>
            <p>{r.monetization.provider ? tf('stats.provider', { name: r.monetization.provider }) : t('stats.noProvider')}</p>
            <Kpis items={[
              [t('stats.adsOffered'), num(r.monetization.ads_offered)],
              [t('stats.adsVerified'), num(r.monetization.ads_verified)],
              [t('stats.adsRewarded'), num(r.monetization.ads_rewarded)],
              [t('stats.revenue'), r.monetization.revenue === null ? t('stats.revenueNone') : num(r.monetization.revenue)],
            ]} />
            {ads && (
              <>
                <p className="muted">{ads.audience ? tf('stats.ads.audience', { a: t(`stats.ads.audience.${ads.audience}` as AdminMessageKey) }) : t('stats.ads.noAudience')}</p>
                {(['web', 'android'] as const).map((p) => (
                  <AdPlatform key={p} title={t(`stats.ads.platform.${p}` as AdminMessageKey)} r={ads.platforms[p]} num={num} t={t} tf={tf} locale={locale} />
                ))}
                <Table caption={t('stats.ads.ageBands')} head={[t('stats.ads.ageBand'), t('stats.count')]}
                  rows={Object.entries(ads.age_declarations).map(([k, n]) => [k, num(n)])} empty={t('stats.none')} />
                <p className="muted">{t('stats.ads.note')}</p>
              </>
            )}
          </Section>
        </>
      )}
    </main>
  );
}

type Tr = (key: AdminMessageKey) => string;
type Tf = (key: AdminMessageKey, p: Record<string, string | number>) => string;

/** Une plateforme : vérifié par le serveur, déclaré par l'appareil et revenus importés, séparés. */
function AdPlatform({ title, r, num, t, tf, locale }: { title: string; r: AdPlatformReport; num: (n: number | null | undefined) => string; t: Tr; tf: Tf; locale: string }) {
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  return (
    <div className="stats-sub">
      <h3>{title}</h3>
      <p>{r.provider ? tf('stats.ads.provider', { name: r.provider, mode: t(`stats.ads.mode.${r.mode}` as AdminMessageKey) }) : t('stats.noProvider')}</p>
      <Kpis items={[
        [t('stats.ads.sessions'), num(sum(r.verified.sessions))],
        [t('stats.ads.verifications'), num(r.verified.verifications)],
        [t('stats.ads.rewards'), num(sum(r.verified.rewards))],
        [t('stats.ads.impressions'), num(r.declared.impressions)],
        [t('stats.ads.videoStarted'), num(r.declared.video_started)],
        [t('stats.ads.videoCompleted'), num(r.declared.video_completed)],
        [t('stats.ads.interstitials'), num(r.declared.interstitial_shown)],
      ]} />
      <Table caption={t('stats.ads.rewardsByPlacement')} head={[t('stats.ads.placement'), t('stats.ads.sessions'), t('stats.ads.rewards')]}
        rows={Object.keys({ ...r.verified.sessions, ...r.verified.rewards }).sort().map((k) => [k, num(r.verified.sessions[k] ?? 0), num(r.verified.rewards[k] ?? 0)])}
        empty={t('stats.none')} />
      <Table caption={t('stats.ads.errors')} head={[t('stats.errorCode'), t('stats.count')]}
        rows={r.declared.errors.map((e) => [e.code ?? '—', num(e.count)])} empty={t('stats.none')} />
      <Table caption={t('stats.revenue')} head={[t('stats.ads.currency'), t('stats.ads.earnings'), t('stats.ads.impressions')]}
        rows={(r.revenue ?? []).map((x) => [x.currency, (x.earnings_micros / 1e6).toLocaleString(locale, { maximumFractionDigits: 2 }), num(x.impressions)])}
        empty={t('stats.ads.revenueNone')} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="stats-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Kpis({ items }: { items: [string, string][] }) {
  return (
    <dl className="kpis">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Table({ caption, head, rows, empty }: { caption: string; head: string[]; rows: string[][]; empty: string }) {
  return (
    <div className="table-scroll">
      <table className="table">
        <caption>{caption}</caption>
        <thead>
          <tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={head.length}>{empty}</td></tr>
          ) : (
            rows.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j}>{c}</td>)}</tr>)
          )}
        </tbody>
      </table>
    </div>
  );
}
