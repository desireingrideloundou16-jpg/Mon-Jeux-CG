import data from './quiz-questions.json';

/** Quiz express de la landing : quelques questions déjà jouables en bêta, sans compte ni serveur. */
export type Lang = 'fr' | 'en';
export interface QuizQuestion {
  key: string;
  fr: string;
  en: string;
  options: { fr: string; en: string }[];
  correct: number;
  explanation: { fr: string; en: string };
  sources: { title: string; publisher: string; url: string }[];
}

export const QUESTIONS = data.questions as QuizQuestion[];
export const ROUND = 5;

const T = {
  fr: {
    progress: (i: number, n: number) => `Question ${i} sur ${n}`,
    good: 'Bonne réponse !',
    bad: (a: string) => `Raté. La bonne réponse : ${a}`,
    source: 'Source',
    next: 'Question suivante',
    finish: 'Voir mon score',
    score: (s: number, n: number) => `${s} / ${n}`,
    verdict: (s: number, n: number) =>
      s === n ? 'Sans faute. Tu connais vraiment le Cameroun !' : s >= n / 2 ? 'Bien joué ! Encore un effort pour le sans-faute.' : 'Le Cameroun a encore des secrets pour toi. Retente ta chance !',
    again: 'Rejouer avec d’autres questions',
  },
  en: {
    progress: (i: number, n: number) => `Question ${i} of ${n}`,
    good: 'Correct!',
    bad: (a: string) => `Not quite. The right answer: ${a}`,
    source: 'Source',
    next: 'Next question',
    finish: 'See my score',
    score: (s: number, n: number) => `${s} / ${n}`,
    verdict: (s: number, n: number) =>
      s === n ? 'Perfect score. You really know Cameroon!' : s >= n / 2 ? 'Well played! One more try for a perfect score.' : 'Cameroon still has secrets for you. Try again!',
    again: 'Play again with other questions',
  },
};

/** Tirage sans remise ; l'ordre « Vrai / Faux » est conservé. */
export function drawRound(pool: QuizQuestion[], n = ROUND, rnd = Math.random): { q: QuizQuestion; order: number[] }[] {
  const idx = pool.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j]!, idx[i]!]; }
  return idx.slice(0, Math.min(n, pool.length)).map((i) => {
    const q = pool[i]!;
    const order = q.options.map((_, k) => k);
    if (order.length > 2) for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [order[k], order[j]] = [order[j]!, order[k]!]; }
    return { q, order };
  });
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export function initQuiz(root: ParentNode, lang: Lang = 'fr', rnd = Math.random) {
  const host = root.querySelector<HTMLElement>('[data-quiz]');
  if (!host || QUESTIONS.length === 0) return null;
  const t = T[lang];
  const startBtn = host.querySelector<HTMLButtonElement>('[data-quiz-start]');
  const stage = host.querySelector<HTMLElement>('[data-quiz-stage]');
  if (!stage) return null;
  let round: ReturnType<typeof drawRound> = [];
  let pos = 0;
  let score = 0;

  function start(exclude?: string) {
    const pool = QUESTIONS.filter((q) => q.key !== exclude);
    round = drawRound(pool.length >= ROUND ? pool : QUESTIONS, ROUND, rnd);
    pos = 0;
    score = 0;
    host!.classList.add('is-playing');
    render();
  }

  function render() {
    const { q, order } = round[pos]!;
    stage!.replaceChildren();
    const head = el('div', 'qz-head');
    head.append(el('p', 'qz-progress', t.progress(pos + 1, round.length)));
    const bar = el('div', 'qz-bar');
    const fill = el('span');
    fill.style.setProperty('--p', `${(pos / round.length) * 100}%`);
    bar.append(fill);
    head.append(bar);
    const title = el('h3', 'qz-q', q[lang]);
    title.tabIndex = -1;
    const list = el('div', 'qz-options');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', q[lang]);
    const feedback = el('div', 'qz-feedback');
    feedback.setAttribute('aria-live', 'polite');
    const buttons = order.map((k) => {
      const b = el('button', 'qz-opt', q.options[k]![lang]);
      b.type = 'button';
      b.addEventListener('click', () => answer(k, b));
      list.append(b);
      return { b, k };
    });

    function answer(k: number, clicked: HTMLButtonElement) {
      const ok = k === q.correct;
      if (ok) score++;
      for (const { b, k: kk } of buttons) {
        b.disabled = true;
        if (kk === q.correct) b.classList.add('is-good');
      }
      if (!ok) clicked.classList.add('is-bad');
      feedback.replaceChildren();
      feedback.append(el('p', ok ? 'qz-verdict good' : 'qz-verdict bad', ok ? t.good : t.bad(q.options[q.correct]![lang])));
      feedback.append(el('p', 'qz-expl', q.explanation[lang]));
      const src = el('p', 'qz-src');
      src.append(`${t.source} : `);
      q.sources.forEach((s, i) => {
        if (i) src.append(' · ');
        const a = el('a', undefined, s.title);
        a.href = s.url;
        a.rel = 'noopener';
        a.target = '_blank';
        src.append(a);
      });
      feedback.append(src);
      const last = pos === round.length - 1;
      const next = el('button', 'cta qz-next', last ? t.finish : t.next);
      next.type = 'button';
      next.addEventListener('click', () => { pos++; if (last) end(); else render(); });
      feedback.append(next);
      next.focus({ preventScroll: true });
    }

    stage!.append(head, title, list, feedback);
    title.focus({ preventScroll: true });
  }

  function end() {
    stage!.replaceChildren();
    const box = el('div', 'qz-end');
    box.append(el('p', 'qz-score', t.score(score, round.length)));
    const verdict = el('p', 'qz-end-verdict', t.verdict(score, round.length));
    verdict.tabIndex = -1;
    box.append(verdict);
    const again = el('button', 'cta', t.again);
    again.type = 'button';
    again.addEventListener('click', () => start());
    box.append(again);
    const after = host!.querySelector<HTMLTemplateElement>('template[data-quiz-after]');
    if (after) box.append(after.content.cloneNode(true));
    stage!.append(box);
    verdict.focus({ preventScroll: true });
  }

  startBtn?.addEventListener('click', () => start());
  return { start, get score() { return score; } };
}

