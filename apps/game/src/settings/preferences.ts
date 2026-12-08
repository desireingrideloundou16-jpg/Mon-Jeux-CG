/**
 * Préférences du joueur pour le son, la narration et les animations (enregistrées sur l'appareil).
 * Aucune valeur n'est envoyée au serveur. Par défaut : son coupé tant que le joueur n'a pas
 * interagi (règle des navigateurs), voix activée mais jamais lancée automatiquement pendant une
 * question, animations selon le réglage du système.
 */
export type MotionPreference = 'system' | 'reduced' | 'full';

export interface Preferences {
  /** Coupe tout le son. */
  muted: boolean;
  /** Volumes 0..1, indépendants. */
  music: number;
  effects: number;
  ambience: number;
  voice: number;
  /** Narration : voix et sous-titres. */
  voiceEnabled: boolean;
  subtitles: boolean;
  motion: MotionPreference;
}

export const DEFAULT_PREFERENCES: Readonly<Preferences> = {
  muted: false,
  music: 0.5,
  effects: 0.6,
  ambience: 0.4,
  voice: 0.9,
  voiceEnabled: true,
  subtitles: true,
  motion: 'system',
};

export const PREFERENCES_KEY = 'jcc.preferences.v1';
const VOLUMES = ['music', 'effects', 'ambience', 'voice'] as const;
export type VolumeChannel = (typeof VOLUMES)[number];
export const VOLUME_CHANNELS: readonly VolumeChannel[] = VOLUMES;

const clamp01 = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** Lecture tolérante : toute valeur invalide reprend la valeur par défaut. */
export function parsePreferences(raw: string | null): Preferences {
  let o: Record<string, unknown> = {};
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (v && typeof v === 'object' && !Array.isArray(v)) o = v as Record<string, unknown>;
  } catch {
    /* valeur corrompue : défauts */
  }
  const d = DEFAULT_PREFERENCES;
  return {
    muted: bool(o.muted, d.muted),
    music: clamp01(o.music, d.music),
    effects: clamp01(o.effects, d.effects),
    ambience: clamp01(o.ambience, d.ambience),
    voice: clamp01(o.voice, d.voice),
    voiceEnabled: bool(o.voiceEnabled, d.voiceEnabled),
    subtitles: bool(o.subtitles, d.subtitles),
    motion: o.motion === 'reduced' || o.motion === 'full' || o.motion === 'system' ? o.motion : d.motion,
  };
}

/** Animations réduites : choix explicite du joueur, sinon réglage du système. */
export function reducedMotion(p: Pick<Preferences, 'motion'>, systemReduced: boolean): boolean {
  return p.motion === 'reduced' || (p.motion === 'system' && systemReduced);
}

/** Volume effectif d'un canal (0 si coupé). */
export function effectiveVolume(p: Preferences, channel: VolumeChannel): number {
  if (p.muted) return 0;
  if (channel === 'voice' && !p.voiceEnabled) return 0;
  return p[channel];
}

type Listener = (p: Preferences) => void;

/** Magasin de préférences : lecture/écriture locales et abonnements. */
export class PreferenceStore {
  private value: Preferences;
  private listeners = new Set<Listener>();

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()) {
    let raw: string | null = null;
    try {
      raw = storage?.getItem(PREFERENCES_KEY) ?? null;
    } catch {
      raw = null;
    }
    this.value = parsePreferences(raw);
  }

  get(): Preferences {
    return { ...this.value };
  }

  set(patch: Partial<Preferences>) {
    this.value = parsePreferences(JSON.stringify({ ...this.value, ...patch }));
    try {
      this.storage?.setItem(PREFERENCES_KEY, JSON.stringify(this.value));
    } catch {
      /* stockage indisponible : la préférence vaut pour la session */
    }
    this.listeners.forEach((l) => l(this.get()));
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
