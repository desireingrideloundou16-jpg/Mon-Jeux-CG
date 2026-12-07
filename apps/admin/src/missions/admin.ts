import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Missions quotidiennes et hebdomadaires (migration 0012). Lecture : modérateur et plus.
 * Création et modification : administrateur et plus (RLS missions_admin_write ; chaque
 * changement est journalisé par la base). Aucune suppression depuis l'interface : une mission
 * se désactive, ce qui conserve l'historique des réclamations des joueurs.
 */
export const MISSION_PERIODS = ['daily', 'weekly'] as const;
export const MISSION_METRICS = ['correct_answers', 'attempts_played', 'destinations_completed', 'daily_claims'] as const;
export type MissionPeriod = (typeof MISSION_PERIODS)[number];
export type MissionMetric = (typeof MISSION_METRICS)[number];

export interface MissionInput {
  period: MissionPeriod;
  metric: MissionMetric;
  target: number;
  titleFr: string;
  titleEn: string;
  rewardXp: number;
  rewardCoins: number;
  /** Objets offerts (clé du catalogue → quantité entière 1–100). */
  rewardItems: Record<string, number>;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
}
export interface MissionRecord extends MissionInput {
  id: string;
  updatedAt: string;
}

/** Barèmes économiques tels qu'enregistrés (lecture seule ; décidés hors interface, §21). */
export interface EconomyStatus {
  /** Fuseau valide, ou null : récompenses quotidiennes et missions désactivées. */
  timezone: string | null;
  weekStartsOn: number | null;
  dailyRewards: { xp?: number; coins?: number; items?: Record<string, number> }[];
  lifePrice: number | null;
  itemPrices: Record<string, number | null>;
  /** Seuils d'XP des niveaux (50 au plus) ; vide = niveaux non définis. */
  levelThresholds: number[];
  /** Titres et récompenses de niveau enregistrés. */
  levelRewards: { level: number; titleFr: string | null; titleEn: string | null; coins: number; items: Record<string, number> }[];
  /** Titres des niveaux (cahier des charges, modifiables). */
  levelTitles: { level: number; fr: string | null; en: string | null }[];
  /** Paliers de série : récompenses définies par l'équipe (vide = non définis). */
  streakMilestones: { day: number; xp: number; coins: number; items: Record<string, number>; badge: string | null; cards: number }[];
}

export interface MissionsAdmin {
  list(): Promise<MissionRecord[]>;
  save(input: MissionInput, id: string | null): Promise<void>;
  status(): Promise<EconomyStatus>;
}

export const MISSION_ADMIN_ERRORS = ['forbidden', 'mission_invalid_reward', 'demo_content_forbidden', 'invalid_data', 'unknown'] as const;
export type MissionAdminError = (typeof MISSION_ADMIN_ERRORS)[number];

export function missionAdminErrorCode(e: unknown): MissionAdminError {
  const err = e as { code?: string; message?: string } | null;
  const msg = String(err?.message ?? e ?? '');
  if (err?.code === '42501' && msg.includes('demo_content_forbidden')) return 'demo_content_forbidden';
  if (msg.includes('mission_invalid_reward')) return 'mission_invalid_reward';
  if (err?.code === '42501' || /row-level security|forbidden/i.test(msg)) return 'forbidden';
  if (err?.code?.startsWith('23') || err?.code?.startsWith('22')) return 'invalid_data';
  return 'unknown';
}

const COLUMNS = 'id, period, metric, target, title_fr, title_en, reward_xp, reward_coins, reward_items, is_active, starts_at, ends_at, updated_at';
type Row = Record<string, unknown>;

export function toMission(r: Row): MissionRecord {
  return {
    id: String(r.id),
    period: r.period as MissionPeriod,
    metric: r.metric as MissionMetric,
    target: Number(r.target),
    titleFr: String(r.title_fr),
    titleEn: String(r.title_en),
    rewardXp: Number(r.reward_xp),
    rewardCoins: Number(r.reward_coins),
    rewardItems: (r.reward_items ?? {}) as Record<string, number>,
    isActive: r.is_active === true,
    startsAt: (r.starts_at as string | null) ?? null,
    endsAt: (r.ends_at as string | null) ?? null,
    updatedAt: String(r.updated_at),
  };
}

const toRow = (i: MissionInput) => ({
  period: i.period,
  metric: i.metric,
  target: i.target,
  title_fr: i.titleFr,
  title_en: i.titleEn,
  reward_xp: i.rewardXp,
  reward_coins: i.rewardCoins,
  reward_items: Object.fromEntries(Object.entries(i.rewardItems).filter(([, n]) => n > 0)),
  is_active: i.isActive,
  starts_at: i.startsAt,
  ends_at: i.endsAt,
});

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export class SupabaseMissionsAdmin implements MissionsAdmin {
  constructor(private readonly client: SupabaseClient) {}

  async list() {
    const { data, error } = await this.client.from('missions').select(COLUMNS).order('period').order('created_at');
    if (error) throw error;
    return (data as Row[]).map(toMission);
  }
  async save(input: MissionInput, id: string | null) {
    const q = id
      ? this.client.from('missions').update(toRow(input)).eq('id', id).select('id')
      : this.client.from('missions').insert(toRow(input)).select('id');
    const { data, error } = await q;
    if (error) throw error;
    // RLS : une mise à jour refusée ne renvoie aucune ligne (et aucune erreur).
    if (!data?.length) throw Object.assign(new Error('forbidden'), { code: '42501' });
  }
  async status(): Promise<EconomyStatus> {
    const { data, error } = await this.client.rpc('admin_economy_status');
    if (error) throw error;
    const d = data as { timezone: string | null; calendar: Row | null; daily: Row | null; shop: Row | null; level_thresholds?: number[] | null; level_rewards?: Row[]; level_titles?: Row[]; streak_milestones?: Row[] };
    const prices = (d.shop?.item_prices ?? {}) as Record<string, unknown>;
    return {
      timezone: d.timezone,
      weekStartsOn: num(d.calendar?.week_starts_on),
      dailyRewards: Array.isArray(d.daily?.streak_rewards) ? (d.daily!.streak_rewards as EconomyStatus['dailyRewards']) : [],
      lifePrice: num(d.shop?.life_price_coins),
      itemPrices: Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, num(v)])),
      levelThresholds: Array.isArray(d.level_thresholds) ? d.level_thresholds : [],
      levelRewards: (d.level_rewards ?? []).map((r) => ({
        level: Number(r.level),
        titleFr: (r.title_fr as string | null) ?? null,
        titleEn: (r.title_en as string | null) ?? null,
        coins: Number(r.coins ?? 0),
        items: (r.items ?? {}) as Record<string, number>,
      })),
      levelTitles: (d.level_titles ?? []).map((r) => {
        const title = (r.title ?? {}) as { fr?: string | null; en?: string | null };
        return { level: Number(r.level), fr: title.fr ?? null, en: title.en ?? null };
      }),
      streakMilestones: (d.streak_milestones ?? []).map((m) => {
        const r = (m.reward ?? {}) as Row;
        const badge = r.badge as { name?: { fr?: string } } | null;
        return {
          day: Number(m.day), xp: Number(r.xp ?? 0), coins: Number(r.coins ?? 0), items: (r.items ?? {}) as Record<string, number>,
          badge: badge?.name?.fr ?? null, cards: Array.isArray(r.cards) ? r.cards.length : 0,
        };
      }),
    };
  }
}