/**
 * Question d'accroche dans le héros : une question jouable d'un seul geste, sans quitter le haut de page.
 * Après la réponse, « Continuer » lance le quiz express sans reposer la même question.
 */
export function initTeaser(root: ParentNode, lang: Lang, onContinue: (exclude: string) => void, rnd = Math.random) {
  const box = root.querySelector<HTMLElement>('[data-teaser]');
  const qEl = box?.querySelector<HTMLElement>('[data-teaser-q]');
  const opts = box?.querySelector<HTMLElement>('[data-teaser-opts]');
  const fb = box?.querySelector<HTMLElement>('[data-teaser-fb]');
  const mcq = QUESTIONS.filter((q) => q.options.length > 2);
  if (!box || !qEl || !opts || !fb || mcq.length === 0) return null;
  const [{ q, order }] = drawRound(mcq, 1, rnd) as [{ q: QuizQuestion; order: number[] }];
  qEl.textContent = q[lang];
  opts.replaceChildren();
  box.classList.add('is-live');
  const buttons = order.map((k) => {
    const b = el('button', 'teaser-opt', q.options[k]![lang]);
    b.type = 'button';
    b.addEventListener('click', () => answer(k, b));
    opts.append(b);
    return { b, k };
  });
  function answer(k: number, clicked: HTMLButtonElement) {
    const ok = k === q.correct;
    for (const { b, k: kk } of buttons) { b.disabled = true; if (kk === q.correct) b.classList.add('is-good'); }
    if (!ok) clicked.classList.add('is-bad');
    box!.classList.add(ok ? 'is-won' : 'is-lost');
    fb!.replaceChildren(el('p', 'teaser-verdict', ok ? box!.dataset.good ?? '' : (box!.dataset.bad ?? '') + q.options[q.correct]![lang]));
    const next = el('button', 'cta cta-play', box!.dataset.continue ?? '');
    next.type = 'button';
    next.addEventListener('click', () => onContinue(q.key));
    fb!.append(next);
  }
  return { key: q.key };
}
