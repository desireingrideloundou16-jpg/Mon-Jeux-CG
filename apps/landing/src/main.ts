import './styles.css';
import { initQuiz, initTeaser } from './quiz';

/**
 * Le bouton « Jouer » n'apparaît que si l'adresse du jeu est configurée (VITE_GAME_URL, https),
 * c'est-à-dire quand le jeu est réellement ouvert : jamais de lien vers un jeu indisponible.
 */
export function gameUrl(raw: string | undefined): string | null {
  const url = raw?.trim() ?? '';
  return /^https:\/\/[^\s/]+(\/.*)?$/.test(url) ? url : null;
}

/**
 * Fiche Google Play : rendue cliquable seulement si VITE_PLAY_STORE_URL pointe vers une fiche
 * Google Play. Sans elle, le badge reste « Bientôt » : jamais de lien vers une fiche inexistante.
 */
export function playStoreUrl(raw: string | undefined): string | null {
  const url = raw?.trim() ?? '';
  return /^https:\/\/play\.google\.com\/store\/apps\/details\?id=[A-Za-z][\w.]*$/.test(url) ? url : null;
}

/** Boutons « Jouer en ligne » (le jeu complet s'il est ouvert, sinon le quiz express) et badge Google Play. */
export function initCtas(root: ParentNode, game: string | null, store: string | null) {
  if (game) root.querySelectorAll<HTMLAnchorElement>('a[data-play-online]').forEach((a) => { a.href = game; });
  if (!store) return;
  root.querySelectorAll<HTMLElement>('[data-store]').forEach((badge) => {
    const a = document.createElement('a');
    a.className = badge.className.replace('is-soon', '').trim();
    a.href = store;
    a.rel = 'noopener';
    a.append(...badge.childNodes);
    const small = a.querySelector('small');
    if (small && badge.dataset.readyLabel) small.textContent = badge.dataset.readyLabel;
    badge.replaceWith(a);
  });
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Compteur : valeur affichée au temps t (0 → 1), avec un ralenti en fin de course. */
export function countAt(target: number, t: number): number {
  const p = clamp01(t);
  return Math.round(target * (1 - Math.pow(1 - p, 3)));
}

/** Écran du jeu : part incliné (20°), se redresse ; le titre remonte de 100 px. */
export function showAt(p: number, mobile: boolean): { rotate: number; scale: number; lift: number } {
  const t = clamp01(p);
  const [s0, s1] = mobile ? [0.7, 0.9] : [1.05, 1];
  return { rotate: 20 * (1 - t), scale: s0 + (s1 - s0) * t, lift: -100 * t };
}

/** Manifeste : nombre de mots « allumés » pour une avancée p du défilement. */
export function fillAt(p: number, words: number): number {
  return Math.round(clamp01(p) * words);
}

/** Galerie horizontale : décalage (px, négatif) pour une avancée p, sans dépasser la fin de la piste. */
export function slideAt(p: number, trackWidth: number, viewWidth: number): number {
  return -Math.max(0, trackWidth - viewWidth) * clamp01(p);
}

/** Un seul écouteur de défilement, regroupé par image (requestAnimationFrame). */
const onScroll: (() => void)[] = [];
function runOnScroll(fn: () => void) {
  onScroll.push(fn);
}
function startScrollLoop() {
  let frame = 0;
  const tick = () => { frame = 0; onScroll.forEach((fn) => fn()); };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(tick); };
  tick();
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
}

/** Avancée (0 → 1) d'une section haute : 0 quand son haut touche le haut de l'écran, 1 quand son bas touche le bas. */
function through(el: HTMLElement): number {
  const r = el.getBoundingClientRect();
  const vh = window.innerHeight || 1;
  return clamp01(-r.top / Math.max(1, r.height - vh));
}

function initProgress() {
  const bar = document.querySelector<HTMLElement>('[data-progress]');
  if (!bar) return;
  runOnScroll(() => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.setProperty('--progress', String(max > 0 ? clamp01(window.scrollY / max) : 0));
  });
}

function initHeader() {
  const top = document.querySelector<HTMLElement>('[data-top]');
  if (!top) return;
  runOnScroll(() => top.classList.toggle('is-scrolled', window.scrollY > 40));
}

/** Les éléments .reveal apparaissent en glissant quand ils entrent à l'écran. */
function initReveal() {
  const items = document.querySelectorAll<HTMLElement>('.reveal');
  if (reducedMotion() || typeof IntersectionObserver !== 'function') return;
  document.documentElement.classList.add('reveal-on');
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -10% 0px' });
  items.forEach((el) => io.observe(el));
}

function initCounters() {
  const items = document.querySelectorAll<HTMLElement>('[data-count]');
  if (reducedMotion() || typeof IntersectionObserver !== 'function') return;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const el = e.target as HTMLElement;
      io.unobserve(el);
      const target = Number(el.dataset.count) || 0;
      const start = performance.now();
      const step = (now: number) => {
        el.textContent = String(countAt(target, (now - start) / 1400));
        if (now - start < 1400) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }, { threshold: 0.6 });
  items.forEach((el) => io.observe(el));
}

/** Héros : l'éventail de photos s'ouvre au chargement. */
function initFan() {
  const fan = document.querySelector<HTMLElement>('[data-fan]');
  if (!fan) return;
  requestAnimationFrame(() => fan.classList.add('is-open'));
}

