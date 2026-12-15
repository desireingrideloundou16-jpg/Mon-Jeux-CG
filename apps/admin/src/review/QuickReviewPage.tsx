import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { canEditQuestions, questionBankErrorCode, type AdminQuestionDetail } from '@jcc/shared';
import { useAuth } from '../auth/AuthContext';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import type { QuestionCategory } from '../questions/bank';
import { errorKey } from '../questions/ui';
import { ListTab } from './ListTab';
import { PROBLEMS, ReviewQueue, approve, pool, publish, readyToPublish, reject, scanPublishable, splitNotes, type Problem } from './quickReview';

const AUTO_KEY = 'quick.autoPublish';
/** Publication automatique des questions relues : activée par défaut, réglable sur cet appareil. */
function readAuto() {
  try {
    return localStorage.getItem(AUTO_KEY) !== 'off';
  } catch {
    return true;
  }
}

/**
 * Relecture rapide : une question en grand, trois gros boutons, raccourcis clavier.
 * Pensée pour aller vite sans se tromper : tout ce qu'il faut lire est sur une seule carte.
 */
export function QuickReviewPage() {
  const t = useT();
  const { adapter, session } = useAuth();
  const bank = adapter.questions;
  const canAct = canEditQuestions(session?.role ?? null);
  const [tab, setTab] = useState<'list' | 'read' | 'publish'>('list');
  const [auto, setAuto] = useState(readAuto);
  const toggleAuto = (on: boolean) => {
    setAuto(on);
    try {
      localStorage.setItem(AUTO_KEY, on ? 'on' : 'off');
    } catch {
      /* stockage indisponible : réglage gardé pour cette visite */
    }
  };

  return (
    <main className="quick">
      <h1>{t('quick.title')}</h1>
      <div className="quick-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'list'} className={tab === 'list' ? 'on' : ''} onClick={() => setTab('list')}>
          {t('quick.tab.list')}
        </button>
        <button role="tab" aria-selected={tab === 'read'} className={tab === 'read' ? 'on' : ''} onClick={() => setTab('read')}>
          {t('quick.tab.read')}
        </button>
        <button role="tab" aria-selected={tab === 'publish'} className={tab === 'publish' ? 'on' : ''} onClick={() => setTab('publish')}>
          {t('quick.tab.publish')}
        </button>
      </div>
      {!canAct && <p className="error" role="alert">{t('quick.needAdmin')}</p>}
      {canAct && (
        <label className="quick-auto">
          <input type="checkbox" checked={auto} onChange={(e) => toggleAuto(e.target.checked)} />
          <span>{t('quick.auto.label')}<small>{t('quick.auto.help')}</small></span>
        </label>
      )}
      {canAct && auto && <AutoPublisher bank={bank} />}
      {tab === 'list' && <ListTab bank={bank} disabled={!canAct} auto={canAct && auto} />}
      {tab === 'read' && <ReadTab bank={bank} disabled={!canAct} auto={canAct && auto} />}
      {tab === 'publish' && <PublishTab bank={bank} disabled={!canAct} />}
    </main>
  );
}

type Bank = ReturnType<typeof useAuth>['adapter']['questions'];

