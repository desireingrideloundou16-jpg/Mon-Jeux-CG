import { useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import {
  moderationAdminErrorCode,
  type CommentRecord,
  type FeedbackRecord,
  type ReportDecision,
  type ReportRecord,
  type ReportStatus,
  type RestrictionRecord,
  type SocialStatus,
  type SuggestionRecord,
  type SuggestionStatus,
} from './admin';

type Tab = 'reports' | 'restrictions' | 'comments' | 'suggestions' | 'feedback';

/**
 * Modération : signalements des joueurs (extrait figé), restrictions sociales, commentaires des
 * questions, suggestions des joueurs et retours (notes). Une suggestion acceptée ne modifie
 * jamais une question : l'équipe éditoriale l'applique dans la banque de questions.
 */
export function ModerationPage() {
  const t = useT();
  const tf = (key: AdminMessageKey, p: Record<string, string | number>) => t(key).replace(/\{(\w+)\}/g, (m, n: string) => (n in p ? String(p[n]) : m));
  const { locale } = useContext(LocaleContext);
  const { adapter } = useAuth();
  const api = adapter.moderation;
  const [tab, setTab] = useState<Tab>('reports');
  const [status, setStatus] = useState<SocialStatus | null>(null);
  const [reportStatus, setReportStatus] = useState<ReportStatus>('open');
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [restrictions, setRestrictions] = useState<RestrictionRecord[]>([]);
  const [commentStatus, setCommentStatus] = useState<'visible' | 'hidden'>('visible');
  const [comments, setComments] = useState<CommentRecord[]>([]);
  const [suggestionStatus, setSuggestionStatus] = useState<SuggestionStatus>('open');
  const [suggestions, setSuggestions] = useState<SuggestionRecord[]>([]);
  const [feedback, setFeedback] = useState<FeedbackRecord[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [days, setDays] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await api.status());
      if (tab === 'reports') setReports(await api.reports(reportStatus));
      else if (tab === 'restrictions') setRestrictions(await api.restrictions());
      else if (tab === 'comments') setComments(await api.comments(commentStatus));
      else if (tab === 'suggestions') setSuggestions(await api.suggestions(suggestionStatus));
      else setFeedback(await api.feedback());
      setError(null);
    } catch (e) {
      setError(moderationAdminErrorCode(e));
    }
  }, [api, tab, reportStatus, commentStatus, suggestionStatus]);
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<void>, ok: AdminMessageKey) => {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await fn();
      setNotice(ok);
    } catch (e) {
      setError(moderationAdminErrorCode(e));
    }
    setBusy(false);
    await load();
  };
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const note = (id: string) => (notes[id] ?? '').trim() || null;

  const resolve = (r: ReportRecord, decision: ReportDecision) => {
    if (decision === 'restrict') {
      const d = days[r.id] ?? '';
      if (!/^\d+$/.test(d) || Number(d) < 1 || Number(d) > 365) {
        setError('restrict_days');
        return;
      }
      return run(() => api.resolve(r.id, decision, note(r.id), Number(d)), 'moderation.done');
    }
    return run(() => api.resolve(r.id, decision, note(r.id), null), 'moderation.done');
  };

  const filter = <S extends string>(value: S, values: readonly S[], set: (v: S) => void, prefix: string) => (
    <label className="inline">
      {t('moderation.filter')}{' '}
      <select value={value} onChange={(e) => set(e.target.value as S)}>
        {values.map((v) => (
          <option key={v} value={v}>
            {t(`${prefix}.${v}` as AdminMessageKey)}
          </option>
        ))}
      </select>
    </label>
  );

  const tabs: [Tab, AdminMessageKey][] = [
    ['reports', 'moderation.tab.reports'],
    ['restrictions', 'moderation.tab.restrictions'],
    ['comments', 'moderation.tab.comments'],
    ['suggestions', 'moderation.tab.suggestions'],
    ['feedback', 'moderation.tab.feedback'],
  ];

  return (
    <section className="page">
      <h1>{t('moderation.title')}</h1>
      <p className="muted">{t('moderation.intro')}</p>
      {status && (
        <div className="card">
          <h2>{t('moderation.status')}</h2>
          <ul>
            <li>{tf('moderation.counts', { reports: status.open_reports, suggestions: status.open_suggestions, restrictions: status.active_restrictions, hidden: status.hidden_comments })}</li>
          </ul>
        </div>
      )}
      <div className="tabs" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'primary' : 'secondary'} onClick={() => { setTab(k); setNotice(null); }}>
            {t(label)}
          </button>
        ))}
      </div>
      {notice && <p className="notice" role="status">{t(notice)}</p>}
      {error && <p className="error" role="alert">{t(`moderation.error.${error}` as AdminMessageKey)}</p>}

      {tab === 'reports' && (
        <div className="card">
          {filter(reportStatus, ['open', 'actioned', 'dismissed'] as const, setReportStatus, 'moderation.reportStatus')}
          {!reports.length ? (
            <p className="muted">{t('moderation.empty')}</p>
          ) : (
            <ul className="report-list">
              {reports.map((r) => (
                <li key={r.id} className="card" data-report={r.id}>
                  <p>
                    <strong>{t(`moderation.kind.${r.target_kind}` as AdminMessageKey)}</strong> · {t(`moderation.reason.${r.reason}` as AdminMessageKey)} ·{' '}
                    {tf('moderation.reportedBy', { reporter: r.reporter, target: r.target_player ?? '—', date: when(r.created_at) })}
                  </p>
                  {r.excerpt && <blockquote>{r.excerpt}</blockquote>}
                  {r.details && <p className="muted">{tf('moderation.details', { details: r.details })}</p>}
                  <p className="muted">
                    {tf('moderation.targetHistory', { n: r.target_reports })}
                    {r.target_restricted_until ? ` · ${tf('moderation.restrictedUntil', { date: when(r.target_restricted_until) })}` : ''}
                    {r.content_hidden ? ` · ${t('moderation.contentHidden')}` : ''}
                  </p>
                  {r.status === 'open' ? (
                    <div className="actions">
                      <label>
                        {t('moderation.note')}
                        <input value={notes[r.id] ?? ''} maxLength={500} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
                      </label>
                      <button type="button" disabled={busy} onClick={() => void resolve(r, 'dismiss')}>{t('moderation.dismiss')}</button>
                      {r.target_kind !== 'player' && (
                        <button type="button" disabled={busy} onClick={() => void resolve(r, 'hide_content')}>{t('moderation.hide')}</button>
                      )}
                      <label>
                        {t('moderation.days')}
                        <input inputMode="numeric" value={days[r.id] ?? ''} onChange={(e) => setDays({ ...days, [r.id]: e.target.value })} />
                      </label>
                      <button type="button" className="danger" disabled={busy} onClick={() => void resolve(r, 'restrict')}>{t('moderation.restrict')}</button>
                    </div>
                  ) : (
                    <p>
                      {t(`moderation.decision.${r.decision}` as AdminMessageKey)}
                      {r.resolution_note ? ` — ${r.resolution_note}` : ''}
                      {r.handled_at ? ` · ${when(r.handled_at)}` : ''}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'restrictions' && (
        <div className="card">
          {!restrictions.length ? (
            <p className="muted">{t('moderation.empty')}</p>
          ) : (
            <table>
              <thead>
                <tr><th>{t('moderation.col.player')}</th><th>{t('moderation.col.until')}</th><th>{t('moderation.col.reason')}</th><th>{t('moderation.col.actions')}</th></tr>
              </thead>
              <tbody>
                {restrictions.map((r) => (
                  <tr key={r.pseudonym}>
                    <td>{r.pseudonym}</td><td>{when(r.until)}</td><td>{r.reason}</td>
                    <td><button type="button" disabled={busy} onClick={() => void run(() => api.lift(r.pseudonym), 'moderation.lifted')}>{t('moderation.lift')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'comments' && (
        <div className="card">
          {filter(commentStatus, ['visible', 'hidden'] as const, setCommentStatus, 'moderation.commentStatus')}
          {!comments.length ? (
            <p className="muted">{t('moderation.empty')}</p>
          ) : (
            <table>
              <thead>
                <tr><th>{t('moderation.col.question')}</th><th>{t('moderation.col.player')}</th><th>{t('moderation.col.comment')}</th><th>{t('moderation.col.actions')}</th></tr>
              </thead>
              <tbody>
                {comments.map((c) => (
                  <tr key={c.id}>
                    <td>{c.prompt_fr ?? '—'}</td><td>{c.pseudonym}</td><td>{c.body}</td>
                    <td>
                      <button type="button" disabled={busy} onClick={() => void run(() => api.setCommentStatus(c.id, c.status === 'visible' ? 'hidden' : 'visible'), 'moderation.done')}>
                        {t(c.status === 'visible' ? 'moderation.hide' : 'moderation.restore')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'suggestions' && (
        <div className="card">
          <p className="muted">{t('moderation.suggestionsHint')}</p>
          {filter(suggestionStatus, ['open', 'accepted', 'rejected'] as const, setSuggestionStatus, 'moderation.suggestionStatus')}
          {!suggestions.length ? (
            <p className="muted">{t('moderation.empty')}</p>
          ) : (
            <ul className="report-list">
              {suggestions.map((s) => (
                <li key={s.id} className="card" data-suggestion={s.id}>
                  <p>
                    <strong>{t(`moderation.suggestionKind.${s.kind}` as AdminMessageKey)}</strong> · {s.pseudonym} · {when(s.created_at)}
                    {s.category_key ? ` · ${s.category_key}` : ''}
                  </p>
                  {s.prompt_fr && <p className="muted">{tf('moderation.aboutQuestion', { prompt: s.prompt_fr })}</p>}
                  <blockquote>{s.body}</blockquote>
                  {s.status === 'open' ? (
                    <div className="actions">
                      <label>
                        {t('moderation.note')}
                        <input value={notes[s.id] ?? ''} maxLength={500} onChange={(e) => setNotes({ ...notes, [s.id]: e.target.value })} />
                      </label>
                      <button type="button" disabled={busy} onClick={() => void run(() => api.review(s.id, 'accepted', note(s.id)), 'moderation.done')}>{t('moderation.accept')}</button>
                      <button type="button" disabled={busy} onClick={() => void run(() => api.review(s.id, 'rejected', note(s.id)), 'moderation.done')}>{t('moderation.reject')}</button>
                    </div>
                  ) : (
                    s.review_note && <p>{s.review_note}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'feedback' && (
        <div className="card">
          {!feedback.length ? (
            <p className="muted">{t('moderation.empty')}</p>
          ) : (
            <table>
              <thead>
                <tr><th>{t('moderation.col.question')}</th><th>{t('moderation.col.rating')}</th><th>{t('moderation.col.comments')}</th><th>{t('moderation.col.corrections')}</th></tr>
              </thead>
              <tbody>
                {feedback.map((f) => (
                  <tr key={f.question_id}>
                    <td>{f.prompt_fr ?? '—'}</td>
                    <td>{f.rating_count ? tf('moderation.ratingValue', { avg: Number(f.rating_avg).toFixed(1), n: f.rating_count }) : '—'}</td>
                    <td>{f.comment_count}</td>
                    <td>{f.open_corrections}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
