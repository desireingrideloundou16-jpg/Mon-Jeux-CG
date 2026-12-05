import type { AdminRole } from '@jcc/shared';
import type { CharacterCatalog } from '../characters/catalog';
import type { QuestionBank } from '../questions/bank';
import type { DestinationAdmin } from '../destinations/admin';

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
  /** Catalogue des personnages de départ (section « Personnages »). */
  readonly characters: CharacterCatalog;
  /** Banque de questions (section « Banque de questions »). */
  readonly questions: QuestionBank;
  /** Destinations (section « Destinations »). */
  readonly destinations: DestinationAdmin;
  /** Mode simulé uniquement : changer de rôle pour vérifier l'affichage. */
  setRole?(role: AdminRole | null): void;
}
