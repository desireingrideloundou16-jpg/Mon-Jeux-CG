import type { BackendMode, Locale, RegionCode } from '@jcc/shared';

export interface PlayerSession {
  userId: string;
  email: string;
}

/** Profil du joueur tel que renvoyé par le serveur (table `profiles`, lecture limitée par RLS). */
export interface PlayerProfile {
  pseudonym: string;
  regionCode: RegionCode;
  locale: Locale;
  avatarKey: string;
}

export interface NewProfile {
  pseudonym: string;
  regionCode: RegionCode;
  locale: Locale;
  avatarKey: string;
}

export type SignUpResult = 'signed_in' | 'confirmation_required';

/**
 * Accès au compte joueur. Deux implémentations :
 * - `SupabaseAccountAdapter` : réelle (Supabase Auth + fonctions SQL `create_my_profile`, etc.) ;
 * - `MockAccountAdapter` : SIMULÉE, développement uniquement, sans aucune sécurité.
 * Toute règle qui compte (pseudonyme libre, région valide, avatar de départ, profil unique,
 * pack de bienvenue) est vérifiée côté serveur ; le client ne fait que pré-valider.
 */
export interface AccountAdapter {
  readonly mode: BackendMode;
  getSession(): Promise<PlayerSession | null>;
  signInWithPassword(email: string, password: string): Promise<void>;
  signUpWithPassword(email: string, password: string): Promise<SignUpResult>;
  signInWithGoogle(): Promise<void>;
  signOut(): Promise<void>;
  getMyProfile(): Promise<PlayerProfile | null>;
  listStarterAvatars(): Promise<string[]>;
  isPseudonymAvailable(pseudonym: string): Promise<boolean>;
  createMyProfile(profile: NewProfile): Promise<PlayerProfile>;
  onChange(listener: () => void): () => void;

  // --- Réinitialisation du mot de passe (§17.3, §19.3) ---
  /**
   * Demande l'envoi d'un lien de réinitialisation. Réponse IDENTIQUE que l'adresse ait un
   * compte ou non (le serveur ne révèle pas l'existence des comptes).
   */
  requestPasswordReset(email: string): Promise<void>;
  /** Vrai quand le joueur est revenu par un lien de réinitialisation et doit choisir un nouveau mot de passe. */
  isPasswordRecovery(): boolean;
  /** Enregistre le nouveau mot de passe (session de réinitialisation requise) et ferme les autres sessions. */
  updatePassword(newPassword: string): Promise<void>;
  /** Erreur lue dans l'adresse de retour (lien expiré ou déjà utilisé), donnée une seule fois. */
  takeRedirectError(): string | null;
  /** Mode simulé uniquement : imite l'ouverture du lien reçu par e-mail. */
  simulateRecoveryLink?(): void;
}
