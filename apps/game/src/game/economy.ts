import type { SupabaseClient } from '@supabase/supabase-js';
import type { BonusResult, BuyResult, DailyStatus, HistoryKind, InventoryItem, MissionHistoryEntry, MissionsStatus, PlayerBadge, ShopCatalog, Transaction } from '@jcc/shared';

/**
 * Économie du joueur (migration 0012). Le client n'envoie que des intentions : acheter,
 * utiliser un bonus, réclamer. Montants, quantités et progression sont calculés par le serveur.
 */
export interface EconomyApi {
  inventory(): Promise<InventoryItem[]>;
  shop(): Promise<ShopCatalog>;
  /** item : clé d'objet ou « life ». requestId : généré une fois par clic (nouvelle tentative = même achat). */
  buy(item: string, requestId: string): Promise<BuyResult>;
  daily(): Promise<DailyStatus>;
  claimDaily(): Promise<DailyStatus>;
  missions(): Promise<MissionsStatus>;
  claimMission(missionId: string): Promise<MissionsStatus>;
  transactions(limit?: number, offset?: number): Promise<Transaction[]>;
  /** Historique filtré (XP, Quiz Coins ou objets ; null = tout). */
  history(kind: HistoryKind | null, limit?: number, offset?: number): Promise<Transaction[]>;
  /** Missions terminées (récompenses réclamées). */
  missionsHistory(limit?: number): Promise<MissionHistoryEntry[]>;
  /** Badges et trophées : obtenus et à obtenir. */
  badges(): Promise<PlayerBadge[]>;
  /** Bonus sur la question affichée (rejouer l'appel ne consomme pas un second objet). */
  useBonus(attemptId: string, position: number, item: string): Promise<BonusResult>;
  /** Bonus déjà utilisés dans une partie (reprise). */
  bonuses(attemptId: string): Promise<BonusResult[]>;
}

export class SupabaseEconomyApi implements EconomyApi {
  constructor(private readonly client: SupabaseClient) {}

  private async call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw error;
    return data as T;
  }

  inventory() {
    return this.call<InventoryItem[]>('get_my_inventory');
  }
  shop() {
    return this.call<ShopCatalog>('shop_catalog');
  }
  buy(item: string, requestId: string) {
    return this.call<BuyResult>('shop_buy', { p_item: item, p_request_id: requestId });
  }
  daily() {
    return this.call<DailyStatus>('daily_status');
  }
  claimDaily() {
    return this.call<DailyStatus>('daily_claim');
  }
  missions() {
    return this.call<MissionsStatus>('missions_status');
  }
  claimMission(missionId: string) {
    return this.call<MissionsStatus>('mission_claim', { p_mission_id: missionId });
  }
  transactions(limit = 50, offset = 0) {
    return this.call<Transaction[]>('get_my_transactions', { p_limit: limit, p_offset: offset });
  }
  history(kind: HistoryKind | null, limit = 50, offset = 0) {
    return this.call<Transaction[]>('get_my_history', { p_kind: kind, p_limit: limit, p_offset: offset });
  }
  missionsHistory(limit = 30) {
    return this.call<MissionHistoryEntry[]>('missions_history', { p_limit: limit });
  }
  badges() {
    return this.call<PlayerBadge[]>('get_my_badges');
  }
  useBonus(attemptId: string, position: number, item: string) {
    return this.call<BonusResult>('quiz_use_bonus', { p_attempt_id: attemptId, p_position: position, p_item: item });
  }
  bonuses(attemptId: string) {
    return this.call<BonusResult[]>('quiz_my_bonuses', { p_attempt_id: attemptId });
  }
}