/** Manifeste : chaque mot s'allume au fil du défilement (le texte reste lisible sans JavaScript). */
function initFill() {
  const p = document.querySelector<HTMLElement>('[data-fill]');
  const section = p?.closest<HTMLElement>('.manifesto');
  if (!p || !section || reducedMotion()) return;
  const words = (p.textContent ?? '').split(/(\s+)/);
  const hl = new Set((p.dataset.fillHl ?? '').split('|').filter(Boolean));
  let k = 0;
  p.replaceChildren(...words.map((w) => {
    if (/^\s+$/.test(w)) return document.createTextNode(w);
    const s = document.createElement('span');
    s.className = hl.has(w.replace(/[.,;:!? ]/g, '')) ? (k++ % 2 ? 'w hl-r' : 'w hl-v') : 'w';
    s.textContent = w;
    return s;
  }));
  const spans = [...p.querySelectorAll<HTMLElement>('.w')];
  section.classList.add('is-animated');
  let lit = -1;
  runOnScroll(() => {
    const n = fillAt(through(section) * 1.15, spans.length);
    if (n === lit) return;
    lit = n;
    spans.forEach((s, i) => s.classList.toggle('is-lit', i < n));
  });
}

/** Écran du jeu qui se redresse. */
function initScrollShow() {
  const box = document.querySelector<HTMLElement>('[data-scroll-show]');
  const card = box?.querySelector<HTMLElement>('[data-show-card]');
  if (!box || !card || reducedMotion()) return;
  box.classList.add('is-animated');
  runOnScroll(() => {
    const r = card.getBoundingClientRect();
    const vh = window.innerHeight || 1;
    const { rotate, scale, lift } = showAt((vh - r.top) / (vh * 0.75), window.innerWidth <= 768);
    box.style.setProperty('--show-rotate', `${rotate.toFixed(2)}deg`);
    box.style.setProperty('--show-scale', scale.toFixed(3));
    box.style.setProperty('--show-lift', `${lift.toFixed(1)}px`);
  });
}

/** Modes : chaque carte recule un peu quand la suivante vient la recouvrir. */
function initStack() {
  const cards = [...document.querySelectorAll<HTMLElement>('[data-stack] > li')];
  if (cards.length < 2 || reducedMotion()) return;
  runOnScroll(() => {
    cards.forEach((card, i) => {
      const next = cards[i + 1];
      if (!next) return;
      const a = card.getBoundingClientRect();
      const b = next.getBoundingClientRect();
      const cover = clamp01(1 - (b.top - a.top) / Math.max(1, a.height));
      card.style.setProperty('--stack-scale', (1 - cover * 0.06).toFixed(3));
      card.style.setProperty('--stack-dim', (cover * 0.35).toFixed(3));
    });
  });
}

/** Régions : le défilement vertical fait glisser la galerie à l'horizontale (sinon, défilement natif). */
function initHScroll() {
  const section = document.querySelector<HTMLElement>('[data-hs]');
  const view = section?.querySelector<HTMLElement>('[data-hs-viewport]');
  const track = section?.querySelector<HTMLElement>('.regions');
  if (!section || !view || !track || reducedMotion()) return;
  const size = () => {
    const extra = Math.max(0, track.scrollWidth - view.clientWidth);
    section.style.setProperty('--hs-extra', `${extra}px`);
    section.classList.toggle('is-pinned', extra > 0);
  };
  size();
  window.addEventListener('resize', size);
  runOnScroll(() => {
    if (!section.classList.contains('is-pinned')) return;
    track.style.setProperty('--hs-x', `${slideAt(through(section), track.scrollWidth, view.clientWidth).toFixed(1)}px`);
  });
}

/** Sur mobile, un bouton « Jouer » reste à portée de pouce une fois le héros passé (sauf dans le quiz). */
function initMobileCta() {
  const bar = document.querySelector<HTMLElement>('[data-mobile-cta]');
  const hero = document.querySelector('.hero');
  const quiz = document.querySelector('#quiz');
  if (!bar || !hero || typeof IntersectionObserver !== 'function') return;
  let heroVisible = true;
  let quizVisible = false;
  const update = () => bar.classList.toggle('is-shown', !heroVisible && !quizVisible);
  new IntersectionObserver(([e]) => { heroVisible = !!e?.isIntersecting; update(); }).observe(hero);
  if (quiz) new IntersectionObserver(([e]) => { quizVisible = !!e?.isIntersecting; update(); }).observe(quiz);
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && !(import.meta.env.MODE === 'test')) {
  document.documentElement.classList.add('js');
  const url = gameUrl(import.meta.env.VITE_GAME_URL as string | undefined);
  initCtas(document, url, playStoreUrl(import.meta.env.VITE_PLAY_STORE_URL as string | undefined));
  const lang = document.documentElement.lang === 'en' ? 'en' : 'fr';
  const quiz = initQuiz(document, lang);
  initTeaser(document, lang, (exclude) => {
    quiz?.start(exclude);
    document.querySelector('#quiz')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' });
  });
  initFan();
  initReveal();
  initCounters();
  initProgress();
  initHeader();
  initFill();
  initScrollShow();
  initStack();
  initHScroll();
  initMobileCta();
  startScrollLoop();
}
