import { REGION_CODES, LOCALES, validatePseudonym } from '@jcc/shared';
import { AccountError } from './errors';
import type { AccountAdapter, NewProfile, PlayerProfile, PlayerSession, SignUpResult } from './types';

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
    this.profile = null;
    this.emit();
  }

  async getMyProfile() {
    return this.session ? this.profile : null;
  }

  async listStarterAvatars() {
    return [...MockAccountAdapter.AVATARS];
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
    if (!MockAccountAdapter.AVATARS.includes(input.avatarKey)) throw new AccountError('invalid_avatar');
    this.profile = { ...input, pseudonym };
    this.emit();
    return this.profile;
  }

  onChange(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private assertPseudonym(pseudonym: string) {
    if (validatePseudonym(pseudonym)) throw new AccountError('pseudonym_invalid');
    const lower = pseudonym.toLowerCase();
    // Même comparaison que le serveur : casse et accents ignorés (« Ádmin » = « admin »).
    const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (MockAccountAdapter.RESERVED.some((r) => fold(r) === fold(pseudonym))) throw new AccountError('pseudonym_reserved');
    if (MockAccountAdapter.TAKEN.includes(lower)) throw new AccountError('pseudonym_taken');
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }
}
