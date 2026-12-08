import type { Locale } from '@jcc/shared';
import { NARRATIONS, pickNarration, type NarrationRecording } from '../audio/manifest';
import type { I18n } from '../i18n';
import { escapeHtml } from './chrome';

/**
 * Commandes de narration bilingue (régions, destinations, lieux) : lecture uniquement à la
 * demande du joueur (jamais automatique, jamais pendant une question), pause, arrêt, sous-titres.
 * N'apparaissent que si un enregistrement autorisé existe dans la langue du joueur.
 */
export interface NarrationPlayer {
  playNarration(rec: NarrationRecording, onSubtitle: (text: string) => void, onEnd?: () => void): void;
  pause(): void;
  resume(): void;
  stop(): void;
  readonly playing: boolean;
}

export function narrationFor(kind: NarrationRecording['kind'], key: string, locale: Locale, list: readonly NarrationRecording[] = NARRATIONS) {
  return pickNarration(list, kind, key, locale);
}

export function narrationHtml(i18n: I18n, rec: NarrationRecording | null): string {
  if (!rec) return '';
  const min = Math.max(1, Math.round(rec.durationSeconds / 60));
  return `<div class="narration" data-narration="${escapeHtml(rec.id)}">
    <button type="button" class="secondary" data-narr="play">${i18n.t('narration.play', { min })}</button>
    <button type="button" class="secondary" data-narr="pause" hidden>${i18n.t('narration.pause')}</button>
    <button type="button" class="secondary" data-narr="stop" hidden>${i18n.t('narration.stop')}</button>
    <p class="subtitles" aria-live="polite"></p>
    <p class="hint">${i18n.t('narration.credit', { speaker: escapeHtml(rec.speaker), credit: escapeHtml(rec.credit) })}</p>
  </div>`;
}

export function bindNarration(root: HTMLElement, rec: NarrationRecording | null, player: NarrationPlayer | null) {
  const box = root.querySelector<HTMLElement>('.narration');
  if (!box || !rec || !player) return;
  const btn = (k: string) => box.querySelector<HTMLButtonElement>(`[data-narr="${k}"]`)!;
  const play = btn('play');
  const pause = btn('pause');
  const stop = btn('stop');
  const subs = box.querySelector<HTMLElement>('.subtitles')!;
  const state = (on: boolean) => {
    play.hidden = on;
    pause.hidden = stop.hidden = !on;
  };
  play.addEventListener('click', () => {
    player.playNarration(rec, (t) => (subs.textContent = t), () => state(false));
    state(true);
  });
  pause.addEventListener('click', () => {
    if (player.playing) player.pause();
    else player.resume();
  });
  stop.addEventListener('click', () => {
    player.stop();
    subs.textContent = '';
    state(false);
  });
}
