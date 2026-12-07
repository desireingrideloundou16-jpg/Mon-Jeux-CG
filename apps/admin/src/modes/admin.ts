import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * État des modes de jeu (défi du jour, quiz par catégorie, duels) pour le back-office, en
 * lecture seule (migration 0013, fonction `admin_modes_status`, modérateur et plus). Les règles
 * se décident hors de l'interface (§21) : une valeur nulle signifie « non définie », et le mode
 * correspondant reste fermé aux joueurs.
 */
export interface DailyQuestion {
  id: string;
  promptFr: string;
  categoryKey: string | null;
  difficulty: string | null;
  status: string;
}
export interface ModesStatus {
  daily: { questionCount: number | null; rewardXp: number; rewardCoins: number };
  category: { questionCount: number | null; passThreshold: number | null };
  duel: { questionCount: number | null; expiryHours: number | null; maxPending: number | null; winXp: number; winCoins: number };
  timezone: string | null;
  /** Jour du calendrier du jeu (AAAA-MM-JJ), null sans fuseau défini. */
  today: string | null;
  /** Questions du défi du jour, vides tant que personne n'a joué aujourd'hui (tirage à la demande). */
  todayQuestions: DailyQuestion[];
  todayPlayers: number;
  duels: Partial<Record<'pending' | 'active' | 'completed' | 'declined' | 'expired', number>>;
}

export interface ModesAdmin {
  status(): Promise<ModesStatus>;
}

/** Ouvertures calculées comme le serveur (mêmes conditions que les fonctions joueur). */
export const modesOpen = (s: ModesStatus) => ({
  daily: s.daily.questionCount !== null && s.timezone !== null,
  category: s.category.questionCount !== null,
  duel: s.duel.questionCount !== null && s.duel.expiryHours !== null && s.duel.maxPending !== null,
});

type Row = Record<string, unknown>;
/** Entier strictement positif, sinon « non défini » (comme `_rule_int` côté serveur). */
const pos = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null);
const zero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export function toModesStatus(d: Row): ModesStatus {
  const daily = (d.daily_challenge ?? {}) as Row;
  const cat = (d.category ?? {}) as Row;
  const duel = (d.duel ?? {}) as Row;
  return {
    daily: { questionCount: pos(daily.question_count), rewardXp: zero(daily.reward_xp), rewardCoins: zero(daily.reward_coins) },
    category: { questionCount: pos(cat.question_count), passThreshold: pos(cat.pass_threshold) },
    duel: {
      questionCount: pos(duel.question_count),
      expiryHours: pos(duel.expiry_hours),
      maxPending: pos(duel.max_pending),
      winXp: zero(duel.win_xp),
      winCoins: zero(duel.win_coins),
    },
    timezone: typeof d.timezone === 'string' ? d.timezone : null,
    today: typeof d.today === 'string' ? d.today : null,
    todayQuestions: ((d.today_questions ?? []) as Row[]).map((q) => ({
      id: String(q.id),
      promptFr: String(q.prompt_fr ?? ''),
      categoryKey: (q.category_key as string | null) ?? null,
      difficulty: (q.difficulty as string | null) ?? null,
      status: String(q.status ?? ''),
    })),
    todayPlayers: Number(d.today_players ?? 0),
    duels: (d.duels ?? {}) as ModesStatus['duels'],
  };
}

export class SupabaseModesAdmin implements ModesAdmin {
  constructor(private readonly client: SupabaseClient) {}
  async status() {
    const { data, error } = await this.client.rpc('admin_modes_status');
    if (error) throw error;
    return toModesStatus(data as Row);
  }
}
