import { describe, expect, it } from 'vitest';
import { clockOffsetMs, questionPublicationIssues, quizErrorCode, remainingMs, QUESTION_TRANSITIONS, type QuestionDraft } from './quiz';

const draft = (o: Partial<QuestionDraft> = {}): QuestionDraft => ({
  format: 'mcq',
  origin: 'human',
  prompt: { fr: 'Q ?', en: 'Q?' },
  explanation: { fr: 'E', en: 'E' },
  fact: { fr: 'F', en: 'F' },
  options: [1, 2, 3, 4].map((i) => ({ label: { fr: `P${i}`, en: `O${i}` }, isCorrect: i === 1 })),
  media: { path: null, altFr: null, altEn: null, credit: null, license: null, rightsVerified: false },
  sourceCount: 1,
  ...o,
});

describe('pré-contrôle éditorial (mêmes codes que le serveur)', () => {
  it('question complète : aucun problème', () => {
    expect(questionPublicationIssues(draft())).toEqual([]);
  });

  it('origine IA, textes incomplets, propositions, média, sources', () => {
    // Décision du 10/12/2026 : l'origine IA n'est plus un motif de refus (avis humains exigés par le serveur).
    expect(questionPublicationIssues(draft({ origin: 'ai_generated' }))).toEqual([]);
    expect(questionPublicationIssues(draft({ fact: { fr: 'F', en: ' ' } }))).toEqual(['question_incomplete']);
    expect(questionPublicationIssues(draft({ options: draft().options.slice(0, 3) }))).toEqual(['question_invalid_options']);
    expect(questionPublicationIssues(draft({ options: draft().options.map((o) => ({ ...o, isCorrect: true })) }))).toEqual(['question_invalid_options']);
    expect(questionPublicationIssues(draft({ format: 'true_false' }))).toEqual(['question_invalid_options']);
    expect(questionPublicationIssues(draft({ format: 'photo_id' }))).toEqual(['question_media_incomplete']);
    expect(questionPublicationIssues(draft({ sourceCount: 0 }))).toEqual(['question_unsourced']);
  });

  it('pas de passage direct du brouillon à la publication', () => {
    expect(QUESTION_TRANSITIONS.draft).not.toContain('published');
    expect(QUESTION_TRANSITIONS.in_review).not.toContain('published');
  });
});

describe('chronomètre affiché selon l’heure du serveur', () => {
  it('une horloge d’appareil avancée ou retardée ne change pas le temps restant', () => {
    const serverNow = '2026-12-04T12:00:00.000Z';
    const deadline = '2026-12-04T12:00:30.000Z';
    for (const skew of [0, 3_600_000, -86_400_000]) {
      const clientNow = new Date(serverNow).getTime() + skew;
      const offset = clockOffsetMs(serverNow, clientNow);
      expect(remainingMs(deadline, clientNow, offset)).toBe(30_000);
      expect(remainingMs(deadline, clientNow + 10_000, offset)).toBe(20_000);
      expect(remainingMs(deadline, clientNow + 99_000, offset)).toBe(0);
    }
  });
});

describe('codes d’erreur', () => {
  it.each([
    [{ message: 'no_lives' }, 'no_lives'],
    [{ message: 'destination_locked' }, 'destination_locked'],
    [new TypeError('Failed to fetch'), 'network'],
    [{ message: 'JWT expired', code: 'PGRST303' }, 'not_authenticated'],
    [{ message: 'syntax error at or near' }, 'unknown'],
  ])('%o → %s', (e, code) => expect(quizErrorCode(e)).toBe(code));
});
