import { REGION_CODES, LOCALES, foldPseudonym, validatePseudonym } from '@jcc/shared';
import { AccountError } from './errors';
import type { AccountAdapter, NewProfile, PlayerProfile, PlayerSession, SignUpResult, StarterCharacter } from './types';

/**
 * ⚠️ MODE SIMULÉ — AUCUNE SÉCURITÉ RÉELLE, AUCUNE DONNÉE ENREGISTRÉE.
 * Sert uniquement à parcourir les écrans en développement, sans projet Supabase.
 * Imite les refus du serveur pour que l'interface puisse être vérifiée, mais ne
 * remplace pas les fonctions SQL, seules à faire foi. Interdit en production
 * (voir resolveBackendMode). Tout est perdu au rechargement de la page.
 */
export class MockAccountAdapter implements AccountAdapter {
  readonly mode = 'mock' as const;
  /** Avatars FICTIFS, uniquement pour le mode simulé : le vrai catalogue viendra du back-office. */
  static readonly AVATARS = ['mock-avatar-1', 'mock-avatar-2', 'mock-avatar-3'];
  /** Pseudonyme déjà « pris » pour pouvoir tester ce cas à la main. */
  static readonly TAKEN = ['joueur237'];
  private static readonly RESERVED = ['admin', 'administrateur', 'moderateur', 'modérateur', 'moderator', 'support', 'staff', 'officiel', 'official', 'system', 'root'];

  private session: PlayerSession | null = null;
  private recovery = false;
  /** Adresses ayant demandé une réinitialisation (pour vérification à la main et dans les tests). */
  readonly resetRequests: string[] = [];
  private profile: PlayerProfile | null = null;
  private listeners = new Set<() => void>();

  async getSession() {
    return this.session;
  }

  async signInWithPassword(email: string) {
    this.session = { userId: 'mock-player', email };
    this.emit();
  }

  async signUpWithPassword(email: string, password: string): Promise<SignUpResult> {
    if (password.length < 8) throw new AccountError('weak_password');
    this.session = { userId: 'mock-player', email };
    this.emit();
    return 'signed_in';
  }

  async signInWithGoogle(): Promise<void> {
    throw new AccountError('requires_supabase');
  }

  async signOut() {
    this.session = null;
    this.recovery = false;
    this.profile = null;
    this.emit();
  }

  async getMyProfile() {
    return this.session ? this.profile : null;
  }

  /** Personnages retirés du catalogue simulé (pour vérifier le comportement de secours). */
  private readonly retired = new Set<string>();

  async listStarterAvatars(): Promise<StarterCharacter[]> {
    // Exemples FICTIFS, sans visuel : aucune direction artistique n'est choisie ici.
    return MockAccountAdapter.AVATARS.filter((k) => !this.retired.has(k)).map((key, i) => ({
      key,
      name: { fr: `Personnage fictif ${i + 1}`, en: `Placeholder character ${i + 1}` },
      description: { fr: 'Exemple du mode simulé.', en: 'Simulated-mode example.' },
      presentation: null,
      imageUrl: null,
    }));
  }

  async changeMyAvatar(avatarKey: string): Promise<PlayerProfile> {
    if (!this.session) throw new AccountError('not_authenticated');
    if (!this.profile) throw new AccountError('profile_not_found');
    if (!this.isAvailable(avatarKey)) throw new AccountError('invalid_avatar');
    this.profile = { ...this.profile, avatarKey };
    this.emit();
    return this.profile;
  }

  /** Outil du mode simulé : imite la désactivation d'un personnage depuis le back-office. */
  retireCharacter(key: string) {
    this.retired.add(key);
  }

  private isAvailable(key: string) {
    return MockAccountAdapter.AVATARS.includes(key) && !this.retired.has(key);
  }

  async isPseudonymAvailable(pseudonym: string) {
    try {
      this.assertPseudonym(pseudonym.trim());
      return true;
    } catch {
      return false;
    }
  }

  async createMyProfile(input: NewProfile): Promise<PlayerProfile> {
    if (!this.session) throw new AccountError('not_authenticated');
    if (this.profile) throw new AccountError('profile_already_exists');
    const pseudonym = input.pseudonym.trim();
    this.assertPseudonym(pseudonym);
    if (!(REGION_CODES as readonly string[]).includes(input.regionCode)) throw new AccountError('invalid_region');
    if (!(LOCALES as readonly string[]).includes(input.locale)) throw new AccountError('invalid_locale');
    if (!this.isAvailable(input.avatarKey)) throw new AccountError('invalid_avatar');
    this.profile = { ...input, pseudonym };
    this.emit();
    return this.profile;
  }

  async requestPasswordReset(email: string) {
    this.resetRequests.push(email);
  }

  isPasswordRecovery() {
    return this.recovery;
  }

  async updatePassword(newPassword: string) {
    if (!this.session || !this.recovery) throw new AccountError('not_authenticated');
    if (newPassword.length < 8) throw new AccountError('weak_password');
    this.recovery = false;
    this.emit();
  }

  takeRedirectError() {
    return null;
  }

  /** Imite le retour par le lien reçu : session de réinitialisation ouverte. */
  simulateRecoveryLink() {
    const email = this.resetRequests.at(-1) ?? 'joueur@example.invalid';
    this.session = { userId: 'mock-player', email };
    this.recovery = true;
    this.emit();
  }

  onChange(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private assertPseudonym(pseudonym: string) {
    if (validatePseudonym(pseudonym)) throw new AccountError('pseudonym_invalid');
    // Même normalisation que le serveur : casse, accents et barres ignorés (« Ádmin » = « admin »).
    const key = foldPseudonym(pseudonym);
    if (MockAccountAdapter.RESERVED.some((r) => foldPseudonym(r) === key)) throw new AccountError('pseudonym_reserved');
    if (MockAccountAdapter.TAKEN.some((t) => foldPseudonym(t) === key)) throw new AccountError('pseudonym_taken');
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }
}
