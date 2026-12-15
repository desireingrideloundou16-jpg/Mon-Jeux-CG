import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { questionBankErrorCode, type AdminQuestionDetail } from '@jcc/shared';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import type { QuestionBank, QuestionCategory } from '../questions/bank';
import { errorKey } from '../questions/ui';
import { PROBLEMS, approve, loadBatch, pool, publish, readyToPublish, reject, splitNotes, type Problem } from './quickReview';

type Mark = { kind: 'ok' } | { kind: 'skip' } | { kind: 'ko'; problem: Problem | null; details: string };
type Outcome = 'published' | 'approved' | 'rejected' | 'failed';

const PAGE = 20;

/**
 * Vue en liste : 20 questions par page. On marque seulement celles qui posent problème,
 * puis un seul bouton valide (et publie) toutes les autres de la page.
 */
export function ListTab({ bank, disabled, auto }: { bank: QuestionBank; disabled: boolean; auto: boolean }) {
  const t = useT();
  const { locale } = useContext(LocaleContext);
  const [items, setItems] = useState<AdminQuestionDetail[] | null>(null);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const [totals, setTotals] = useState({ published: 0, approved: 0, rejected: 0, failed: 0 });
  const [left, setLeft] = useState<number | null>(null);
  const [cats, setCats] = useState<QuestionCategory[]>([]);
  const skipped = useRef(new Set<string>());
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bank.categories().then(setCats, () => {});
  }, [bank]);

  const load = useCallback(async () => {
    setItems(null);
    setError(null);
    try {
      const r = await loadBatch(bank, PAGE, skipped.current);
      setItems(r.items);
      setLeft(r.remaining);
      setMarks({});
    } catch (e) {
      setError(questionBankErrorCode(e));
      setItems([]);
    }
  }, [bank]);

  useEffect(() => {
    void load();
  }, [load]);

  const mark = (id: string, m: Mark | null) =>
    setMarks((all) => {
      const next = { ...all };
      if (m) next[id] = m;
      else delete next[id];
      return next;
    });

  const markOf = (id: string): Mark => marks[id] ?? { kind: 'ok' };
  const list = items ?? [];
  const toApprove = list.filter((d) => markOf(d.question.id).kind === 'ok');
  const toReject = list.filter((d) => markOf(d.question.id).kind === 'ko');
  const incomplete = toReject.some((d) => {
    const m = markOf(d.question.id) as Extract<Mark, { kind: 'ko' }>;
    return !m.problem || (m.problem === 'other' && !m.details.trim());
  });

  async function submit() {
    setBusy(true);
    setError(null);
    const work = [...toApprove, ...toReject];
    setProgress({ done: 0, total: work.length });
    const add = { published: 0, approved: 0, rejected: 0, failed: 0 };
    let n = 0;
    let firstError: string | null = null;
    await pool(work, 3, async (d) => {
      const m = markOf(d.question.id);
      let outcome: Outcome;
      try {
        if (m.kind === 'ko') {
          await reject(bank, d, m.problem!, t(`quick.problem.${m.problem!}` as AdminMessageKey), m.details);
          outcome = 'rejected';
        } else {
          const r = await approve(bank, d);
          if (auto && readyToPublish(r)) {
            await publish(bank, r);
            outcome = 'published';
          } else outcome = 'approved';
        }
      } catch (e) {
        outcome = 'failed';
        firstError ??= questionBankErrorCode(e);
      }
      add[outcome]++;
      setProgress({ done: ++n, total: work.length });
    });
    for (const d of list) if (markOf(d.question.id).kind === 'skip') skipped.current.add(d.question.id);
    setTotals((x) => ({ published: x.published + add.published, approved: x.approved + add.approved, rejected: x.rejected + add.rejected, failed: x.failed + add.failed }));
    setError(firstError);
    setBusy(false);
    top.current?.scrollIntoView({ behavior: 'smooth' });
    await load();
  }

  const n = (k: AdminMessageKey, v: number) => t(k).replace('{n}', String(v));

  return (
    <div ref={top} className="quick-list">
      <p className="quick-score" aria-live="polite">
        🚀 {totals.published} · ✅ {totals.approved} · ✏️ {totals.rejected}
        {totals.failed > 0 && <> · ⚠️ {totals.failed}</>}
        {left !== null && <> · {n('quick.left', left)}</>}
      </p>
      <p className="quick-list-help">{t('quick.list.help')}</p>
      {error && <p role="alert" className="error">{t(errorKey(error))}</p>}
      {items === null && <p className="card">{t('common.loading')}</p>}
      {items && items.length === 0 && (
        <div className="card quick-empty"><p className="quick-big">🎉 {t('quick.allDone')}</p></div>
      )}
      {list.map((d, i) => {
        const q = d.question;
        const m = markOf(q.id);
        const notes = splitNotes(q.editor_notes);
        const cat = cats.find((c) => c.key === q.category_key);
        return (
          <article key={q.id} className={`quick-row mark-${m.kind}`} aria-label={`${i + 1}. ${q.prompt_fr}`}>
            <p className="quick-tags">
              <strong>{i + 1}.</strong>
              {cat && <span>{locale === 'fr' ? cat.nameFr : cat.nameEn}</span>}
              <span>{t(`questions.difficulty.${q.difficulty}`)}</span>
              <span className="muted">{q.ref}</span>
            </p>
            <h3>{q.prompt_fr}</h3>
            <p className="quick-en"><span className="quick-lang">EN</span> {q.prompt_en}</p>
            <ul className="quick-mini">
              {d.options.map((o) => (
                <li key={o.id} className={o.is_correct ? 'right' : ''}>
                  {o.is_correct ? '✅' : '❌'} {o.label_fr}
                  {(o.label_en ?? '').trim() !== (o.label_fr ?? '').trim() && <small> · EN {o.label_en}</small>}
                </li>
              ))}
            </ul>
            {notes.evidence && (
              <p className="quick-proof">
                <strong>{t('quick.source')}</strong> « {notes.evidence} »{' '}
                {d.sources.filter((s) => s.url).slice(0, 2).map((s) => (
                  <a key={s.source_id} href={s.url!} target="_blank" rel="noreferrer noopener">{t('quick.list.open')} ↗</a>
                ))}
              </p>
            )}
            {notes.check && <p className="quick-warn">⚠️ <strong>{t('quick.check')}</strong> {notes.check}</p>}

            <div className="quick-row-buttons" role="group">
              <button type="button" className={m.kind === 'ok' ? 'on ok' : ''} disabled={busy} onClick={() => mark(q.id, null)}>✅ {t('quick.ok')}</button>
              <button type="button" className={m.kind === 'ko' ? 'on ko' : ''} disabled={busy}
                onClick={() => mark(q.id, { kind: 'ko', problem: null, details: '' })}>✏️ {t('quick.ko')}</button>
              <button type="button" className={m.kind === 'skip' ? 'on skip' : ''} disabled={busy} onClick={() => mark(q.id, { kind: 'skip' })}>⏭️ {t('quick.skip')}</button>
            </div>
            {m.kind === 'ko' && (
              <div className="quick-problem">
                <div className="quick-chips">
                  {PROBLEMS.map((p) => (
                    <button key={p} type="button" className={m.problem === p ? 'on' : ''} onClick={() => mark(q.id, { ...m, problem: p })}>
                      {t(`quick.problem.${p}` as AdminMessageKey)}
                    </button>
                  ))}
                </div>
                <textarea rows={2} maxLength={1500} placeholder={t('quick.details')} value={m.details}
                  onChange={(e) => mark(q.id, { ...m, details: e.target.value })} />
              </div>
            )}
          </article>
        );
      })}
      {list.length > 0 && (
        <div className="quick-submit">
          {busy ? (
            <>
              <progress max={progress.total || 1} value={progress.done} />
              <p>{progress.done} / {progress.total}</p>
            </>
          ) : (
            <>
              {incomplete && <p className="error">{t('quick.list.incomplete')}</p>}
              <button type="button" className="quick-ok" disabled={disabled || incomplete || toApprove.length + toReject.length === 0} onClick={() => void submit()}>
                {auto ? '🚀 ' : '✅ '}
                {n(auto ? 'quick.list.submitPublish' : 'quick.list.submit', toApprove.length)}
                {toReject.length > 0 && <small>{n('quick.list.andErrors', toReject.length)}</small>}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
