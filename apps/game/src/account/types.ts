import type { BackendMode, CharacterPresentation, Locale, RegionCode } from '@jcc/shared';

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

/**
 * Personnage de départ proposé au joueur (personnages ACTIFS du catalogue uniquement).
 * Les textes sont fournis dans les deux langues : l'interface choisit selon la langue courante.
 */
export interface StarterCharacter {
  key: string;
  name: { fr: string | null; en: string | null };
  description: { fr: string | null; en: string | null };
  presentation: CharacterPresentation | null;
  /** Adresse publique du portrait, ou null (silhouette neutre affichée). */
  imageUrl: string | null;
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
  /** Personnages de départ actifs, dans l'ordre d'affichage défini au back-office. */
  listStarterAvatars(): Promise<StarterCharacter[]>;
  /** Change le personnage du joueur connecté (fonction serveur `change_my_avatar`). */
  changeMyAvatar(avatarKey: string): Promise<PlayerProfile>;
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
