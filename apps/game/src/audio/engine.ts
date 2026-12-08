import type { RegionCode } from '@jcc/shared';
import { effectiveVolume, type PreferenceStore, type Preferences, type VolumeChannel } from '../settings/preferences';
import type { AmbienceKind } from '../scene/environments';
import { MUSIC_TRACKS, subtitleAt, pickTrack, type MusicContext, type NarrationRecording } from './manifest';
import { SFX, type SfxName } from './sfx';

/**
 * Moteur audio du jeu (Web Audio) : quatre bus indépendants (musique, effets, ambiances,
 * narration) réglés par les préférences du joueur.
 *
 * - Aucun son avant la première interaction (règle des navigateurs) : le contexte audio est
 *   créé au premier geste du joueur (unlock), puis tout ce qui a été demandé entre-temps reprend.
 * - Effets et ambiances : synthétisés (originaux). Musique et narration : fichiers du registre
 *   (manifest.ts) dont les droits sont vérifiés ; aucun aujourd'hui.
 * - Onglet masqué : tout est suspendu.
 */
export interface Narrator {
  /** Lit un enregistrement ; onSubtitle reçoit le texte à afficher (vide = rien). */
  playNarration(rec: NarrationRecording, onSubtitle: (text: string) => void, onEnd?: () => void): void;
  pause(): void;
  resume(): void;
  stop(): void;
  readonly playing: boolean;
}

const RAMP = 0.08;

export class AudioEngine implements Narrator {
  private ctx: AudioContext | null = null;
  private buses: Partial<Record<VolumeChannel, GainNode>> = {};
  private prefs: Preferences;
  private wantedAmbience: AmbienceKind | null = null;
  private ambience: { kind: AmbienceKind; stop: () => void } | null = null;
  private wantedMusic: { context: MusicContext; region: RegionCode | null } | null = null;
  private music: { id: string; el: HTMLAudioElement } | null = null;
  private voice: { el: HTMLAudioElement; rec: NarrationRecording; timer: ReturnType<typeof setInterval> } | null = null;
  private noise: AudioBuffer | null = null;

