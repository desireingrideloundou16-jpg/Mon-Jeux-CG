import './styles.css';
import { initQuiz } from './quiz';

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

const SLIDE_MS = 7000;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Diaporama du héros : la première photo est chargée tout de suite, les autres ensuite. */
export function initSlides(root: ParentNode, reduced = reducedMotion()): { go: (i: number) => void; count: number } | null {
  const host = root.querySelector<HTMLElement>('[data-slides]');
  if (!host) return null;
  const slides = [...host.querySelectorAll<HTMLElement>('.slide')];
  const caption = root.querySelector<HTMLElement>('[data-slide-caption]');
  const dots = root.querySelector<HTMLElement>('[data-dots]');
  let current = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const load = (s: HTMLElement) => {
    const img = s.querySelector('img');
    if (img?.dataset.src) {
      if (img.dataset.srcset) img.srcset = img.dataset.srcset;
      img.src = img.dataset.src;
      delete img.dataset.src;
      delete img.dataset.srcset;
    }
  };
  const buttons = slides.map((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', s.dataset.caption ?? `${i + 1}`);
    b.addEventListener('click', () => go(i, true));
    dots?.append(b);
    return b;
  });
  dots?.style.setProperty('--slide-ms', `${SLIDE_MS}ms`);

  function go(i: number, manual = false) {
    current = (i + slides.length) % slides.length;
    load(slides[current]!);
    load(slides[(current + 1) % slides.length]!);
    slides.forEach((s, k) => s.classList.toggle('is-active', k === current));
    buttons.forEach((b, k) => b.setAttribute('aria-current', String(k === current)));
    if (caption) caption.textContent = slides[current]!.dataset.caption ?? '';
    clearTimeout(timer);
    if (!reduced && !(manual && document.hidden)) timer = setTimeout(() => go(current + 1), SLIDE_MS);
  }
  if (reduced) dots?.classList.add('is-paused');
  go(0);
  return { go, count: slides.length };
}

/** Vidéo animée : enchaîne les scènes, avec pause, chapitres et version texte. */
export function initExplainer(root: ParentNode, reduced = reducedMotion()) {
  const box = root.querySelector<HTMLElement>('[data-explainer]');
  if (!box) return null;
  const scenes = [...box.querySelectorAll<HTMLElement>('[data-scene]')];
  const stepsHost = box.querySelector<HTMLElement>('[data-ex-steps]');
  const toggle = box.querySelector<HTMLButtonElement>('[data-ex-toggle]');
  const labels = [...(root.querySelector('[data-ex-transcript]')?.querySelectorAll('li') ?? [])].map((li) => li.textContent ?? '');
  if (reduced) {
    box.classList.add('is-static');
    box.querySelector('.ex-bar')?.setAttribute('hidden', '');
    return null;
  }
  let current = 0;
  let paused = false;
  let started = 0;
  let remaining = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const steps = scenes.map((_, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', labels[i] ?? `${i + 1}`);
    b.addEventListener('click', () => show(i));
    li.append(b);
    stepsHost?.append(li);
    return b;
  });
  const duration = (i: number) => Number(scenes[i]!.dataset.duration) || 6000;

  function schedule(ms: number) {
    clearTimeout(timer);
    started = Date.now();
    remaining = ms;
    timer = setTimeout(() => show(current + 1), ms);
  }
  function show(i: number) {
    current = (i + scenes.length) % scenes.length;
    scenes.forEach((s, k) => s.classList.toggle('is-active', k === current));
    steps.forEach((b, k) => {
      b.classList.toggle('is-done', k < current);
      b.setAttribute('aria-current', String(k === current));
      // Relance la barre de progression du chapitre.
      b.style.setProperty('--scene-ms', `${duration(k)}ms`);
    });
    const active = steps[current];
    if (active) { active.removeAttribute('aria-current'); void active.offsetWidth; active.setAttribute('aria-current', 'true'); }
    // Relance les animations de la scène.
    const caption = box!.querySelector<HTMLElement>('[data-ex-caption]');
    if (caption) { caption.textContent = labels[current] ?? ''; caption.classList.remove('is-in'); void caption.offsetWidth; caption.classList.add('is-in'); }
    const sc = scenes[current]!;
    sc.classList.remove('is-active'); void sc.offsetWidth; sc.classList.add('is-active');
    if (!paused) schedule(duration(current));
    else remaining = duration(current);
  }
  function setPaused(p: boolean) {
    paused = p;
    box!.classList.toggle('is-paused', p);
    toggle?.setAttribute('aria-label', p ? toggle.dataset.playLabel ?? 'Lire la vidéo' : toggle.dataset.pauseLabel ?? 'Mettre la vidéo en pause');
    const ico = toggle?.querySelector('span');
    if (ico) ico.className = p ? 'ico-play' : 'ico-pause';
    if (p) { clearTimeout(timer); remaining = Math.max(0, remaining - (Date.now() - started)); }
    else schedule(remaining || duration(current));
  }
  toggle?.addEventListener('click', () => setPaused(!paused));

  // Ne démarre que lorsque la vidéo est visible, et se met en pause hors de l'écran.
  let userPaused = false;
  toggle?.addEventListener('click', () => { userPaused = paused; });
  if (typeof IntersectionObserver === 'function') {
    paused = true;
    box.classList.add('is-paused');
    let first = true;
    new IntersectionObserver(([e]) => {
      if (!e) return;
      if (e.isIntersecting && first) { first = false; paused = false; box.classList.remove('is-paused'); show(0); }
      else if (e.isIntersecting && !userPaused && paused) setPaused(false);
      else if (!e.isIntersecting && !paused) setPaused(true);
    }, { threshold: 0.4 }).observe(box);
  } else show(0);
  return { show, setPaused };
}

/** Apparition des blocs au défilement. */
function initReveal() {
  const items = document.querySelectorAll('.reveal');
  if (reducedMotion() || typeof IntersectionObserver !== 'function') {
    items.forEach((el) => el.classList.add('is-visible'));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); }
  }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
  items.forEach((el, i) => { (el as HTMLElement).style.transitionDelay = `${(i % 4) * 80}ms`; io.observe(el); });
}

/** En-tête transparent au-dessus des photos, opaque ensuite. */
function initHeader() {
  const top = document.querySelector<HTMLElement>('[data-top]');
  if (!top || !document.querySelector('.hero')) return;
  const update = () => {
    const scrolled = window.scrollY > 40;
    top.classList.toggle('is-scrolled', scrolled);
    top.classList.toggle('is-over-hero', !scrolled);
  };
  update();
  window.addEventListener('scroll', update, { passive: true });
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && !(import.meta.env.MODE === 'test')) {
  document.documentElement.classList.add('js');
  const url = gameUrl(import.meta.env.VITE_GAME_URL as string | undefined);
  initCtas(document, url, playStoreUrl(import.meta.env.VITE_PLAY_STORE_URL as string | undefined));
  initQuiz(document, document.documentElement.lang === 'en' ? 'en' : 'fr');
  initHeader();
  initSlides(document);
  initExplainer(document);
  initReveal();
}
