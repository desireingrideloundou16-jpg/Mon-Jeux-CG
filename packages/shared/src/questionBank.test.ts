import { describe, expect, it } from 'vitest';
import {
  availableTransitions,
  compareSnapshots,
  emptyQuestionForm,
  formFromDetail,
  formPublicationIssues,
  formSaveIssues,
  formToPayload,
  optionsForFormat,
  questionBankErrorCode,
  type AdminQuestionDetail,
  type QuestionForm,
} from './index';

const complete = (o: Partial<QuestionForm> = {}): QuestionForm => ({
  ...emptyQuestionForm(),
  category_key: 'geography',
  prompt_fr: 'Question ?',
  prompt_en: 'Question?',
  explanation_fr: 'Explication.',
  explanation_en: 'Explanation.',
  fact_fr: 'Fait.',
  fact_en: 'Fact.',
  options: [1, 2, 3, 4].map((p) => ({ position: p, label_fr: `P${p}`, label_en: `O${p}`, is_correct: p === 2 })),
  sources: [{ source_id: 's1', locator: 'p. 3' }],
  ...o,
});

describe('formulaire de question', () => {
  it('formulaire vide : QCM à 4 propositions, origine humaine, brouillon non publiable', () => {
    const f = emptyQuestionForm();
    expect(f.options).toHaveLength(4);
    expect(f.origin).toBe('human');
    expect(formPublicationIssues(f)).toEqual(['question_incomplete', 'question_invalid_options', 'question_unsourced']);
  });

  it('changer de format ajuste les propositions sans perdre les libellés déjà saisis', () => {
    const f = complete();
    const tf = optionsForFormat('true_false', f.options);
    expect(tf.map((o) => o.label_fr)).toEqual(['P1', 'P2']);
    expect(optionsForFormat('mcq', tf).map((o) => o.label_fr)).toEqual(['P1', 'P2', '', '']);
  });

  it('complet : publiable ; contrôles bilingues, bonne réponse unique, image, sources', () => {
    expect(formPublicationIssues(complete())).toEqual([]);
    expect(formPublicationIssues(complete({ fact_en: ' ' }))).toEqual(['question_incomplete']);
    expect(formPublicationIssues(complete({ origin: 'ai_generated' }))).toEqual(['question_ai_not_allowed']);
    expect(formPublicationIssues(complete({ format: 'photo_id' }))).toEqual(['question_media_incomplete']);
    expect(formPublicationIssues(complete({ media_path: 'questions/a/b.webp', media_alt_fr: 'a', media_alt_en: 'a', media_credit: 'c', media_license: 'l' }))).toEqual([
      'question_media_incomplete',
    ]);
    expect(formPublicationIssues(complete({ sources: [{ source_id: '', locator: '' }] }))).toEqual(['question_unsourced']);
  });

  it('enregistrement : catégorie, au moins un texte, une seule bonne réponse, longueurs, chemin d’image', () => {
    expect(formSaveIssues(complete())).toEqual([]);
    expect(formSaveIssues(emptyQuestionForm())).toEqual(['question_missing_category', 'question_no_prompt']);
    const two = complete().options.map((o) => ({ ...o, is_correct: true }));
    expect(formSaveIssues(complete({ options: two }))).toContain('question_invalid_options');
    expect(formSaveIssues(complete({ prompt_fr: 'x'.repeat(501) }))).toContain('question_too_long');
    expect(formSaveIssues(complete({ media_path: 'https://exemple.test/a.png' }))).toContain('question_invalid_media_path');
  });

  it('données envoyées : textes nettoyés (vide → null), sources vides ignorées', () => {
    const p = formToPayload(complete({ hint_fr: '  ', prompt_fr: ' Q ? ', sources: [{ source_id: 's1', locator: '' }, { source_id: '', locator: 'x' }] }));
    expect(p).toMatchObject({ hint_fr: null, prompt_fr: 'Q ?', sources: [{ source_id: 's1', locator: null }], origin: 'human' });
    expect(p).not.toHaveProperty('id');
  });

  it('aller-retour fiche serveur → formulaire', () => {
    const detail = {
      question: { id: 'q1', ref: 'Q000001', format: 'true_false', difficulty: 'hard', category_key: 'history', subcategory_key: null, region_code: 'CE',
        destination_id: null, origin: 'human', status: 'draft', version: 3, prompt_fr: 'A', prompt_en: null, media_rights_verified: false },
      options: [{ id: 'o1', position: 1, label_fr: 'Vrai', label_en: 'True', is_correct: true }, { id: 'o2', position: 2, label_fr: 'Faux', label_en: 'False', is_correct: false }],
      sources: [{ source_id: 's1', locator: null, title: 'T' }],
      reviews: [],
      usage: { attempts: 0, in_progress: 0 },
    } as unknown as AdminQuestionDetail;
    const f = formFromDetail(detail);
    expect(f).toMatchObject({ id: 'q1', format: 'true_false', prompt_en: '', region_code: 'CE', sources: [{ source_id: 's1', locator: '' }] });
    expect(f.options).toHaveLength(2);
    expect(formToPayload(f)).toMatchObject({ id: 'q1', prompt_en: null });
  });
});

describe('circuit de validation et comparaison', () => {
  it('transitions : aucune pour le modérateur, celles du serveur pour l’administrateur', () => {
    expect(availableTransitions('draft', 'moderator')).toEqual([]);
    expect(availableTransitions('draft', null)).toEqual([]);
    expect(availableTransitions('draft', 'admin')).toEqual(['in_review', 'archived']);
    expect(availableTransitions('validated', 'super_admin')).toEqual(['in_review', 'published', 'archived']);
    expect(availableTransitions('draft', 'admin')).not.toContain('published');
  });

  it('comparaison de deux versions : champs, propositions, sources', () => {
    const a = { prompt_fr: 'Avant', difficulty: 'easy' as const, options: [{ position: 1, label_fr: 'A', label_en: 'A', is_correct: true }], sources: [{ source_id: 's1', locator: null }] };
    const b = { prompt_fr: 'Après', difficulty: 'easy' as const, options: [{ position: 1, label_fr: 'A', label_en: 'A', is_correct: false }], sources: [{ source_id: 's1', locator: 'p. 2' }] };
    expect(compareSnapshots(a, b)).toEqual([
      { field: 'prompt_fr', before: 'Avant', after: 'Après' },
      { field: 'option_1', before: '✓ A / A', after: 'A / A' },
      { field: 'sources', before: 's1', after: 's1 (p. 2)' },
    ]);
    expect(compareSnapshots(a, a)).toEqual([]);
  });

  it('codes d’erreur : connus, contraintes SQL, inconnus (jamais le message brut)', () => {
    expect(questionBankErrorCode({ message: 'question_version_conflict' })).toBe('question_version_conflict');
    expect(questionBankErrorCode(new Error('new row violates check constraint "x"'))).toBe('invalid_data');
    expect(questionBankErrorCode(new Error('boom'))).toBe('unknown');
  });
});