  constructor(private readonly store: PreferenceStore) {
    this.prefs = store.get();
    store.subscribe((p) => {
      this.prefs = p;
      this.applyVolumes();
      if (!p.voiceEnabled) this.stop();
    });
    if (typeof document !== 'undefined') {
      const unlock = () => this.unlock();
      // Premier geste : création du contexte (pas d'écoute permanente au-delà).
      document.addEventListener('pointerdown', unlock, { once: true, capture: true });
      document.addEventListener('keydown', unlock, { once: true, capture: true });
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) void this.ctx.suspend();
        else void this.ctx.resume();
        if (this.music) document.hidden ? this.music.el.pause() : void this.music.el.play().catch(() => undefined);
      });
    }
  }

  /** Le son peut-il être joué (contexte créé après un geste) ? */
  get unlocked() {
    return this.ctx !== null && this.ctx.state !== 'closed';
  }

  unlock() {
    if (this.ctx || typeof window === 'undefined') return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
    } catch {
      return;
    }
    for (const ch of ['music', 'effects', 'ambience', 'voice'] as const) {
      const g = this.ctx.createGain();
      g.gain.value = effectiveVolume(this.prefs, ch);
      g.connect(this.ctx.destination);
      this.buses[ch] = g;
    }
    void this.ctx.resume();
    if (this.wantedAmbience) this.setAmbience(this.wantedAmbience);
    if (this.wantedMusic) this.setMusic(this.wantedMusic.context, this.wantedMusic.region);
  }

  private applyVolumes() {
    if (!this.ctx) return;
    for (const ch of ['music', 'effects', 'ambience', 'voice'] as const) {
      this.buses[ch]?.gain.setTargetAtTime(effectiveVolume(this.prefs, ch), this.ctx.currentTime, RAMP);
    }
    if (this.music) this.music.el.volume = effectiveVolume(this.prefs, 'music');
    if (this.voice) this.voice.el.volume = effectiveVolume(this.prefs, 'voice');
  }

  /** Effet sonore court ; ignoré si le son n'est pas encore autorisé ou si le volume est nul. */
  play(name: SfxName) {
    const ctx = this.ctx;
    const bus = this.buses.effects;
    if (!ctx || !bus || effectiveVolume(this.prefs, 'effects') === 0) return;
    const t0 = ctx.currentTime + 0.01;
    for (const note of SFX[name]) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = note.wave;
      osc.frequency.setValueAtTime(note.freq, t0 + note.at);
      if (note.glide) osc.frequency.exponentialRampToValueAtTime(note.glide, t0 + note.at + note.dur);
      const peak = 0.22 * note.gain;
      env.gain.setValueAtTime(0.0001, t0 + note.at);
      env.gain.exponentialRampToValueAtTime(peak, t0 + note.at + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + note.at + note.dur);
      osc.connect(env).connect(bus);
      osc.start(t0 + note.at);
      osc.stop(t0 + note.at + note.dur + 0.05);
      osc.onended = () => {
        osc.disconnect();
        env.disconnect();
      };
    }
  }

  private noiseBuffer(ctx: AudioContext) {
    if (this.noise) return this.noise;
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b = 0;
    // Bruit « brun » (doux) : intégration d'un bruit blanc.
    for (let i = 0; i < len; i++) {
      b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = b * 3.5;
    }
    this.noise = buf;
    return buf;
  }

  /** Ambiance synthétisée du décor (vent, forêt, vagues, hauts plateaux, ville) ; null = silence. */
  setAmbience(kind: AmbienceKind | null) {
    this.wantedAmbience = kind;
    if (this.ambience?.kind === kind) return;
    this.ambience?.stop();
    this.ambience = null;
    const ctx = this.ctx;
    const bus = this.buses.ambience;
    if (!ctx || !bus || !kind) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    const level = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const shape: Record<AmbienceKind, { type: BiquadFilterType; freq: number; q: number; gain: number; rate: number; depth: number }> = {
      wind: { type: 'bandpass', freq: 500, q: 0.6, gain: 0.35, rate: 0.07, depth: 0.25 },
      forest: { type: 'lowpass', freq: 900, q: 0.3, gain: 0.25, rate: 0.05, depth: 0.08 },
      waves: { type: 'lowpass', freq: 650, q: 0.5, gain: 0.45, rate: 0.12, depth: 0.4 },
      highland: { type: 'bandpass', freq: 380, q: 0.7, gain: 0.3, rate: 0.04, depth: 0.2 },
      city: { type: 'lowpass', freq: 300, q: 0.4, gain: 0.25, rate: 0.03, depth: 0.05 },
    };
    const s = shape[kind];
    filter.type = s.type;
    filter.frequency.value = s.freq;
    filter.Q.value = s.q;
    level.gain.value = 0;
    level.gain.setTargetAtTime(s.gain, ctx.currentTime, 1.2);
    lfo.frequency.value = s.rate;
    lfoGain.gain.value = s.gain * s.depth;
    lfo.connect(lfoGain).connect(level.gain);
    src.connect(filter).connect(level).connect(bus);
    src.start();
    lfo.start();
    // Forêt : quelques appels discrets et irréguliers (sifflements synthétiques, pas d'enregistrement).
    let chirp: ReturnType<typeof setTimeout> | null = null;
    if (kind === 'forest' || kind === 'highland') {
      const schedule = () => {
        chirp = setTimeout(() => {
          if (!this.ctx || this.ambience?.kind !== kind) return;
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          const t = ctx.currentTime;
          const f = 1800 + Math.random() * 1600;
          o.type = 'sine';
          o.frequency.setValueAtTime(f, t);
          o.frequency.exponentialRampToValueAtTime(f * (0.7 + Math.random() * 0.6), t + 0.18);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.03, t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
          o.connect(g).connect(bus);
          o.start(t);
          o.stop(t + 0.25);
          o.onended = () => {
            o.disconnect();
            g.disconnect();
          };
          schedule();
        }, 3000 + Math.random() * 7000);
      };
      schedule();
    }
    this.ambience = {
      kind,
      stop: () => {
        if (chirp) clearTimeout(chirp);
        level.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
        setTimeout(() => {
          src.stop();
          lfo.stop();
          [src, filter, level, lfo, lfoGain].forEach((n) => n.disconnect());
        }, 1500);
      },
    };
  }

  /** Musique d'un contexte (et d'une région si un morceau régional existe) ; aucune si le registre est vide. */
  setMusic(context: MusicContext, region: RegionCode | null = null) {
    this.wantedMusic = { context, region };
    const track = pickTrack(MUSIC_TRACKS, context, region);
    if (this.music?.id === track?.id) return;
    this.music?.el.pause();
    this.music = null;
    if (!track || !this.ctx) return;
    const el = new Audio(track.src);
    el.loop = track.loop;
    el.volume = effectiveVolume(this.prefs, 'music');
    this.music = { id: track.id, el };
    void el.play().catch(() => undefined);
  }

  get currentMusic() {
    return this.music?.id ?? null;
  }

  // --- Narration (enregistrements autorisés uniquement) ---
  get playing() {
    return !!this.voice && !this.voice.el.paused;
  }

  playNarration(rec: NarrationRecording, onSubtitle: (text: string) => void, onEnd?: () => void) {
    this.stop();
    if (!this.prefs.voiceEnabled) return;
    const el = new Audio(rec.src);
    el.volume = effectiveVolume(this.prefs, 'voice');
    const update = () => onSubtitle(this.prefs.subtitles ? subtitleAt(rec, el.currentTime) : '');
    const timer = setInterval(update, 250);
    el.addEventListener('ended', () => {
      this.stop();
      onSubtitle('');
      onEnd?.();
    });
    this.voice = { el, rec, timer };
    update();
    void el.play().catch(() => this.stop());
  }

  pause() {
    this.voice?.el.pause();
  }
  resume() {
    void this.voice?.el.play().catch(() => undefined);
  }
  stop() {
    if (!this.voice) return;
    clearInterval(this.voice.timer);
    this.voice.el.pause();
    this.voice = null;
  }
}
