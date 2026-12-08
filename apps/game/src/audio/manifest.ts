import type { Locale, RegionCode } from '@jcc/shared';

/**
 * Registre des ressources audio ENREGISTRÉES (musiques, narrations). Une ressource n'est jouée que
 * si son fichier existe, si ses droits sont vérifiés par une personne et si son auteur, sa licence
 * et son crédit sont renseignés. Aucun enregistrement n'est disponible à ce jour : les listes sont
 * vides et le jeu fonctionne sans elles (effets et ambiances synthétisés uniquement).
 *
 * Pour ajouter une ressource : déposer le fichier dans apps/game/public/audio/…, compléter une
 * entrée ci-dessous (droits obtenus par écrit), puis passer rightsVerified à true.
 */
export type MusicContext = 'menu' | 'exploration' | 'region' | 'destination' | 'quiz' | 'discovery' | 'victory' | 'event' | 'competition';
export const MUSIC_CONTEXTS: readonly MusicContext[] = ['menu', 'exploration', 'region', 'destination', 'quiz', 'discovery', 'victory', 'event', 'competition'];

export interface AudioRights {
  /** Chemin public (ex. /audio/music/menu-01.ogg). */
  src: string;
  title: string;
  author: string;
  license: string;
  credit: string;
  /** Droits vérifiés par une personne autorisée (contrat, licence écrite). */
  rightsVerified: boolean;
}

export interface MusicTrack extends AudioRights {
  id: string;
  contexts: MusicContext[];
  /** Identité sonore régionale : morceau réservé à une région (facultatif). */
  region?: RegionCode;
  loop: boolean;
}

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

export interface NarrationRecording extends AudioRights {
  id: string;
  kind: 'region' | 'destination' | 'place' | 'history' | 'culture' | 'discovery';
  /** Code de région ou identifiant (slug) de destination. */
  key: string;
  locale: Locale;
  /** Voix : personne enregistrée (accord écrit) — jamais une voix de synthèse non autorisée. */
  speaker: string;
  /** Texte intégral lu (sous-titres de repli si aucun repère horaire). */
  transcript: string;
  cues?: SubtitleCue[];
  /** Prononciation des noms camerounais vérifiée (langue et appellation locales). */
  pronunciationChecked: boolean;
  durationSeconds: number;
}

export const MUSIC_TRACKS: readonly MusicTrack[] = [];
export const NARRATIONS: readonly NarrationRecording[] = [];

export const playable = (r: AudioRights) =>
  r.rightsVerified && r.src.startsWith('/audio/') && [r.title, r.author, r.license, r.credit].every((v) => v.trim() !== '');

/** Morceau pour un contexte : d'abord celui de la région, sinon un morceau général du contexte. */
export function pickTrack(tracks: readonly MusicTrack[], context: MusicContext, region?: RegionCode | null): MusicTrack | null {
  const ok = tracks.filter((t) => playable(t) && t.contexts.includes(context));
  return (region ? ok.find((t) => t.region === region) : undefined) ?? ok.find((t) => !t.region) ?? null;
}

/** Narration disponible pour un sujet dans la langue du joueur (jamais dans une autre langue). */
export function pickNarration(list: readonly NarrationRecording[], kind: NarrationRecording['kind'], key: string, locale: Locale) {
  return list.find((r) => r.kind === kind && r.key === key && r.locale === locale && playable(r) && r.pronunciationChecked) ?? null;
}

/** Sous-titre affiché à l'instant t (repli : transcription entière). */
export function subtitleAt(r: Pick<NarrationRecording, 'cues' | 'transcript'>, t: number): string {
  if (!r.cues?.length) return r.transcript;
  return r.cues.find((c) => t >= c.start && t < c.end)?.text ?? '';
}

/** Ce qui reste à fournir, par contexte et par région (rapport, back-office). */
export function missingAudio(tracks: readonly MusicTrack[] = MUSIC_TRACKS) {
  return {
    contexts: MUSIC_CONTEXTS.filter((c) => !tracks.some((t) => playable(t) && t.contexts.includes(c))),
    narrations: NARRATIONS.filter(playable).length,
  };
}
