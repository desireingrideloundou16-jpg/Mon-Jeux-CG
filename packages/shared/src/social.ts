import type { Bilingual } from './geography';

/**
 * Social (migrations 0016 et 0017) : profils publics simples, blocage, notifications (duels,
 * modération), signalements, avis sur les questions. Pas d'amis, pas de statut en ligne, pas
 * de messagerie privée (retirés du périmètre).
 */
export const REPORT_REASONS = ['insult', 'harassment', 'spam', 'inappropriate', 'cheating', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
/** Cibles d'un nouveau signalement (« message » : anciens signalements, historique seulement). */
export type ReportTargetKind = 'player' | 'question_comment';
export const NOTIFICATION_KINDS = ['duel_challenge', 'report_resolved', 'content_hidden', 'social_restricted', 'suggestion_reviewed', 'level_up', 'badge_earned', 'streak_milestone', 'duel_update', 'duel_result', 'tournament_match', 'league_changed', 'title_earned'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface PlayerCard {
  pseudonym: string;
  region_code: string;
  level: number | null;
}
export interface PublicProfile extends PlayerCard {
  is_me: boolean;
  xp: number;
  title: Bilingual | null;
  member_since: string;
  completed_destinations: number;
  stats: { answered: number; correct: number };
  duels_won: number;
  hall_of_fame: number;
}
export interface MyBlocks {
  blocked: { pseudonym: string; since: string }[];
  restricted_until: string | null;
}
export interface GameNotification {
  id: string;
  kind: NotificationKind;
  data: Record<string, unknown>;
  created_at: string;
  read: boolean;
}
export interface NotificationList {
  unread: number;
  items: GameNotification[];
}
/** Signal d'activité (toutes les 60 s) : notifications non lues, offre de retour. */
export interface ActivityPing {
  unread_notifications: number;
  comeback?: boolean;
  server_now: string;
}
export interface QuestionComment {
  id: string;
  pseudonym: string;
  body: string;
  created_at: string;
  mine: boolean;
}
export interface QuestionFeedback {
  question_id: string;
  my_rating: number | null;
  rating_avg: number | null;
  rating_count: number;
  comments: QuestionComment[];
  my_open_suggestions: number;
}
export interface ReviewedQuestion {
  position: number;
  question_id: string;
  prompt: Bilingual;
  is_correct: boolean | null;
  my_rating: number | null;
}
export interface Suggestion {
  id: string;
  kind: 'correction' | 'new_question';
  question_id: string | null;
  category_key: string | null;
  body: string;
  status: 'open' | 'accepted' | 'rejected';
  review_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}
