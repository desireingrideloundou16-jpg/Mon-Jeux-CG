import {
  DESTINATION_SECTIONS,
  accessibleDestinations,
  bilingual,
  type AttemptSummary,
  type BackendMode,
  type Bilingual,
  type LivesState,
  type Locale,
  type PlayerDestinationState,
  type QuizRules,
} from '@jcc/shared';
import type { ContentApi, GameDestination, MapRegion } from '../game/content';
import { createProjection } from '../game/projection';
import type { I18n, MessageKey } from '../i18n';
import type { QuizApi } from '../quiz/quizApi';
import { bindHeader, escapeHtml, headerHtml, regionKey } from './chrome';

export type DestinationState = 'playable' | 'done' | 'locked' | 'preview';

export interface MapDeps {
  i18n: I18n;
  mode: BackendMode;
  content: ContentApi;
  quiz: QuizApi;
  /** Joueur connecté AVEC un profil (condition pour jouer). */
  canPlay: () => boolean;
  onLocaleChange: (l: Locale) => void;
  onBack: () => void;
  onPlay: (d: GameDestination) => void;
  onResume: (attempt: AttemptSummary) => void;
  rerender: () => void;
}

interface MapState {
  status: 'loading' | 'ready' | 'error';
  regions: MapRegion[];
  destinations: GameDestination[];
  previews: GameDestination[];
  progress: PlayerDestinationState[];
  active: AttemptSummary | null;
  lives: LivesState | null;
  rules: QuizRules | null;
  selected: string | null;
}

export const text = (b: Bilingual, locale: Locale) => escapeHtml(bilingual(b, locale) ?? '');

/** État d'une destination pour le joueur (mêmes règles que la base, voir accessibleDestinations). */
export function destinationStates(destinations: GameDestination[], previews: GameDestination[], progress: PlayerDestinationState[]) {
  const accessible = new Set(accessibleDestinations(destinations, progress).map((d) => d.id));
  const done = new Set(progress.filter((p) => p.completedAt).map((p) => p.destinationId));
  const states = new Map<string, DestinationState>();
  for (const d of destinations) states.set(d.id, done.has(d.id) ? 'done' : accessible.has(d.id) ? 'playable' : 'locked');
  for (const d of previews) states.set(d.id, 'preview');
  return states;
}

/** Carte des destinations, liste et aperçu de la destination choisie. */
export class MapScreen {
  private state: MapState = this.empty();

  constructor(private readonly deps: MapDeps) {}

  private empty(): MapState {
    return { status: 'loading', regions: [], destinations: [], previews: [], progress: [], active: null, lives: null, rules: null, selected: null };
  }

  async load() {
    const { content, quiz, canPlay } = this.deps;
    this.state = { ...this.empty(), selected: this.state.selected };
    this.deps.rerender();
    try {
      const signed = canPlay();
      const [regions, destinations, previews, progress, rules, active, lives] = await Promise.all([
        content.regions(),
        content.destinations(),
        content.editorialPreview ? content.editorialPreview() : Promise.resolve([]),
        signed ? content.progress() : Promise.resolve([]),
        quiz.rules().catch(() => null),
        signed ? quiz.activeAttempt() : Promise.resolve(null),
        signed ? quiz.lives() : Promise.resolve(null),
      ]);
      this.state = { ...this.state, status: 'ready', regions, destinations, previews, progress, rules, active, lives };
    } catch {
      this.state = { ...this.state, status: 'error' };
    }
    this.deps.rerender();
  }

  private select(id: string) {
    this.state.selected = id;
    const d = this.state.destinations.find((x) => x.id === id);
    // Découverte enregistrée côté serveur (sans effet si déjà découverte).
    if (d && this.deps.canPlay()) void this.deps.content.discover(d.id).catch(() => undefined);
    this.deps.rerender();
    document.getElementById('dest-panel')?.focus();
  }

