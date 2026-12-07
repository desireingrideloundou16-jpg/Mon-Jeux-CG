import { useContext, useState, type FormEvent } from 'react';
import { questionBankErrorCode } from '@jcc/shared';
import { LocaleContext, useT } from '../i18n';
import type { CategoryInput, QuestionBank, QuestionCategory } from './bank';
import { errorKey } from './ui';

const KEY_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
const EMPTY: CategoryInput = { key: '', parentKey: null, nameFr: '', nameEn: '', sortOrder: 0, isActive: true };

/**
 * Catégories et sous-catégories (deux niveaux, migration 0007).
 * Lecture : modérateur et plus. Création, renommage, ordre, activation : administrateur et plus
 * (RLS quiz_categories_admin_write ; chaque changement est journalisé par la base).
 * L'identifiant et le parent sont définitifs ; une catégorie désactivée n'est plus proposée et
 * une question qui l'utilise ne peut plus être validée (question_invalid_category).
 */
export function CategoriesPanel({
  bank,
  categories,
  canEdit,
  onChanged,
}: {
  bank: QuestionBank;
  categories: QuestionCategory[];
  canEdit: boolean;
  onChanged: () => void;
}) {
  const t = useT();
  const { locale } = useContext(LocaleContext);
  const [form, setForm] = useState<{ isNew: boolean; value: CategoryInput } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const roots = categories.filter((c) => !c.parentKey);
  const children = (key: string) => categories.filter((c) => c.parentKey === key);
  const name = (c: QuestionCategory) => (locale === 'fr' ? c.nameFr : c.nameEn);

  const set = (p: Partial<CategoryInput>) => setForm((f) => (f ? { ...f, value: { ...f.value, ...p } } : f));
  const edit = (c: QuestionCategory) => {
    setError(null);
    setNotice(null);
    setForm({ isNew: false, value: { key: c.key, parentKey: c.parentKey, nameFr: c.nameFr, nameEn: c.nameEn, sortOrder: c.sortOrder, isActive: c.isActive } });
  };
  const create = (parentKey: string | null) => {
    setError(null);
    setNotice(null);
    setForm({ isNew: true, value: { ...EMPTY, parentKey } });
  };

  const problems = (v: CategoryInput) => {
    const p: string[] = [];
    if (!KEY_PATTERN.test(v.key)) p.push(t('categories.check.key'));
    if (!v.nameFr.trim() || !v.nameEn.trim() || v.nameFr.length > 60 || v.nameEn.length > 60) p.push(t('categories.check.names'));
    if (!Number.isInteger(v.sortOrder) || v.sortOrder < 0 || v.sortOrder > 9999) p.push(t('categories.check.order'));
    return p;
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form || problems(form.value).length) return;
    setBusy(true);
    setError(null);
    try {
      await bank.saveCategory({ ...form.value, nameFr: form.value.nameFr.trim(), nameEn: form.value.nameEn.trim() }, form.isNew);
      setForm(null);
      setNotice(t('categories.saved'));
      onChanged();
    } catch (err) {
      setError(questionBankErrorCode(err));
    } finally {
      setBusy(false);
    }
  }

  const row = (c: QuestionCategory, sub: boolean) => (
    <tr key={c.key} className={c.isActive ? '' : 'muted'}>
      <td>{sub ? '— ' : ''}{name(c)}</td>
      <td><code>{c.key}</code></td>
      <td>{c.sortOrder}</td>
      <td>{t(c.isActive ? 'categories.active' : 'categories.inactive')}</td>
      <td>
        {canEdit && (
          <>
            <button type="button" className="link" onClick={() => edit(c)} aria-label={`${t('categories.edit')} ${c.key}`}>{t('categories.edit')}</button>
            {!sub && <button type="button" className="link" onClick={() => create(c.key)} aria-label={`${t('categories.addSub')} ${c.key}`}>{t('categories.addSub')}</button>}
          </>
        )}
      </td>
    </tr>
  );

  const v = form?.value;
  const issues = v ? problems(v) : [];
  return (
    <section className="card" aria-labelledby="categories-title">
      <div className="title-row">
        <h2 id="categories-title">{t('categories.title')}</h2>
        {canEdit && <button type="button" onClick={() => create(null)}>{t('categories.add')}</button>}
      </div>
      <p className="muted">{t('categories.intro')}</p>
      {notice && <p className="notice" role="status">{notice}</p>}
      <table className="table">
        <thead>
          <tr>
            <th>{t('categories.name')}</th>
            <th>{t('categories.key')}</th>
            <th>{t('categories.order')}</th>
            <th>{t('categories.state')}</th>
            <th>{t('questions.col.actions')}</th>
          </tr>
        </thead>
        <tbody>{roots.flatMap((c) => [row(c, false), ...children(c.key).map((s) => row(s, true))])}</tbody>
      </table>

      {form && v && (
        <form onSubmit={submit} className="form-grid" aria-label={t(form.isNew ? 'categories.createTitle' : 'categories.editTitle')}>
          <h3>
            {t(form.isNew ? 'categories.createTitle' : 'categories.editTitle')}
            {v.parentKey ? ` — ${t('categories.parent')} : ${v.parentKey}` : ''}
          </h3>
          <label>
            {t('categories.key')}
            <input value={v.key} readOnly={!form.isNew} maxLength={40} onChange={(e) => set({ key: e.target.value.toLowerCase() })} />
          </label>
          <label>
            {t('categories.nameFr')}
            <input value={v.nameFr} maxLength={60} onChange={(e) => set({ nameFr: e.target.value })} />
          </label>
          <label>
            {t('categories.nameEn')}
            <input value={v.nameEn} maxLength={60} onChange={(e) => set({ nameEn: e.target.value })} />
          </label>
          <label>
            {t('categories.order')}
            <input type="number" min={0} max={9999} value={v.sortOrder} onChange={(e) => set({ sortOrder: Number(e.target.value) })} />
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={v.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
            {t('categories.activeLabel')}
          </label>
          {issues.length > 0 && (
            <ul className="checklist">{issues.map((i) => <li key={i}>{i}</li>)}</ul>
          )}
          {error && <p className="form-error" role="alert">{t(errorKey(error))}</p>}
          <div className="actions">
            <button type="submit" disabled={busy || issues.length > 0}>{t('categories.save')}</button>
            <button type="button" className="secondary" onClick={() => setForm(null)}>{t('categories.cancel')}</button>
          </div>
        </form>
      )}
    </section>
  );
}
