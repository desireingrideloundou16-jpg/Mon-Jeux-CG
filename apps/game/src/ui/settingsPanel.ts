import type { I18n, MessageKey } from '../i18n';
import { MUSIC_TRACKS, NARRATIONS, playable } from '../audio/manifest';
import { VOLUME_CHANNELS, type MotionPreference, type PreferenceStore } from '../settings/preferences';

/**
 * Panneau « Son et affichage » (accessible depuis le bandeau de chaque écran) : volumes
 * indépendants, silence, voix et sous-titres, animations. Enregistré sur l'appareil.
 * Indique honnêtement ce qui est disponible (aucune musique ni narration enregistrée à ce jour).
 */
export interface SettingsPanelDeps {
  i18n: I18n;
  prefs: PreferenceStore;
  /** Effet d'essai (après réglage du volume des effets). */
  onTest: () => void;
  /** Le son est-il autorisé par le navigateur (après un geste) ? */
  audioReady: () => boolean;
}

const pct = (v: number) => Math.round(v * 100);

export function settingsHtml(d: Pick<SettingsPanelDeps, 'i18n' | 'prefs' | 'audioReady'>): string {
  const { i18n } = d;
  const p = d.prefs.get();
  const music = MUSIC_TRACKS.filter(playable).length;
  const voices = NARRATIONS.filter(playable).length;
  const slider = (ch: (typeof VOLUME_CHANNELS)[number]) =>
    `<div class="field slider"><span><label for="vol-${ch}">${i18n.t(`settings.volume.${ch}` as MessageKey)}</label> <output id="out-${ch}" for="vol-${ch}">${pct(p[ch])} %</output></span>
      <input type="range" id="vol-${ch}" min="0" max="100" step="5" value="${pct(p[ch])}" data-volume="${ch}" ${p.muted ? 'disabled' : ''}
        aria-valuetext="${pct(p[ch])} %" /></div>`;
  const motion = (['system', 'reduced', 'full'] as MotionPreference[])
    .map((m) => `<option value="${m}" ${p.motion === m ? 'selected' : ''}>${i18n.t(`settings.motion.${m}` as MessageKey)}</option>`)
    .join('');
  return `<form method="dialog" class="card settings-card">
    <h2 id="settings-title">${i18n.t('settings.title')}</h2>
    ${d.audioReady() ? '' : `<p class="hint">${i18n.t('settings.audioLocked')}</p>`}
    <label class="check"><input type="checkbox" id="set-muted" ${p.muted ? 'checked' : ''} /> ${i18n.t('settings.muted')}</label>
    ${VOLUME_CHANNELS.map(slider).join('')}
    <button type="button" class="secondary" id="set-test" ${p.muted ? 'disabled' : ''}>${i18n.t('settings.test')}</button>
    <fieldset class="field"><legend>${i18n.t('settings.narration')}</legend>
      <label class="check"><input type="checkbox" id="set-voice" ${p.voiceEnabled ? 'checked' : ''} /> ${i18n.t('settings.voiceEnabled')}</label>
      <label class="check"><input type="checkbox" id="set-subtitles" ${p.subtitles ? 'checked' : ''} /> ${i18n.t('settings.subtitles')}</label>
    </fieldset>
    <label class="field"><span>${i18n.t('settings.motion')}</span><select id="set-motion">${motion}</select></label>
    <p class="hint">${i18n.t('settings.available', { music, voices })}</p>
    <p class="hint">${i18n.t('settings.synthNote')}</p>
    <p class="hint">${i18n.t('settings.aiNote')}</p>
    <button type="submit" class="primary" id="set-close">${i18n.t('settings.close')}</button>
  </form>`;
}

/** Ouvre le panneau dans une boîte de dialogue modale (hors de #app : survit aux rafraîchissements). */
export function openSettings(host: HTMLElement, deps: SettingsPanelDeps) {
  let dlg = host.querySelector<HTMLDialogElement>('dialog#settings');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'settings';
    dlg.setAttribute('aria-labelledby', 'settings-title');
    host.appendChild(dlg);
    // Fermeture (bouton, Échap) : le focus revient au bouton qui a ouvert le panneau.
    dlg.addEventListener('close', () => document.querySelector<HTMLElement>('#open-settings')?.focus());
  }
  const draw = () => {
    dlg!.innerHTML = settingsHtml(deps);
    bind();
  };
  const bind = () => {
    const q = <T extends Element>(s: string) => dlg!.querySelector<T>(s);
    q<HTMLInputElement>('#set-muted')?.addEventListener('change', (e) => {
      deps.prefs.set({ muted: (e.target as HTMLInputElement).checked });
      draw();
      q<HTMLInputElement>('#set-muted')?.focus(); // le panneau est redessiné : le focus reste sur la case
    });
    dlg!.querySelectorAll<HTMLInputElement>('[data-volume]').forEach((input) =>
      input.addEventListener('input', () => {
        const ch = input.dataset.volume as (typeof VOLUME_CHANNELS)[number];
        const v = Number(input.value) / 100;
        deps.prefs.set({ [ch]: v });
        input.setAttribute('aria-valuetext', `${pct(v)} %`);
        const out = q<HTMLOutputElement>(`#out-${ch}`);
        if (out) out.textContent = `${pct(v)} %`;
      }),
    );
    q('#set-test')?.addEventListener('click', () => deps.onTest());
    q<HTMLInputElement>('#set-voice')?.addEventListener('change', (e) => deps.prefs.set({ voiceEnabled: (e.target as HTMLInputElement).checked }));
    q<HTMLInputElement>('#set-subtitles')?.addEventListener('change', (e) => deps.prefs.set({ subtitles: (e.target as HTMLInputElement).checked }));
    q<HTMLSelectElement>('#set-motion')?.addEventListener('change', (e) => deps.prefs.set({ motion: (e.target as HTMLSelectElement).value as MotionPreference }));
  };
  draw();
  if (typeof dlg.showModal === 'function') {
    if (!dlg.open) dlg.showModal();
  } else dlg.setAttribute('open', '');
  dlg.querySelector<HTMLElement>('#set-muted')?.focus();
  return dlg;
}
