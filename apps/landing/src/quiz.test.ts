import { describe, expect, it } from 'vitest';
import { QUESTIONS, ROUND, drawRound } from './quiz';
import { playStoreUrl } from './main';

describe('quiz express de la landing', () => {
  it('questions complètes, bilingues, une seule bonne réponse, sources https', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(ROUND);
    const keys = new Set<string>();
    for (const q of QUESTIONS) {
      expect(keys.has(q.key), q.key).toBe(false);
      keys.add(q.key);
      expect(q.fr && q.en, q.key).toBeTruthy();
      expect(q.correct, q.key).toBeGreaterThanOrEqual(0);
      expect(q.correct, q.key).toBeLessThan(q.options.length);
      for (const o of q.options) expect(o.fr && o.en, q.key).toBeTruthy();
      expect(q.explanation.fr && q.explanation.en, q.key).toBeTruthy();
      expect(q.sources.length, q.key).toBeGreaterThan(0);
      for (const s of q.sources) expect(s.url, q.key).toMatch(/^https:\/\//);
    }
  });

  it('tirage : 5 questions distinctes, réponses mélangées sans perte, Vrai/Faux dans l’ordre', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let n = 0; n < 50; n++) {
      const round = drawRound(QUESTIONS, ROUND, rnd);
      expect(round).toHaveLength(ROUND);
      expect(new Set(round.map((r) => r.q.key)).size).toBe(ROUND);
      for (const { q, order } of round) {
        expect([...order].sort()).toEqual(q.options.map((_, i) => i));
        if (q.options.length === 2) expect(order).toEqual([0, 1]);
      }
    }
  });
});

describe('badge Google Play', () => {
  it('cliquable seulement avec une vraie fiche Google Play', () => {
    expect(playStoreUrl(undefined)).toBeNull();
    expect(playStoreUrl('')).toBeNull();
    expect(playStoreUrl('https://example.org/app')).toBeNull();
    expect(playStoreUrl('http://play.google.com/store/apps/details?id=cm.mboaquiz')).toBeNull();
    expect(playStoreUrl('https://play.google.com/store/apps/details?id=cm.mboaquiz')).toBe('https://play.google.com/store/apps/details?id=cm.mboaquiz');
  });
});
