import { useCallback, useContext, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { roleAtLeast } from '@jcc/shared';
import { useAuth } from '../auth/AuthContext';
import { adminCatalogs, LocaleContext } from '../i18n';
import {
  BATCH_TRANSITIONS,
  parseAutoCheckReport,
  parseBatchFile,
  type BetaPublishReport,
  type BetaStatus,
  type BatchSummary,
  type BatchTransition,
  FEATURED_SLOTS,
  type FeaturedCandidate,
  type FeaturedEntry,
  type FeaturedSlot,
  type ContentDashboard,
  type ImportReport,
  type PlanEntry,
  type QualityReport,
} from './admin';

const REGIONS = ['AD', 'CE', 'ES', 'EN', 'LT', 'NO', 'NW', 'OU', 'SU', 'SW'];

/** Traduction avec repli sur la clé (codes d'erreur renvoyés par la base) et paramètres {x}. */
function useTk() {
  const { locale } = useContext(LocaleContext);
  const cat = adminCatalogs[locale] as Record<string, string>;
  return {
    locale,
    tk: (key: string, p: Record<string, string | number> = {}) =>
      (cat[key] ?? key).replace(/\{(\w+)\}/g, (m, n: string) => (n in p ? String(p[n]) : m)),
    has: (key: string) => key in cat,
  };
}
const errCode = (e: unknown) => {
  const m = (e as { message?: string; code?: string })?.message ?? '';
  return m || 'unknown';
};

/**
 * Section « Production de contenu » : suivi vers les objectifs (sans double comptage : une question
 * FR/EN compte une fois, les données de démonstration sont exclues), contrôles de qualité, import de
 * lots avec aperçu, actions groupées autorisées par la base et catalogue de planification.
 */
export function ContentPage() {
  const { tk } = useTk();
  const { adapter, session } = useAuth();
  const isAdmin = roleAtLeast(session?.role ?? null, 'admin');
  const isSuperAdmin = roleAtLeast(session?.role ?? null, 'super_admin');
  const [dash, setDash] = useState<ContentDashboard | null | 'error'>(null);
  const reload = useCallback(() => adapter.content.dashboard().then(setDash, () => setDash('error')), [adapter]);
  useEffect(() => {
    void reload();
  }, [reload]);

  if (dash === null) return <main className="card wide"><h1>{tk('content.title')}</h1><p className="muted">{tk('common.loading')}</p></main>;
  if (dash === 'error')
    return <main className="card wide"><h1>{tk('content.title')}</h1><p className="form-error" role="alert">{tk('content.unavailable')}</p></main>;
  return (
    <main className="card wide">
      <h1>{tk('content.title')}</h1>
      <p className="muted">{tk('content.intro')}</p>
      <Tracking dash={dash} />
      <Batches batches={dash.batches} isAdmin={isAdmin} onChanged={reload} />
      <Quality />
      {isAdmin && <Import onImported={reload} />}
      <BetaUnreviewed isSuperAdmin={isSuperAdmin} onChanged={reload} />
      <Catalog isAdmin={isAdmin} onChanged={reload} />
      <FeaturedPhotos isAdmin={isAdmin} />
    </main>
  );
}

function pct(n: number, target: number | null, locale: string) {
  if (!target) return "—";
  return `${((100 * n) / target).toLocaleString(locale === "en" ? "en-GB" : "fr-FR", { maximumFractionDigits: 1 })} %`;
}

function Tracking({ dash }: { dash: ContentDashboard }) {
  const { tk, locale } = useTk();
  const q = dash.questions;
  const d = dash.destinations;
  const tq = dash.targets.questionsTotal;
  const td = dash.targets.destinationsTotal;
  const st = (s: string) => q.byStatus[s] ?? 0;
  const target = (n: number | null) => (n === null ? tk('content.targetPending') : String(n));
  return (
    <section className="card" aria-labelledby="content-tracking">
      <h2 id="content-tracking">{tk('content.tracking.title')}</h2>
      <p className="muted">{tk('content.tracking.rule')}</p>
      <h3>{tk('content.tracking.questions')}</h3>
      <ul className="checklist">
        <li>{tk('content.q.total', { n: q.total, target: target(tq), pct: pct(q.total, tq, locale) })}</li>
        <li>{tk('content.q.bilingual', { n: q.bilingual })}</li>
        <li>{tk('content.q.statuses', { draft: st('draft'), review: st('in_review'), validated: st('validated'), published: st('published'), archived: st('archived') })}</li>
        <li>{tk('content.q.origins', { human: q.byOrigin.human ?? 0, ai: q.byOrigin.ai_generated ?? 0 })}</li>
        <li>{tk('content.q.publishedProgress', { n: st('published'), pct: pct(st('published'), tq, locale) })}</li>
        <li>{tk('content.q.national', { n: q.national })}</li>
        {q.demoExcluded > 0 && <li>{tk('content.q.demo', { n: q.demoExcluded })}</li>}
      </ul>
      <h3>{tk('content.tracking.destinations')}</h3>
      <ul className="checklist">
        <li>{tk('content.d.plan', { n: dash.plan.total, target: target(td), linked: dash.plan.linked, rejected: dash.plan.rejected })}</li>
        <li>{tk('content.d.sheets', { n: d.total, documented: d.documented, ready: d.readyForValidation })}</li>
        <li>{tk('content.d.published', { n: d.published, playable: d.playable, pct: pct(d.playable, td, locale) })}</li>
        {d.demoExcluded > 0 && <li>{tk('content.d.demo', { n: d.demoExcluded })}</li>}
      </ul>

      <h3>{tk('content.byCategory')}</h3>
      <div className="table-scroll">
        <table className="list">
          <thead><tr><th>{tk('content.col.category')}</th><th>{tk('content.col.total')}</th><th>{tk('content.col.validated')}</th><th>{tk('content.col.published')}</th><th>{tk('content.col.target')}</th></tr></thead>
          <tbody>
            {q.byCategory.map((c) => (
              <tr key={c.key}><td>{locale === 'en' ? c.nameEn : c.nameFr}</td><td>{c.total}</td><td>{c.validated}</td><td>{c.published}</td><td>{target(c.target)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>{tk('content.byRegion')}</h3>
      <div className="table-scroll">
        <table className="list">
          <thead>
            <tr>
              <th>{tk('content.col.region')}</th><th>{tk('content.col.total')}</th><th>{tk('content.col.validated')}</th><th>{tk('content.col.published')}</th>
              <th>{tk('content.col.target')}</th><th>{tk('content.col.planned')}</th><th>{tk('content.col.playable')}</th>
            </tr>
          </thead>
          <tbody>
            {q.byRegion.map((r) => {
              const p = dash.plan.byRegion.find((x) => x.code === r.code);
              return (
                <tr key={r.code}>
                  <td>{tk(`content.region.${r.code}`)}</td><td>{r.total}</td><td>{r.validated}</td><td>{r.published}</td><td>{target(r.target)}</td>
                  <td>{p?.planned ?? 0}</td><td>{p?.playable ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3>{tk('content.incomplete')}</h3>
      {d.incomplete.length ? (
        <div className="table-scroll">
          <table className="list">
            <thead><tr><th>{tk('content.col.destination')}</th><th>{tk('content.col.region')}</th><th>{tk('content.col.status')}</th><th>{tk('content.col.missing')}</th></tr></thead>
            <tbody>
              {d.incomplete.map((x) => (
                <tr key={x.id}>
                  <td>{x.nameFr}</td>
                  <td>{x.region}</td>
                  <td>{x.status}</td>
                  <td>
                    {[
                      ...x.missing.map((m) => tk(`content.section.${m}`)),
                      ...(x.summary ? [] : [tk('content.section.summary')]),
                      ...(x.sourced ? [] : [tk('content.missing.sources')]),
                      ...(x.coordinatesVerified ? [] : [tk('content.missing.coordinates')]),
                    ].join(', ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">{tk('content.incompleteNone')}</p>
      )}
    </section>
  );
}

function Batches({ batches, isAdmin, onChanged }: { batches: BatchSummary[]; isAdmin: boolean; onChanged: () => void }) {
  const { tk, locale } = useTk();
  const { adapter } = useAuth();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function act(b: BatchSummary, t: BatchTransition) {
    setMsg(null);
    try {
      const r = await adapter.content.setBatchStatus(b.id, t);
      setMsg({
        ok: r.failed.length === 0,
        text: tk('content.batch.result', { changed: r.changed, failed: r.failed.length }) +
          (r.failed.length ? ` — ${r.failed.slice(0, 5).map((f) => `${f.key ?? f.id} : ${tk(`content.reason.${f.reason}`)}`).join(' ; ')}` : ''),
      });
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: tk(`content.error.${errCode(e)}`) });
    }
  }
  return (
    <section className="card" aria-labelledby="content-batches">
      <h2 id="content-batches">{tk('content.batches.title')}</h2>
      <p className="muted">{tk('content.batches.rule')}</p>
      {batches.length === 0 ? (
        <p className="muted">{tk('content.batches.none')}</p>
      ) : (
        <div className="table-scroll">
          <table className="list">
            <thead><tr><th>{tk('content.col.batch')}</th><th>{tk('content.col.origin')}</th><th>{tk('content.col.questions')}</th>{isAdmin && <th>{tk('content.col.actions')}</th>}</tr></thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id}>
                  <td><strong>{locale === 'en' && b.titleEn ? b.titleEn : b.titleFr}</strong><br /><code>{b.key}</code></td>
                  <td>{tk(`content.origin.${b.origin}`)}</td>
                  <td>{Object.entries(b.byStatus).map(([s, n]) => `${tk(`content.status.${s}`)} : ${n}`).join(', ') || '0'}</td>
                  {isAdmin && (
                    <td className="actions">
                      {BATCH_TRANSITIONS.map((t) => (
                        <button key={`${t.from}-${t.to}`} type="button" disabled={!(b.byStatus[t.from] ?? 0)} onClick={() => void act(b, t)}>
                          {tk(`content.batch.${t.from}.${t.to}`)}
                        </button>
                      ))}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {msg && <p role="status" className={msg.ok ? 'notice' : 'form-error'}>{msg.text}</p>}
    </section>
  );
}

function Quality() {
  const { tk } = useTk();
  const { adapter } = useAuth();
  const [report, setReport] = useState<QualityReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    setError(null);
    try {
      setReport(await adapter.content.quality(null));
    } catch (e) {
      setError(tk(`content.error.${errCode(e)}`));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card" aria-labelledby="content-quality">
      <h2 id="content-quality">{tk('content.quality.title')}</h2>
      <p className="muted">{tk('content.quality.intro')}</p>
      <button type="button" onClick={() => void run()} disabled={busy}>{tk('content.quality.run')}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {report && (
        <>
          <p>{tk('content.quality.checked', { n: report.checked, issues: report.issues.length })}</p>
          {Object.keys(report.counts).length > 0 && (
            <ul className="checklist">
              {Object.entries(report.counts).map(([k, n]) => <li key={k}>{tk(`content.issue.${k}`)} : {n}</li>)}
            </ul>
          )}
          {report.issues.length > 0 && (
            <div className="table-scroll">
              <table className="list">
                <thead><tr><th>{tk('content.col.question')}</th><th>{tk('content.col.status')}</th><th>{tk('content.col.issue')}</th></tr></thead>
                <tbody>
                  {report.issues.slice(0, 100).map((i, n) => (
                    <tr key={`${i.id}-${i.kind}-${n}`}>
                      <td>{i.key && <><code>{i.key}</code><br /></>}{i.prompt}</td>
                      <td>{tk(`content.status.${i.status}`)}</td>
                      <td>{tk(`content.issue.${i.kind}`)}{i.detail ? ` (${i.detail})` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Import({ onImported }: { onImported: () => void }) {
  const { tk } = useTk();
  const { adapter } = useAuth();
  const [text, setText] = useState('');
  const [checked, setChecked] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(dryRun: boolean) {
    setBusy(true);
    setError(null);
    try {
      const file = parseBatchFile(text);
      const r = await adapter.content.importBatch(file, dryRun);
      setReport(r);
      setChecked(dryRun && r.ok ? text : null);
      if (!dryRun && r.imported > 0) onImported();
    } catch (e) {
      setReport(null);
      setChecked(null);
      setError(tk(`content.error.${errCode(e)}`));
    } finally {
      setBusy(false);
    }
  }
  async function load(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) {
      setText(await f.text());
      setChecked(null);
      setReport(null);
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(true);
  };
  return (
    <section className="card" aria-labelledby="content-import">
      <h2 id="content-import">{tk('content.import.title')}</h2>
      <p className="muted">{tk('content.import.intro')}</p>
      <form onSubmit={submit}>
        <label>
          {tk('content.import.file')}
          <input type="file" accept="application/json,.json" onChange={(e) => void load(e)} />
        </label>
        <label>
          {tk('content.import.paste')}
          <textarea rows={8} value={text} onChange={(e) => { setText(e.target.value); setChecked(null); }} spellCheck={false} />
        </label>
        <div className="actions">
          <button type="submit" disabled={busy || !text.trim()}>{tk('content.import.check')}</button>
          <button type="button" disabled={busy || checked === null || checked !== text} onClick={() => void run(false)}>{tk('content.import.confirm')}</button>
        </div>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}
      {report && <ImportResult report={report} />}
    </section>
  );
}

/**
 * Questions IA « jouables en bêta, non relues » (migration 0033) : état du mode pour tous,
 * bascule et mise en bêta pour le super-administrateur. Aucun avis n'est créé.
 */
function BetaUnreviewed({ isSuperAdmin, onChanged }: { isSuperAdmin: boolean; onChanged: () => void }) {
  const { tk, has } = useTk();
  const { adapter } = useAuth();
  const [status, setStatus] = useState<BetaStatus | null | 'error'>(null);
  const [text, setText] = useState('');
  const [checked, setChecked] = useState<string | null>(null);
  const [report, setReport] = useState<BetaPublishReport | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => adapter.content.betaStatus().then(setStatus, () => setStatus('error')), [adapter]);
  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(enabled: boolean) {
    if (!enabled && !window.confirm(tk('content.beta.disableConfirm'))) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await adapter.content.setBetaMode(enabled);
      setMsg({ ok: true, text: tk(r.enabled ? 'content.beta.enabled' : 'content.beta.disabled', { n: r.withdrawn }) });
      void load();
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: tk(`content.error.${errCode(e)}`) });
    } finally {
      setBusy(false);
    }
  }
  async function run(dryRun: boolean) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await adapter.content.betaPublish(parseAutoCheckReport(text), dryRun);
      setReport(r);
      setChecked(dryRun && r.eligible > 0 ? text : null);
      if (!dryRun) {
        setMsg({ ok: r.published > 0, text: tk('content.beta.done', { n: r.published }) });
        void load();
        onChanged();
      }
    } catch (e) {
      setReport(null);
      setChecked(null);
      setMsg({ ok: false, text: tk(`content.error.${errCode(e)}`) });
    } finally {
      setBusy(false);
    }
  }
  async function file(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) {
      setText(await f.text());
      setChecked(null);
      setReport(null);
    }
  }
  return (
    <section className="card" aria-labelledby="content-beta">
      <h2 id="content-beta">{tk('content.beta.title')}</h2>
      <p className="muted">{tk('content.beta.intro')}</p>
      {status === null && <p className="muted">{tk('common.loading')}</p>}
      {status === 'error' && <p className="form-error" role="alert">{tk('content.unavailable')}</p>}
      {status !== null && status !== 'error' && (
        <p className={status.enabled ? 'notice' : 'muted'}>
          {tk(status.enabled ? 'content.beta.stateOn' : 'content.beta.stateOff', { n: status.published })}
        </p>
      )}
      {isSuperAdmin && status !== null && status !== 'error' && (
        <>
          <div className="actions">
            {status.enabled
              ? <button type="button" className="danger" disabled={busy} onClick={() => void toggle(false)}>{tk('content.beta.disable')}</button>
              : <button type="button" disabled={busy} onClick={() => void toggle(true)}>{tk('content.beta.enable')}</button>}
          </div>
          {status.enabled && (
            <form onSubmit={(e) => { e.preventDefault(); void run(true); }}>
              <label>
                {tk('content.beta.file')}
                <input type="file" accept="application/json,.json" onChange={(e) => void file(e)} />
              </label>
              <label>
                {tk('content.import.paste')}
                <textarea rows={6} value={text} onChange={(e) => { setText(e.target.value); setChecked(null); }} spellCheck={false} />
              </label>
              <div className="actions">
                <button type="submit" disabled={busy || !text.trim()}>{tk('content.import.check')}</button>
                <button type="button" disabled={busy || checked === null || checked !== text} onClick={() => void run(false)}>{tk('content.beta.confirm')}</button>
              </div>
            </form>
          )}
        </>
      )}
      {msg && <p role="status" className={msg.ok ? 'notice' : 'form-error'}>{msg.text}</p>}
      {report && (
        <div role="status">
          <p className="notice">{tk(report.dryRun ? 'content.beta.preview' : 'content.beta.result', { eligible: report.eligible, total: report.items.length, n: report.published })}</p>
          <div className="table-scroll">
            <table className="list">
              <thead><tr><th>{tk('content.col.question')}</th><th>{tk('content.beta.col.result')}</th></tr></thead>
              <tbody>
                {report.items.map((i) => (
                  <tr key={i.key}>
                    <td><code>{i.key}</code></td>
                    <td>{i.ok ? tk(report.dryRun ? 'content.beta.eligible' : 'content.beta.published') : has(`content.beta.reason.${i.reason}`) ? tk(`content.beta.reason.${i.reason}`) : i.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function ImportResult({ report }: { report: ImportReport }) {
  const { tk } = useTk();
  const head = report.dryRun
    ? tk(report.ok ? 'content.import.previewOk' : 'content.import.previewKo', { total: report.total, blocking: report.blocking, warnings: report.warnings, origin: tk(`content.origin.${report.origin}`) })
    : report.imported
      ? tk('content.import.done', { n: report.imported, origin: tk(`content.origin.${report.origin}`) })
      : tk('content.import.nothing');
  return (
    <div role="status">
      <p className={report.ok ? 'notice' : 'form-error'}>{head}</p>
      {report.batchExists && <p className="form-error">{tk('content.import.exists')}</p>}
      <div className="table-scroll">
        <table className="list">
          <thead><tr><th>#</th><th>{tk('content.col.question')}</th><th>{tk('content.col.errors')}</th><th>{tk('content.col.warnings')}</th></tr></thead>
          <tbody>
            {report.items.map((i) => (
              <tr key={i.index}>
                <td>{i.index + 1}</td>
                <td><code>{i.key}</code><br />{i.promptFr}</td>
                <td>{i.errors.map((e) => tk(`content.err.${e}`)).join(', ') || '—'}</td>
                <td>
                  {i.warnings.map((w) => tk(`content.warn.${w}`)).join(', ') || '—'}
                  {i.similar.length > 0 && (
                    <ul>{i.similar.map((s, n) => <li key={n}>{s.key ?? '—'} ({Math.round(s.score * 100)} %) : {s.prompt}</li>)}</ul>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Catalog({ isAdmin, onChanged }: { isAdmin: boolean; onChanged: () => void }) {
  const { tk, locale } = useTk();
  const { adapter } = useAuth();
  const [region, setRegion] = useState('CE');
  const [rows, setRows] = useState<PlanEntry[] | null | 'error'>(null);
  const [key, setKey] = useState('');
  const [slug, setSlug] = useState('');
  const [status, setStatus] = useState<'candidate' | 'rejected'>('candidate');
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => adapter.content.plan(region || null).then(setRows, () => setRows('error')), [adapter, region]);
  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await adapter.content.updatePlan(key, slug.trim() || null, status, notes.trim() || null);
      setMsg({ ok: true, text: tk('content.plan.saved') });
      void load();
      onChanged();
    } catch (err) {
      setMsg({ ok: false, text: tk(`content.error.${errCode(err)}`) });
    }
  }
  const list = Array.isArray(rows) ? rows : [];
  return (
    <section className="card" aria-labelledby="content-plan">
      <h2 id="content-plan">{tk('content.plan.title')}</h2>
      <p className="muted">{tk('content.plan.intro')}</p>
      <label>
        {tk('content.col.region')}{' '}
        <select value={region} onChange={(e) => setRegion(e.target.value)}>
          <option value="">{tk('content.plan.all')}</option>
          {REGIONS.map((r) => <option key={r} value={r}>{tk(`content.region.${r}`)}</option>)}
        </select>
      </label>
      {rows === null && <p className="muted">{tk('common.loading')}</p>}
      {rows === 'error' && <p className="form-error" role="alert">{tk('content.unavailable')}</p>}
      {Array.isArray(rows) && (
        <>
          <p>{tk('content.plan.count', { n: list.length, sourced: list.filter((r) => r.source).length })}</p>
          {list.length === 0 ? (
            <p className="muted">{tk('content.plan.none')}</p>
          ) : (
            <div className="table-scroll">
              <table className="list">
                <thead>
                  <tr><th>{tk('content.col.destination')}</th><th>{tk('content.col.kind')}</th><th>{tk('content.col.wave')}</th><th>{tk('content.col.basis')}</th><th>{tk('content.col.sheet')}</th></tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.key} className={r.status === 'rejected' ? 'muted' : undefined}>
                      <td><strong>{locale === 'en' ? r.nameEn : r.nameFr}</strong><br /><code>{r.key}</code>{r.department ? ` — ${r.department}` : ''}</td>
                      <td>{tk(`content.kind.${r.kind}`)}</td>
                      <td>{r.wave}</td>
                      <td>
                        {r.basis}
                        <br />
                        {r.source ? (
                          r.source.url ? <a href={r.source.url} target="_blank" rel="noreferrer noopener">{r.source.title}</a> : r.source.title
                        ) : (
                          <span className="badge badge-draft">{tk('content.plan.toSource')}</span>
                        )}
                        {r.notes && <><br /><em>{r.notes}</em></>}
                      </td>
                      <td>
                        {r.status === 'rejected'
                          ? tk('content.plan.rejected')
                          : r.destination
                            ? tk('content.plan.linked', {
                                slug: r.destination.slug,
                                status: r.destination.status,
                                missing: r.destination.missing.length,
                                q: r.destination.questions,
                                playable: tk(r.destination.playable ? 'content.yes' : 'content.no'),
                              })
                            : tk('content.plan.noSheet')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {isAdmin && list.length > 0 && (
        <form onSubmit={save} className="card">
          <h3>{tk('content.plan.edit')}</h3>
          <label>
            {tk('content.plan.entry')}
            <select required value={key} onChange={(e) => setKey(e.target.value)}>
              <option value="">—</option>
              {list.map((r) => <option key={r.key} value={r.key}>{r.nameFr} ({r.key})</option>)}
            </select>
          </label>
          <label>
            {tk('content.plan.slug')}
            <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="yaounde" />
          </label>
          <label>
            {tk('content.col.status')}
            <select value={status} onChange={(e) => setStatus(e.target.value as 'candidate' | 'rejected')}>
              <option value="candidate">{tk('content.plan.candidate')}</option>
              <option value="rejected">{tk('content.plan.reject')}</option>
            </select>
          </label>
          <label>
            {tk('content.plan.notes')}
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <button type="submit" disabled={!key}>{tk('content.plan.save')}</button>
          {msg && <p role="status" className={msg.ok ? 'notice' : 'form-error'}>{msg.text}</p>}
        </form>
      )}
    </section>
  );
}

/**
 * Photos mises en avant dans le jeu : seules les photos publiées aux droits vérifiés sont proposées ;
 * une photo qui perd ces conditions cesse d'être servie (motif affiché). Remplaçables à tout moment.
 */
function FeaturedPhotos({ isAdmin }: { isAdmin: boolean }) {
  const { tk } = useTk();
  const { adapter } = useAuth();
  const [entries, setEntries] = useState<FeaturedEntry[] | null | 'error'>(null);
  const [candidates, setCandidates] = useState<FeaturedCandidate[]>([]);
  const [slot, setSlot] = useState<FeaturedSlot>('home');
  const [chosen, setChosen] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(
    () =>
      Promise.all([adapter.content.featured(), adapter.content.featuredCandidates()]).then(
        ([e, c]) => {
          setEntries(e);
          setCandidates(c);
        },
        () => setEntries('error'),
      ),
    [adapter],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (Array.isArray(entries)) setChosen(entries.filter((e) => e.slot === slot).map((e) => e.photoId));
  }, [entries, slot]);
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await adapter.content.setFeatured(slot, chosen);
      setMsg({ ok: true, text: tk('content.featured.saved', { n: chosen.length }) });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: tk(`content.error.${errCode(err)}`) });
    }
  }
  return (
    <section className="card" aria-labelledby="content-featured">
      <h2 id="content-featured">{tk('content.featured.title')}</h2>
      <p className="muted">{tk('content.featured.intro')}</p>
      {entries === null && <p className="muted">{tk('common.loading')}</p>}
      {entries === 'error' && <p className="form-error" role="alert">{tk('content.unavailable')}</p>}
      {Array.isArray(entries) && (
        <>
          {entries.length === 0 ? (
            <p className="muted">{tk('content.featured.none')}</p>
          ) : (
            <div className="table-scroll">
              <table className="list">
                <thead><tr><th>{tk('content.featured.slot')}</th><th>{tk('content.col.destination')}</th><th>{tk('content.featured.credit')}</th><th>{tk('content.featured.served')}</th></tr></thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={`${e.slot}-${e.photoId}`}>
                      <td>{tk(`content.featured.slot.${e.slot.startsWith('region_') ? 'region' : e.slot}`, { region: e.slot.slice(7) })}</td>
                      <td>{e.destination}<br /><code>{e.path}</code></td>
                      <td>{e.credit} — {e.license}</td>
                      <td>{e.served ? tk('content.yes') : tk(`content.featured.reason.${e.reason}`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {isAdmin && (
            <form onSubmit={save} className="card">
              <label>
                {tk('content.featured.slot')}{' '}
                <select value={slot} onChange={(e) => setSlot(e.target.value as FeaturedSlot)}>
                  {FEATURED_SLOTS.map((s) => (
                    <option key={s} value={s}>{tk(`content.featured.slot.${s.startsWith('region_') ? 'region' : s}`, { region: s.slice(7) })}</option>
                  ))}
                </select>
              </label>
              {candidates.length === 0 ? (
                <p className="muted">{tk('content.featured.noCandidates')}</p>
              ) : (
                <fieldset>
                  <legend>{tk('content.featured.choose')}</legend>
                  {candidates.map((c) => (
                    <label key={c.photoId} className="check">
                      <input type="checkbox" checked={chosen.includes(c.photoId)} onChange={() => toggle(c.photoId)} />{' '}
                      {c.destination} ({c.region}) — {c.altFr} — {c.credit}, {c.license}
                    </label>
                  ))}
                </fieldset>
              )}
              <button type="submit">{tk('content.featured.save')}</button>
              {msg && <p role="status" className={msg.ok ? 'notice' : 'form-error'}>{msg.text}</p>}
            </form>
          )}
        </>
      )}
    </section>
  );
}
