import type { AdminRole } from '@jcc/shared';
import type { QuestionBank } from '../questions/bank';
import type { DestinationAdmin } from '../destinations/admin';
import type { GeographyAdmin } from '../geography/admin';
import type { MissionsAdmin } from '../missions/admin';
import type { ModesAdmin } from '../modes/admin';
import type { ContentAdmin } from '../content/admin';
import type { ExtrasAdmin } from '../extras/admin';
import type { AnalyticsAdmin } from '../analytics/admin';
import type { CompetitionAdmin } from '../competition/admin';
import type { ModerationAdmin } from '../moderation/admin';

export type AuthMode = 'supabase' | 'mock' | 'local';

export interface AdminSession {
  userId: string;
  email: string;
  /** null = compte connecté mais pas membre du back-office (ou suspendu). */
  role: AdminRole | null;
}

export interface CreatedInvitation {
  id: string;
  /** Jeton en clair, affiché UNE seule fois ; seul son hachage est stocké en base. */
  token: string;
  expiresAt: string;
}

export interface AuthAdapter {
  readonly mode: AuthMode;
  getSession(): Promise<AdminSession | null>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  acceptInvitation(token: string): Promise<void>;
  createInvitation(email: string, role: AdminRole): Promise<CreatedInvitation>;
  onChange(listener: () => void): () => void;
  /** Banque de questions (section « Banque de questions »). */
  readonly questions: QuestionBank;
  /** Destinations (section « Destinations »). */
  readonly destinations: DestinationAdmin;
  /** Découpage administratif (section « Géographie »). */
  readonly geography: GeographyAdmin;
  /** Missions des joueurs et état des barèmes économiques (section « Missions »). */
  readonly missions: MissionsAdmin;
  /** Règles et activité des modes de jeu (section « Modes de jeu », lecture seule). */
  readonly modes: ModesAdmin;
  /** Production du contenu : suivi, qualité, import de lots, catalogue des destinations. */
  readonly content: ContentAdmin;
  /** Collections, défis collectifs, questions des mini-jeux, état retour et publicité. */
  readonly extras: ExtrasAdmin;
  /** Indicateurs agrégés (section « Statistiques », administrateurs). */
  readonly analytics: AnalyticsAdmin;
  /** Tournois, saisons et ligues (section « Compétition »). */
  readonly competition: CompetitionAdmin;
  /** Signalements, restrictions, commentaires, suggestions et retours des joueurs (section « Modération »). */
  readonly moderation: ModerationAdmin;
  /** Mode simulé uniquement : changer de rôle pour vérifier l'affichage. */
  setRole?(role: AdminRole | null): void;
}