/** À l'ouverture : met en ligne toutes les questions relues dont le délai est passé. */
function AutoPublisher({ bank }: { bank: Bank }) {
  const t = useT();
  const [state, setState] = useState<{ phase: 'scan' | 'publish' | 'done'; done: number; total: number; published: number; waiting: number; failed: number }>(
    { phase: 'scan', done: 0, total: 0, published: 0, waiting: 0, failed: 0 },
  );
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await scanPublishable(bank, (done, total) => live && setState((s) => ({ ...s, done, total })));
        if (!live) return;
        setState((s) => ({ ...s, phase: 'publish', done: 0, total: r.ready.length, waiting: r.waiting }));
        let published = 0;
        let failed = 0;
        let n = 0;
        await pool(r.ready, 3, async (d) => {
          try {
            await publish(bank, d);
            published++;
          } catch (e) {
            failed++;
            if (live) setError((prev) => prev ?? questionBankErrorCode(e));
          }
          if (live) setState((s) => ({ ...s, done: ++n }));
        });
        if (live) setState((s) => ({ ...s, phase: 'done', published, failed }));
      } catch (e) {
        if (live) setError(questionBankErrorCode(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [bank]);
  const n = (k: AdminMessageKey, v: number) => t(k).replace('{n}', String(v));
  return (
    <div className="quick-banner" role="status">
      {state.phase === 'scan' && <>🔎 {t('quick.auto.scanning')} {state.total > 0 && `${state.done} / ${state.total}`}</>}
      {state.phase === 'publish' && <>🚀 {n('quick.auto.publishing', state.total)} {state.done} / {state.total}</>}
      {state.phase === 'done' && (
        <>
          {state.published > 0 ? <>🎉 {n('quick.auto.published', state.published)}</> : <>✔️ {t('quick.auto.nothing')}</>}
          {state.waiting > 0 && <> · ⏳ {n('quick.auto.waiting', state.waiting)}</>}
          {state.failed > 0 && <> · {n('quick.publish.failed', state.failed)}</>}
        </>
      )}
      {error && <span className="error"> {t(errorKey(error))}</span>}
    </div>
  );
}

function ReadTab({ bank, disabled, auto }: { bank: Bank; disabled: boolean; auto: boolean }) {
  const t = useT();
  const { locale } = useContext(LocaleContext);
  const queue = useMemo(() => new ReviewQueue(bank), [bank]);
  const [current, setCurrent] = useState<AdminQuestionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState({ ok: 0, ko: 0, skipped: 0 });
  const [problemOpen, setProblemOpen] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [details, setDetails] = useState('');
  const [cats, setCats] = useState<QuestionCategory[]>([]);
  const [flash, setFlash] = useState<'ok' | 'ko' | null>(null);
  const prefetch = useRef<Promise<AdminQuestionDetail | null> | null>(null);

  useEffect(() => {
    bank.categories().then(setCats, () => {});
  }, [bank]);

  const advance = useCallback(async () => {
    setLoading(true);
    setError(null);
    setProblemOpen(false);
    setProblem(null);
    setDetails('');
    try {
      const next = await (prefetch.current ?? queue.next());
      setCurrent(next);
      // Prépare la suivante pendant la lecture : le clic suivant est immédiat.
      prefetch.current = next ? queue.next() : null;
      prefetch.current?.catch(() => {});
    } catch (e) {
      prefetch.current = null;
      setError(questionBankErrorCode(e));
    } finally {
      setLoading(false);
    }
  }, [queue]);

  useEffect(() => {
    void advance();
  }, [advance]);

  const act = useCallback(async (kind: 'ok' | 'ko' | 'skip') => {
    if (!current || busy) return;
    if (kind === 'ko' && !problem) {
      setProblemOpen(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (kind === 'ok') {
        const r = await approve(bank, current);
        // Sans délai de relecture à froid, la question part en ligne tout de suite.
        if (auto && readyToPublish(r)) await publish(bank, r);
      }
      if (kind === 'ko') await reject(bank, current, problem!, t(`quick.problem.${problem!}` as AdminMessageKey), details);
      if (kind === 'skip') queue.skip(current.question.id);
      setDone((d) => ({ ...d, [kind === 'skip' ? 'skipped' : kind]: d[kind === 'skip' ? 'skipped' : kind] + 1 }));
      if (kind !== 'skip') {
        setFlash(kind);
        window.setTimeout(() => setFlash(null), 700);
      }
      await advance();
    } catch (e) {
      setError(questionBankErrorCode(e));
    } finally {
      setBusy(false);
    }
  }, [advance, auto, bank, busy, current, details, problem, queue, t]);

  // Raccourcis : 1 = juste, 2 = erreur, 3 ou Espace = je ne sais pas.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (disabled || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.key === '1') void act('ok');
      else if (e.key === '2') void act('ko');
      else if (e.key === '3' || e.key === ' ') {
        e.preventDefault();
        void act('skip');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [act, disabled]);

  const score = (
    <p className="quick-score" aria-live="polite">
      ✅ {done.ok} · ✏️ {done.ko} · ⏭️ {done.skipped}
      {queue.remaining !== null && <> · {t('quick.left').replace('{n}', String(queue.remaining))}</>}
    </p>
  );

  if (loading && !current) return <p className="card">{t('common.loading')}</p>;
  if (!current) {
    return (
      <div className="card quick-empty">
        <p className="quick-big">🎉 {t('quick.allDone')}</p>
        {score}
        <p>{t('quick.allDoneHelp')}</p>
      </div>
    );
  }

  const q = current.question;
  const fr = locale === 'fr';
  const cat = cats.find((c) => c.key === q.category_key);
  const notes = splitNotes(q.editor_notes);
  const correct = current.options.find((o) => o.is_correct);

  return (
    <div className={`quick-card ${flash ? `flash-${flash}` : ''}`}>
      {score}
      <p className="quick-tags">
        {cat && <span>{fr ? cat.nameFr : cat.nameEn}</span>}
        <span>{t(`questions.difficulty.${q.difficulty}`)}</span>
        {q.region_code && <span>{q.region_code}</span>}
        <span className="muted">{q.ref}</span>
      </p>

      <h2 className="quick-prompt">{q.prompt_fr}</h2>
      <p className="quick-en"><span className="quick-lang">EN</span> {q.prompt_en}</p>

      <ol className="quick-options">
        {current.options.map((o) => (
          <li key={o.id} className={o.is_correct ? 'right' : ''}>
            <span className="quick-mark" aria-hidden="true">{o.is_correct ? '✅' : '❌'}</span>
            <span>
              {o.label_fr}
              {(o.label_en ?? '').trim() !== (o.label_fr ?? '').trim() && <small><span className="quick-lang">EN</span> {o.label_en}</small>}
            </span>
            {o.is_correct && <span className="sr-only">{t('quick.correct')}</span>}
          </li>
        ))}
      </ol>

      {(q.explanation_fr || q.fact_fr) && (
        <div className="quick-why">
          {q.explanation_fr && <p><strong>{t('quick.why')}</strong> {q.explanation_fr}</p>}
          {q.fact_fr && <p><strong>{t('quick.fact')}</strong> {q.fact_fr}</p>}
          {(q.explanation_en || q.fact_en) && <p className="muted"><span className="quick-lang">EN</span> {[q.explanation_en, q.fact_en].filter(Boolean).join(' ')}</p>}
        </div>
      )}

      {notes.check && <p className="quick-warn">⚠️ <strong>{t('quick.check')}</strong> {notes.check}</p>}

      <div className="quick-source">
        <p><strong>{t('quick.source')}</strong></p>
        {notes.evidence && <blockquote>« {notes.evidence} »</blockquote>}
        <ul>
          {current.sources.map((s) => (
            <li key={s.source_id}>
              {s.url ? <a href={s.url} target="_blank" rel="noreferrer noopener">{s.title ?? s.url} ↗</a> : (s.title ?? s.source_id)}
            </li>
          ))}
        </ul>
      </div>

      {error && <p role="alert" className="error">{t(errorKey(error))}</p>}

      {problemOpen ? (
        <div className="quick-problem" role="group" aria-label={t('quick.whatsWrong')}>
          <p className="quick-big">{t('quick.whatsWrong')}</p>
          <div className="quick-chips">
            {PROBLEMS.map((p) => (
              <button key={p} type="button" className={problem === p ? 'on' : ''} onClick={() => setProblem(p)}>
                {t(`quick.problem.${p}` as AdminMessageKey)}
              </button>
            ))}
          </div>
          <label>
            {t('quick.details')}
            <textarea rows={2} maxLength={1500} value={details} onChange={(e) => setDetails(e.target.value)} />
          </label>
          <div className="quick-buttons">
            <button type="button" className="quick-ko" disabled={busy || !problem || (problem === 'other' && !details.trim())} onClick={() => void act('ko')}>
              {t('quick.send')}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => { setProblemOpen(false); setProblem(null); }}>
              {t('quick.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <div className="quick-buttons">
          <button type="button" className="quick-ok" disabled={disabled || busy} onClick={() => void act('ok')}>
            ✅ {t('quick.ok')}<small>{t('quick.okHelp').replace('{answer}', correct?.label_fr ?? '')}</small>
          </button>
          <button type="button" className="quick-ko" disabled={disabled || busy} onClick={() => void act('ko')}>
            ✏️ {t('quick.ko')}<small>{t('quick.koHelp')}</small>
          </button>
          <button type="button" className="quick-skip" disabled={busy} onClick={() => void act('skip')}>
            ⏭️ {t('quick.skip')}<small>{t('quick.skipHelp')}</small>
          </button>
        </div>
      )}
      <p className="muted quick-keys">{t('quick.keys')}</p>
    </div>
  );
}

function PublishTab({ bank, disabled }: { bank: Bank; disabled: boolean }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'scanning' | 'scanned' | 'publishing' | 'done'>('idle');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [ready, setReady] = useState<AdminQuestionDetail[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [result, setResult] = useState({ ok: 0, failed: 0 });
  const [error, setError] = useState<string | null>(null);

  async function scan() {
    setState('scanning');
    setError(null);
    try {
      const r = await scanPublishable(bank, (done, total) => setProgress({ done, total }));
      setReady(r.ready);
      setWaiting(r.waiting);
      setState('scanned');
    } catch (e) {
      setError(questionBankErrorCode(e));
      setState('idle');
    }
  }

  async function publishAll() {
    setState('publishing');
    setProgress({ done: 0, total: ready.length });
    let ok = 0;
    let failed = 0;
    let firstError: string | null = null;
    let n = 0;
    await pool(ready, 3, async (d) => {
      try {
        await publish(bank, d);
        ok++;
      } catch (e) {
        failed++;
        firstError ??= questionBankErrorCode(e);
      }
      setProgress({ done: ++n, total: ready.length });
    });
    setResult({ ok, failed });
    setError(firstError);
    setState('done');
  }

  return (
    <div className="card quick-publish">
      <p className="quick-big">{t('quick.publish.intro')}</p>
      <p>{t('quick.publish.help')}</p>
      {state === 'idle' && <button type="button" className="quick-ok" onClick={() => void scan()}>🔎 {t('quick.publish.scan')}</button>}
      {(state === 'scanning' || state === 'publishing') && (
        <div>
          <progress max={progress.total || 1} value={progress.done} />
          <p>{progress.done} / {progress.total}</p>
        </div>
      )}
      {state === 'scanned' && (
        <>
          <p className="quick-big">{t('quick.publish.ready').replace('{n}', String(ready.length))}</p>
          {waiting > 0 && <p>⏳ {t('quick.publish.waiting').replace('{n}', String(waiting))}</p>}
          {ready.length > 0 && (
            <>
              <p className="quick-warn">{t('quick.publish.warning')}</p>
              <button type="button" className="quick-ok" disabled={disabled} onClick={() => void publishAll()}>
                🚀 {t('quick.publish.go').replace('{n}', String(ready.length))}
              </button>
            </>
          )}
          <button type="button" className="secondary" onClick={() => void scan()}>{t('quick.publish.rescan')}</button>
        </>
      )}
      {state === 'done' && (
        <>
          <p className="quick-big">🎉 {t('quick.publish.done').replace('{n}', String(result.ok))}</p>
          {result.failed > 0 && <p className="error">{t('quick.publish.failed').replace('{n}', String(result.failed))}</p>}
          <button type="button" className="secondary" onClick={() => void scan()}>{t('quick.publish.rescan')}</button>
        </>
      )}
      {error && <p role="alert" className="error">{t(errorKey(error))}</p>}
    </div>
  );
}
