import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AdStatus,
  CollectionView,
  CollectiveRanking,
  LivesState,
  CollectiveChallenge,
  ComebackStatus,
  MinigameEntry,
  MinigameKey,
  MinigameResult,
  PlayerProgression,
  StartResult,
} from '@jcc/shared';
import { mediaLinks } from './media';

/** Défis collectifs, récompense de retour, collections de cartes, mini-jeux, vie contre publicité (migrations 0018 et 0019). */
export interface ExtrasApi {
  collective(): Promise<CollectiveChallenge[]>;
  claimCollective(id: string): Promise<CollectiveChallenge>;
  ranking(id: string): Promise<CollectiveRanking>;
  comeback(): Promise<ComebackStatus>;
  claimComeback(): Promise<{ status: 'ok'; progress: PlayerProgression }>;
  collections(): Promise<CollectionView[]>;
  claimCollection(key: string): Promise<CollectionView>;
  minigames(): Promise<MinigameEntry[]>;
  startMinigame(key: MinigameKey, requestId: string): Promise<StartResult>;
  /** Carte mystère : point (coordonnées vérifiées) de la question servie. */
  mapPoint(attemptId: string, position: number): Promise<{ latitude: number; longitude: number }>;
  minigameResult(attemptId: string): Promise<MinigameResult>;
  adStatus(): Promise<AdStatus>;
  /** Vie accordée par le serveur contre une vérification enregistrée par la régie (jamais une déclaration du client). */
  adLifeClaim(verificationId: string): Promise<{ status: 'ok'; lives: LivesState }>;
  /**
   * URL temporaire d'un visuel Storage déjà préparé (compartiment = premier segment du chemin).
   * null si le média n'est pas publié et autorisé, ou pas encore préparé (migration 0027).
   */
  assetUrl(path: string): string | null;
  /** Demande au serveur les liens temporaires des visuels à afficher. */
  prepareAssets(paths: readonly string[]): Promise<void>;
}

export class SupabaseExtrasApi implements ExtrasApi {
  constructor(private readonly client: SupabaseClient) {}

  private async call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw error;
    return data as T;
  }
  collective() {
    return this.call<CollectiveChallenge[]>('collective_challenges_list');
  }
  claimCollective(id: string) {
    return this.call<CollectiveChallenge>('collective_claim', { p_id: id });
  }
  comeback() {
    return this.call<ComebackStatus>('comeback_status');
  }
  claimComeback() {
    return this.call<{ status: 'ok'; progress: PlayerProgression }>('comeback_claim');
  }
  ranking(id: string) {
    return this.call<CollectiveRanking>('collective_challenge_ranking', { p_id: id });
  }
  collections() {
    return this.call<CollectionView[]>('collections_overview');
  }
  claimCollection(key: string) {
    return this.call<CollectionView>('collection_claim', { p_key: key });
  }
  minigames() {
    return this.call<MinigameEntry[]>('minigames_catalog');
  }
  startMinigame(key: MinigameKey, requestId: string) {
    return this.call<StartResult>('quiz_start_minigame', { p_key: key, p_request_id: requestId });
  }
  mapPoint(attemptId: string, position: number) {
    return this.call<{ latitude: number; longitude: number }>('minigame_map_point', { p_attempt_id: attemptId, p_position: position });
  }
  minigameResult(attemptId: string) {
    return this.call<MinigameResult>('minigame_result', { p_attempt_id: attemptId });
  }
  adStatus() {
    return this.call<AdStatus>('ad_status');
  }
  adLifeClaim(verificationId: string) {
    return this.call<{ status: 'ok'; lives: LivesState }>('ad_life_claim', { p_verification_id: verificationId });
  }
  assetUrl(path: string) {
    return mediaLinks(this.client).url(path);
  }
  prepareAssets(paths: readonly string[]) {
    return mediaLinks(this.client).prepare(paths);
  }
}