  render(root: HTMLElement) {
    const { i18n } = this.deps;
    const s = this.state;
    const top = `${headerHtml(i18n, this.deps.mode)}
      <nav class="screen-nav"><button type="button" class="secondary" id="map-back">${i18n.t('map.back')}</button>
        <h1 class="screen-title">${i18n.t('map.title')}</h1>
        ${s.lives ? `<p class="pill" aria-live="polite">${i18n.t('quiz.lives', { current: s.lives.current, max: s.lives.max })}</p>` : ''}</nav>`;
    if (s.status !== 'ready') {
      root.innerHTML = `${top}<main class="form-page"><div class="card">${
        s.status === 'loading'
          ? `<p role="status">${i18n.t('map.loading')}</p>`
          : `<p class="form-error" role="alert">${i18n.t('map.loadError')}</p><button type="button" class="primary" id="map-retry">${i18n.t('map.retry')}</button>`
      }</div></main>`;
      bindHeader(root, this.deps.onLocaleChange);
      root.querySelector('#map-back')?.addEventListener('click', this.deps.onBack);
      root.querySelector('#map-retry')?.addEventListener('click', () => void this.load());
      return;
    }

    const states = destinationStates(s.destinations, s.previews, s.progress);
    const all = [...s.destinations, ...s.previews];
    const selected = all.find((d) => d.id === s.selected) ?? null;
    const activeDest = s.active ? all.find((d) => d.id === s.active!.destination_id) : null;

    root.innerHTML = `${top}
      ${s.active ? `<p class="notice resume-bar" role="status">${i18n.t('home.resume')} — <strong>${activeDest ? text(activeDest.name, i18n.locale) : ''}</strong>
         <button type="button" class="secondary" id="resume-active">${i18n.t('dest.resume')}</button></p>` : ''}
      <main class="map-layout">
        <section class="map-card" aria-labelledby="map-h">
          <h2 id="map-h" class="visually-hidden">${i18n.t('map.title')}</h2>
          ${this.svg(all, states)}
          ${this.legend()}
          <p class="hint">${this.boundaryNote()}</p>
        </section>
        <section class="side">
          <div class="card">
            <h2>${i18n.t('map.list')}</h2>
            ${all.length ? `<ul class="dest-list">${all.map((d) => this.listItem(d, states.get(d.id)!)).join('')}</ul>` : `<p>${i18n.t('map.empty')}</p>`}
          </div>
          <div class="card dest-panel" id="dest-panel" tabindex="-1" aria-live="polite">
            ${selected ? this.panel(selected, states.get(selected.id)!) : `<p class="hint">${i18n.t('dest.select')}</p>`}
          </div>
        </section>
      </main>`;

    bindHeader(root, this.deps.onLocaleChange);
    root.querySelector('#map-back')?.addEventListener('click', this.deps.onBack);
    root.querySelector('#resume-active')?.addEventListener('click', () => this.deps.onResume(s.active!));
    root.querySelectorAll<HTMLElement>('[data-dest]').forEach((el) => {
      el.addEventListener('click', () => this.select(el.dataset.dest!));
      el.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
          e.preventDefault();
          this.select(el.dataset.dest!);
        }
      });
    });
    root.querySelector('#play')?.addEventListener('click', () => {
      if (!selected) return;
      if (s.active?.destination_id === selected.id) this.deps.onResume(s.active);
      else this.deps.onPlay(selected);
    });
  }

  private svg(all: GameDestination[], states: Map<string, DestinationState>) {
    const { i18n } = this.deps;
    const withBoundary = this.state.regions.filter((r) => r.boundary);
    const points = all.filter((d) => d.latitude !== null && d.longitude !== null);
    const proj = createProjection(
      withBoundary.map((r) => r.boundary!),
      points.map((d) => ({ lat: d.latitude!, lng: d.longitude! })),
    );
    if (!proj) return `<p class="hint">${i18n.t('map.noBoundary')}</p>`;
    const regions = withBoundary
      .map((r) => {
        const name = text(r.name, i18n.locale);
        const [x, y] = labelPoint(r, proj);
        return `<path class="region" d="${proj.path(r.boundary!)}"><title>${name}</title></path>
          <text class="region-label" x="${x}" y="${y}" text-anchor="middle">${name}</text>`;
      })
      .join('');
    const markers = points
      .map((d) => {
        const [x, y] = proj.point(d.latitude!, d.longitude!);
        const st = states.get(d.id)!;
        const sel = d.id === this.state.selected ? ' selected' : '';
        return `<g class="marker m-${st}${sel}" data-dest="${d.id}" role="button" tabindex="0"
             aria-label="${text(d.name, i18n.locale)} — ${i18n.t(legendKey(st))}" transform="translate(${x} ${y})">
            <circle r="22"></circle>${st === 'done' ? '<path d="M-7 0 L-2 6 L8 -6" class="tick"></path>' : ''}
            <text y="-32" text-anchor="middle">${text(d.name, i18n.locale)}</text></g>`;
      })
      .join('');
    return `<svg class="map" viewBox="0 0 ${proj.width} ${proj.height}" role="group" aria-label="${i18n.t('map.aria')}">${regions}${markers}</svg>`;
  }

  private legend() {
    const { i18n } = this.deps;
    return `<ul class="legend">${(['playable', 'done', 'locked', 'preview'] as const)
      .map((st) => `<li><span class="dot m-${st}" aria-hidden="true"></span>${i18n.t(legendKey(st))}</li>`)
      .join('')}</ul>`;
  }

  private boundaryNote() {
    const { i18n } = this.deps;
    const list = this.state.regions.filter((r) => r.boundary).map((r) => i18n.t(regionKey(r.code)));
    return list.length ? i18n.t('map.boundaries', { list: list.join(', ') }) : i18n.t('map.noBoundary');
  }

  private listItem(d: GameDestination, st: DestinationState) {
    const { i18n } = this.deps;
    const sel = d.id === this.state.selected ? ' aria-current="true"' : '';
    return `<li><button type="button" class="dest-item" data-dest="${d.id}"${sel}>
        <span class="dot m-${st}" aria-hidden="true"></span>
        <span><strong>${text(d.name, i18n.locale)}</strong><br><small>${i18n.t(regionKey(d.regionCode))} · ${i18n.t(legendKey(st))}</small></span>
      </button></li>`;
  }

  private panel(d: GameDestination, st: DestinationState) {
    const { i18n } = this.deps;
    const s = this.state;
    const n = s.rules?.questions_per_destination ?? 5;
    let action = '';
    if (st === 'preview') action = `<p class="preview-banner" role="note">${i18n.t('dest.previewBanner')}</p>`;
    else if (!this.deps.canPlay()) action = `<p class="hint">${i18n.t('dest.needsProfile')}</p>`;
    else if (st === 'locked') action = `<p class="hint">${i18n.t('dest.locked')}</p>`;
    else if (s.active && s.active.destination_id !== d.id) action = `<p class="hint">${i18n.t('map.activeElsewhere')}</p>`;
    else {
      const label = s.active?.destination_id === d.id ? i18n.t('dest.resume') : i18n.t('dest.play', { n });
      action = `${st === 'done' ? `<p class="success">${i18n.t('dest.completed')}</p>` : ''}
        <button type="button" class="primary" id="play">${label}</button>`;
    }
    const sections = DESTINATION_SECTIONS.filter((k) => d.sections[k]);
    return `<h2>${text(d.name, i18n.locale)}</h2>
      <p class="hint">${i18n.t('dest.region', { region: i18n.t(regionKey(d.regionCode)) })}</p>
      ${st === 'preview' ? '' : action}
      ${st === 'preview' ? action : ''}
      <p class="summary">${text(d.summary, i18n.locale)}</p>
      <h3>${i18n.t('dest.sections')}</h3>
      ${
        sections.length
          ? sections
              .map(
                (k, i) => `<details class="rubric"${i === 0 ? ' open' : ''}><summary>${i18n.t(`dest.section.${k}` as MessageKey)}</summary>
                  <p>${text(d.sections[k]!, i18n.locale)}</p></details>`,
              )
              .join('')
          : `<p class="hint">${i18n.t('dest.noSections')}</p>`
      }`;
  }
}

function legendKey(st: DestinationState): MessageKey {
  return st === 'playable' ? 'map.legend.playable' : st === 'done' ? 'map.legend.done' : st === 'locked' ? 'map.legend.locked' : 'map.legend.preview';
}

/** Point d'étiquette : centre du rectangle englobant du plus grand anneau. */
function labelPoint(r: MapRegion, proj: NonNullable<ReturnType<typeof createProjection>>): [number, number] {
  const b = r.boundary!;
  const ring = (b.type === 'Polygon' ? b.coordinates : b.coordinates.flat()).reduce((a, c) => (c.length > a.length ? c : a));
  const lngs = ring.map((p) => p[0]!), lats = ring.map((p) => p[1]!);
  const [x, y] = proj.point((Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lngs) + Math.max(...lngs)) / 2);
  return [x, y + 40];
}
