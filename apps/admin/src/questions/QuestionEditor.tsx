import { useCallback, useContext, useMemo, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import {
  EDITORIAL_DECISIONS,
  EDITORIAL_REVIEW_KINDS,
  QUESTION_DIFFICULTIES,
  QUESTION_FORMATS,
  QUESTION_IMAGE_TYPES,
  QUESTION_LIMITS,
  QUESTION_ORIGINS,
  REGION_CODES,
  REVIEW_VERDICTS,
  SOURCE_KINDS,
  availableTransitions,
  canEditQuestions,
  canReviewQuestions,
  emptyQuestionForm,
  formFromDetail,
  formPublicationIssues,
  formSaveIssues,
  formToPayload,
  optionsForFormat,
  questionBankErrorCode,
  type AdminQuestionDetail,
  type EditorialDecision,
  type EditorialReviewKind,
  type QuestionForm,
  type QuestionTextField,
  type ReviewVerdict,
  type SourceKind,
} from '@jcc/shared';
import { useAuth } from '../auth/AuthContext';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import type { SourceRecord } from '../geography/repository';
import type { QuestionBank } from './bank';
import { StatusBadge, errorKey, formatDate, type ReferenceData } from './ui';
import { QuestionHistory } from './QuestionHistory';
import { useMediaUrl } from '../useMediaUrl';

const fieldKey = (f: string) => `questions.field.${f}` as AdminMessageKey;

/**
 * Fiche d'une question : formulaire bilingue complet, circuit de validation, avis des
 * modérateurs et historique. Les contrôles affichés sont des pré-contrôles : le serveur
 * (fonctions admin_*, déclencheurs, RLS) décide.
 */
export function QuestionEditor({
  bank,
  initial,
  refs,
  onChanged,
  onClose,
  onSourceCreated,
}: {
  bank: QuestionBank;
  initial: AdminQuestionDetail | null;
  refs: ReferenceData;
  onChanged: () => void;
  onClose: () => void;
  onSourceCreated: (s: SourceRecord) => void;
}) {
  const t = useT();
  const { locale } = useContext(LocaleContext);
  const { session } = useAuth();
  const role = session?.role ?? null;
  const canEdit = canEditQuestions(role);

  const [detail, setDetail] = useState<AdminQuestionDetail | null>(initial);
  const [form, setForm] = useState<QuestionForm>(() => (initial ? formFromDetail(initial) : emptyQuestionForm()));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [verdict, setVerdict] = useState<ReviewVerdict>('comment');
  // Avis obligatoire (vérification factuelle, relecture bilingue) ou remarque libre ('general').
  const [reviewKind, setReviewKind] = useState<EditorialReviewKind | 'general'>('general');
  const [decision, setDecision] = useState<EditorialDecision>('approved');
  const [comment, setComment] = useState('');
  const [newSource, setNewSource] = useState<{ kind: SourceKind; title: string; url: string }>({ kind: 'book', title: '', url: '' });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  const q = detail?.question ?? null;
  const saved = useMemo(() => JSON.stringify(detail ? formFromDetail(detail) : emptyQuestionForm()), [detail]);
  const dirty = JSON.stringify(form) !== saved;
  const publicationIssues = formPublicationIssues(form);
  const name = (c: { nameFr: string | null; nameEn: string | null }) => (locale === 'fr' ? c.nameFr || c.nameEn : c.nameEn || c.nameFr) ?? '';
  const topCategories = refs.categories.filter((c) => !c.parentKey);
  const subCategories = refs.categories.filter((c) => c.parentKey && c.parentKey === form.category_key);
  const destinations = refs.destinations.filter((d) => !form.region_code || d.regionCode === form.region_code);

  const patch = (p: Partial<QuestionForm>) => {
    setForm((f) => ({ ...f, ...p }));
    setNotice(null);
  };

  async function run(fn: () => Promise<AdminQuestionDetail | void>, ok: AdminMessageKey): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await fn();
      if (r) {
        setDetail(r);
        setForm(formFromDetail(r));
      }
      setNotice(ok);
      setHistoryKey((k) => k + 1);
      onChanged();
      return true;
    } catch (e) {
      setError(questionBankErrorCode(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const issues = formSaveIssues(form);
    if (issues.length) {
      setError(issues[0]!);
      return;
    }
    void run(() => bank.save(formToPayload(form), q?.version ?? null), 'questions.saved');
  }

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const path = await bank.uploadImage(file);
      patch({ media_path: path });
      setNotice('questions.uploaded');
    } catch (err) {
      setError(questionBankErrorCode(err));
    } finally {
      setBusy(false);
    }
  }

  async function createSource() {
    if (!newSource.title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const s = await bank.createSource({ kind: newSource.kind, title: newSource.title.trim(), url: newSource.url.trim() || null });
      onSourceCreated(s);
      setNewSource({ kind: newSource.kind, title: '', url: '' });
      setNotice('questions.newSource.created');
    } catch (err) {
      setError(questionBankErrorCode(err));
    } finally {
      setBusy(false);
    }
  }

  function remove() {
    if (!q || !window.confirm(t('questions.deleteConfirm'))) return;
    void run(() => bank.deleteDraft(q.id), 'questions.deleted').then((ok) => ok && onClose());
  }

  const text = (field: QuestionTextField, max: number, rows = 0): ReactNode => (
    <label>
      {t(fieldKey(field))}
      {rows ? (
        <textarea rows={rows} value={form[field]} maxLength={max} onChange={(e) => patch({ [field]: e.target.value })} />
      ) : (
        <input value={form[field]} maxLength={max} onChange={(e) => patch({ [field]: e.target.value })} />
      )}
    </label>
  );

  const transitions = q ? availableTransitions(q.status, role) : [];
  const visualUrl = useCallback((p: string) => bank.visualUrl(p), [bank]);
  const imageUrl = useMediaUrl(visualUrl, form.media_path.trim() || null);

  return (
    <section className="editor" aria-labelledby="question-editor-title">
      <h2 id="question-editor-title">
        {q ? `${t('questions.editTitle')} ${q.ref}` : t('questions.createTitle')} {q && <StatusBadge status={q.status} />}{' '}
        {q && <span className="muted">v{q.version}</span>}
      </h2>
      {q && (
        <p className="muted meta">
          {t('questions.meta.created')} {formatDate(q.created_at, locale)} {t('questions.meta.by')} {q.created_by_email ?? '—'} ·{' '}
          {t('questions.meta.updated')} {formatDate(q.updated_at, locale)} {t('questions.meta.by')} {q.updated_by_email ?? '—'}
          {q.origin === 'human' && <> · {t('questions.meta.author')} {q.author_email ?? '—'}</>}
          {q.reviewed_by_email && <> · {t('questions.meta.reviewed')} {q.reviewed_by_email} ({formatDate(q.reviewed_at, locale)})</>}
          {q.published_at && <> · {t('questions.meta.published')} {formatDate(q.published_at, locale)}</>}
        </p>
      )}
      {form.origin !== 'human' && <p role="alert" className="error">{t('questions.aiWarning')}</p>}
      {detail && q && (
        <div className="editorial" role="group" aria-label={t('questions.editorial.title')}>
          <p>
            {t('questions.editorial.title')} {detail.editorial.version} : {t('questions.editorial.factual')} —{' '}
            <strong>{t(`questions.editorial.state.${detail.editorial.factual}`)}</strong> · {t('questions.editorial.bilingual')} —{' '}
            <strong>{t(`questions.editorial.state.${detail.editorial.bilingual}`)}</strong>
          </p>
          {detail.editorial.solo?.mode && q.status === 'in_review' && <p className="muted">{t('questions.solo.mode')}</p>}
          {detail.editorial.solo?.pending && (
            <div className="notice" role="status">
              {t('questions.solo.pending')}{' '}
              {canEdit && (
                <button type="button" className="secondary" disabled={busy}
                  onClick={() => void run(() => bank.confirmSolo(q.id, q.version), 'questions.solo.confirmed')}>
                  {t('questions.solo.confirm')}
                </button>
              )}
            </div>
          )}
          {detail.editorial.beta_unreviewed?.at && (
            <p role="alert" className="error">
              {t('questions.beta.state')
                .replace('{at}', formatDate(detail.editorial.beta_unreviewed.at, locale))
                .replace('{by}', detail.editorial.beta_unreviewed.by_email ?? '—')}
            </p>
          )}
          {detail.editorial.beta_unreviewed?.auto_check && (
            <p className="muted">
              {t('questions.beta.autoCheck')
                .replace('{result}', t(detail.editorial.beta_unreviewed.auto_check.ok ? 'questions.beta.ok' : 'questions.beta.ko'))
                .replace('{tool}', detail.editorial.beta_unreviewed.auto_check.tool)
                .replace('{at}', formatDate(detail.editorial.beta_unreviewed.auto_check.checked_at, locale))}
            </p>
          )}
          {detail.editorial.solo?.confirmed_by_email && (
            <p className="muted">{t('questions.solo.confirmedBy')} {detail.editorial.solo.confirmed_by_email}</p>
          )}
          {canEdit && q.status === 'in_review' && detail.editorial.blockers.length > 0 && (
            <div className="notice">
              {t('questions.editorial.blocked')}
              <ul>{detail.editorial.blockers.map((b) => <li key={b}>{t(errorKey(b))}</li>)}</ul>
            </div>
          )}
        </div>
      )}
      {detail && (detail.usage.attempts > 0 || detail.usage.in_progress > 0) && (
        <p className="notice">
          {t('questions.usage')} {detail.usage.attempts} — {t('questions.usage.inProgress')} {detail.usage.in_progress}. {t('questions.usage.help')}
        </p>
      )}

      <form onSubmit={save} noValidate aria-label={q ? q.ref : t('questions.createTitle')}>
        <fieldset disabled={!canEdit || busy}>
          <h3>{t('questions.section.classification')}</h3>
          <div className="two">
            <label>
              {t('questions.field.format')}
              <select value={form.format} onChange={(e) => {
                const format = e.target.value as QuestionForm['format'];
                patch({ format, options: optionsForFormat(format, form.options) });
              }}>
                {QUESTION_FORMATS.map((f) => <option key={f} value={f}>{t(`questions.format.${f}`)}</option>)}
              </select>
            </label>
            <label>
              {t('questions.field.difficulty')}
              <select value={form.difficulty} onChange={(e) => patch({ difficulty: e.target.value as QuestionForm['difficulty'] })}>
                {QUESTION_DIFFICULTIES.map((d) => <option key={d} value={d}>{t(`questions.difficulty.${d}`)}</option>)}
              </select>
            </label>
          </div>
          <div className="two">
            <label>
              {t('questions.field.category_key')}
              <select value={form.category_key} onChange={(e) => patch({ category_key: e.target.value, subcategory_key: '' })}>
                <option value="">{t('questions.field.chooseSource')}</option>
                {topCategories.map((c) => <option key={c.key} value={c.key} disabled={!c.isActive}>{name(c)}</option>)}
              </select>
            </label>
            <label>
              {t('questions.field.subcategory_key')}
              <select value={form.subcategory_key} onChange={(e) => patch({ subcategory_key: e.target.value })}>
                <option value="">{t('questions.none')}</option>
                {subCategories.map((c) => <option key={c.key} value={c.key} disabled={!c.isActive}>{name(c)}</option>)}
              </select>
            </label>
          </div>
          <div className="two">
            <label>
              {t('questions.field.region_code')}
              <select value={form.region_code} onChange={(e) => patch({ region_code: e.target.value, destination_id: '' })}>
                <option value="">{t('questions.none')}</option>
                {REGION_CODES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label>
              {t('questions.field.destination_id')}
              <select value={form.destination_id} onChange={(e) => patch({ destination_id: e.target.value })} aria-describedby="region-help">
                <option value="">{t('questions.none')}</option>
                {destinations.map((d) => <option key={d.id} value={d.id}>{`${d.regionCode} · ${name(d)}`}</option>)}
              </select>
              <small id="region-help" className="muted">{t('questions.field.regionHelp')}</small>
            </label>
          </div>
          <label>
            {t('questions.field.origin')}
            <select value={form.origin} disabled={!!q} onChange={(e) => patch({ origin: e.target.value as QuestionForm['origin'] })} aria-describedby="origin-help">
              {QUESTION_ORIGINS.map((o) => <option key={o} value={o}>{t(`questions.origin.${o}`)}</option>)}
            </select>
            <small id="origin-help" className="muted">{t('questions.field.originHelp')}</small>
          </label>

          <h3>{t('questions.section.content')}</h3>
          <div className="two">{text('prompt_fr', QUESTION_LIMITS.prompt, 2)}{text('prompt_en', QUESTION_LIMITS.prompt, 2)}</div>

          <h3>{t('questions.section.options')}</h3>
          <p className="muted">{t('questions.field.optionsHelp')}</p>
          {form.options.map((o, i) => (
            <div className="option-row" key={o.position} role="group" aria-label={`${t('questions.field.option')} ${o.position}`}>
              <strong>{o.position}</strong>
              <label>
                {t('questions.field.optionFr')}
                <input value={o.label_fr} maxLength={QUESTION_LIMITS.option}
                  onChange={(e) => patch({ options: form.options.map((x, j) => (j === i ? { ...x, label_fr: e.target.value } : x)) })} />
              </label>
              <label>
                {t('questions.field.optionEn')}
                <input value={o.label_en} maxLength={QUESTION_LIMITS.option}
                  onChange={(e) => patch({ options: form.options.map((x, j) => (j === i ? { ...x, label_en: e.target.value } : x)) })} />
              </label>
              <label className="check">
                <input type="radio" name="correct-option" checked={o.is_correct}
                  onChange={() => patch({ options: form.options.map((x, j) => ({ ...x, is_correct: j === i })) })} />
                {t('questions.field.correct')}
              </label>
            </div>
          ))}

          <div className="two">{text('explanation_fr', QUESTION_LIMITS.explanation, 3)}{text('explanation_en', QUESTION_LIMITS.explanation, 3)}</div>
          <div className="two">{text('fact_fr', QUESTION_LIMITS.fact, 3)}{text('fact_en', QUESTION_LIMITS.fact, 3)}</div>
          <div className="two">{text('hint_fr', QUESTION_LIMITS.hint)}{text('hint_en', QUESTION_LIMITS.hint)}</div>

          <h3>{t('questions.section.media')}</h3>
          <label>
            {t('questions.field.image')}
            <input type="file" accept={Object.keys(QUESTION_IMAGE_TYPES).join(',')} onChange={(e) => void upload(e)} aria-describedby="q-image-help" />
            <small id="q-image-help" className="muted">{t('questions.field.imageHelp')}</small>
          </label>
          {form.media_path && (
            <div className="media-row">
              {imageUrl && <img className="question-image" src={imageUrl} alt={form.media_alt_fr || form.media_alt_en} />}
              <code>{form.media_path}</code>
              <button type="button" className="secondary" onClick={() => patch({ media_path: '' })}>{t('questions.field.removeImage')}</button>
            </div>
          )}
          <div className="two">{text('media_alt_fr', QUESTION_LIMITS.alt)}{text('media_alt_en', QUESTION_LIMITS.alt)}</div>
          <div className="two">{text('media_caption_fr', QUESTION_LIMITS.caption)}{text('media_caption_en', QUESTION_LIMITS.caption)}</div>
          <div className="two">{text('media_credit', QUESTION_LIMITS.credit)}{text('media_license', QUESTION_LIMITS.license)}</div>
          <div className="two">
            <label>
              {t('questions.field.media_source_id')}
              <select value={form.media_source_id} onChange={(e) => patch({ media_source_id: e.target.value })}>
                <option value="">{t('questions.none')}</option>
                {refs.sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={form.media_rights_verified} onChange={(e) => patch({ media_rights_verified: e.target.checked })} />
              {t('questions.field.media_rights_verified')}
            </label>
          </div>

          <h3>{t('questions.section.sources')}</h3>
          {form.sources.map((s, i) => (
            <div className="two source-row" key={i} role="group" aria-label={`${t('questions.field.source')} ${i + 1}`}>
              <label>
                {t('questions.field.source')}
                <select value={s.source_id} onChange={(e) => patch({ sources: form.sources.map((x, j) => (j === i ? { ...x, source_id: e.target.value } : x)) })}>
                  <option value="">{t('questions.field.chooseSource')}</option>
                  {refs.sources.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
                </select>
              </label>
              <label>
                {t('questions.field.locator')}
                <input value={s.locator} maxLength={QUESTION_LIMITS.locator}
                  onChange={(e) => patch({ sources: form.sources.map((x, j) => (j === i ? { ...x, locator: e.target.value } : x)) })} />
              </label>
              <button type="button" className="secondary" onClick={() => patch({ sources: form.sources.filter((_, j) => j !== i) })}>
                {t('questions.field.removeSource')}
              </button>
            </div>
          ))}
          <div>
            <button type="button" className="secondary" onClick={() => patch({ sources: [...form.sources, { source_id: '', locator: '' }] })}>
              {t('questions.field.addSource')}
            </button>
          </div>
          {canEdit && (
            <details>
              <summary>{t('questions.newSource.title')}</summary>
              <div className="two">
                <label>
                  {t('questions.newSource.name')}
                  <input value={newSource.title} maxLength={300} onChange={(e) => setNewSource({ ...newSource, title: e.target.value })} />
                </label>
                <label>
                  {t('questions.newSource.url')}
                  <input type="url" value={newSource.url} onChange={(e) => setNewSource({ ...newSource, url: e.target.value })} />
                </label>
                <label>
                  {t('questions.newSource.kind')}
                  <select value={newSource.kind} onChange={(e) => setNewSource({ ...newSource, kind: e.target.value as SourceKind })}>
                    {SOURCE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                </label>
              </div>
              <button type="button" className="secondary" disabled={!newSource.title.trim()} onClick={() => void createSource()}>
                {t('questions.newSource.create')}
              </button>
            </details>
          )}

          <div className="two">{text('valid_as_of', 10)}{text('editor_notes', 2000, 2)}</div>
        </fieldset>

        <div className={publicationIssues.length ? 'issues' : 'issues ok'} aria-live="polite">
          {publicationIssues.length ? (
            <>
              <strong>{t('questions.issues.title')}</strong>
              <ul>{publicationIssues.map((i) => <li key={i}>{t(errorKey(i))}</li>)}</ul>
            </>
          ) : (
            <span>{t('questions.issues.none')}</span>
          )}
        </div>

        {error && <p role="alert" className="error">{t(errorKey(error))}</p>}
        {notice && <p role="status" className="notice">{t(notice)}</p>}
        {canEdit && q && dirty && transitions.length > 0 && <p className="muted">{t('questions.unsaved')}</p>}

        <div className="actions">
          {canEdit && <button type="submit" disabled={busy || (!!q && !dirty)}>{t('questions.save')}</button>}
          {q && transitions.map((s) => (
            <button
              key={s}
              type="button"
              className={s === 'archived' ? 'danger' : s === 'draft' ? 'secondary' : undefined}
              disabled={
                busy || dirty || ((s === 'validated' || s === 'published') && publicationIssues.length > 0)
                // Pré-contrôle seulement : le serveur refuse de toute façon (migration 0031).
                || (s === 'validated' && (detail?.editorial.blockers.length ?? 0) > 0)
              }
              onClick={() => void run(() => bank.setStatus(q.id, s, q.version), 'questions.statusChanged')}
            >
              {t(`questions.to.${s}`)}
            </button>
          ))}
          {canEdit && q?.status === 'draft' && (
            <button type="button" className="danger" disabled={busy} onClick={remove}>{t('questions.delete')}</button>
          )}
          <button type="button" className="secondary" onClick={onClose}>{t('questions.close')}</button>
        </div>
      </form>

      {detail && canReviewQuestions(role) && (
        <section aria-labelledby="reviews-title">
          <h3 id="reviews-title">{t('questions.reviews.title')}</h3>
          {detail.reviews.length === 0 && <p className="muted">{t('questions.reviews.empty')}</p>}
          <ul className="reviews">
            {detail.reviews.map((r) => (
              <li key={r.id}>
                {r.kind && <>{t(`questions.reviews.kind.${r.kind}`)} : </>}
                <strong>{t(`questions.verdict.${r.verdict}`)}</strong> — {r.reviewer_email ?? '—'}, {formatDate(r.created_at, locale)} (
                {t('questions.reviews.version')} {r.version}){r.comment && <p>{r.comment}</p>}
              </li>
            ))}
          </ul>
          <form
            className="review-form"
            onSubmit={(e) => {
              e.preventDefault();
              const id = detail.question.id;
              const add = () =>
                reviewKind === 'general'
                  ? bank.addReview(id, verdict, comment)
                  : bank.addEditorialReview(id, detail.question.version, reviewKind, decision, comment);
              void run(add, 'questions.reviews.added').then((ok) => ok && setComment(''));
            }}
          >
            <label>
              {t('questions.reviews.kind')}
              <select value={reviewKind} onChange={(e) => setReviewKind(e.target.value as EditorialReviewKind | 'general')}>
                <option value="general">{t('questions.reviews.kind.general')}</option>
                {EDITORIAL_REVIEW_KINDS.map((k) => <option key={k} value={k}>{t(`questions.reviews.kind.${k}`)}</option>)}
              </select>
            </label>
            {reviewKind === 'general' ? (
              <label>
                {t('questions.reviews.verdict')}
                <select value={verdict} onChange={(e) => setVerdict(e.target.value as ReviewVerdict)}>
                  {REVIEW_VERDICTS.map((v) => <option key={v} value={v}>{t(`questions.verdict.${v}`)}</option>)}
                </select>
              </label>
            ) : (
              <label>
                {t('questions.reviews.decision')}
                <select value={decision} onChange={(e) => setDecision(e.target.value as EditorialDecision)}>
                  {EDITORIAL_DECISIONS.map((v) => <option key={v} value={v}>{t(`questions.decision.${v}`)}</option>)}
                </select>
              </label>
            )}
            <label>
              {t('questions.reviews.comment')}
              <textarea rows={2} value={comment} maxLength={2000} onChange={(e) => setComment(e.target.value)} />
            </label>
            <button type="submit" disabled={busy}>{t('questions.reviews.add')}</button>
          </form>
        </section>
      )}

      {detail && (
        <section>
          <button type="button" className="secondary" onClick={() => setHistoryOpen((o) => !o)} aria-expanded={historyOpen}>
            {t(historyOpen ? 'questions.history.hide' : 'questions.history.show')}
          </button>
          {historyOpen && <QuestionHistory key={historyKey} bank={bank} id={detail.question.id} refs={refs} />}
        </section>
      )}
    </section>
  );
}
