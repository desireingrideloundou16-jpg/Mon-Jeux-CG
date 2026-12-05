import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isLocalBackendUrl, type Locale, type RegionCode } from '@jcc/shared';
import { parseAuthRedirect } from './authRedirect';
import type { AccountAdapter, NewProfile, PlayerProfile, SignUpResult, StarterCharacter } from './types';

interface ProfileRow {
  pseudonym: string;
  region_code: string;
  locale: string;
  avatar_key: string;
}

interface CharacterRow {
  key: string;
  name_fr: string | null;
  name_en: string | null;
  description_fr: string | null;
  description_en: string | null;
  presentation: StarterCharacter['presentation'];
  image_path: string | null;
}

const toProfile = (row: ProfileRow): PlayerProfile => ({
  pseudonym: row.pseudonym,
  regionCode: row.region_code as RegionCode,
  locale: row.locale as Locale,
  avatarKey: row.avatar_key,
});

/**
 * Compte joueur réel : Supabase Auth + fonctions SQL de la migration « profils ».
 * Aucune écriture directe dans `profiles` : la création passe par `create_my_profile`,
 * qui vérifie tout côté serveur et marque le pack de bienvenue une seule fois.
 * Les erreurs Supabase sont propagées telles quelles puis traduites par `errorMessageKey`.
 */
export class SupabaseAccountAdapter implements AccountAdapter {
  /** 'local' : backend local de cette machine (scripts/local-backend), mêmes règles serveur. */
  readonly mode: 'supabase' | 'local';
  /** Client partagé avec le moteur de quiz et la lecture du contenu (même session). */
  readonly client: SupabaseClient;
  private recovery: boolean;
  private redirectError: string | null;

  constructor(url: string, publishableKey: string) {
    this.mode = isLocalBackendUrl(url) ? 'local' : 'supabase';
    // L'adresse est lue AVANT que supabase-js ne consomme le fragment #… du lien reçu.
    const redirect = parseAuthRedirect(location.hash, location.search);
    this.recovery = redirect.recovery;
    this.redirectError = redirect.error;
    this.client = createClient(url, publishableKey);
    // Abonnement interne enregistré en premier : l'état est à jour avant les écouteurs de l'interface.
    this.client.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') this.recovery = true;
      if (event === 'SIGNED_OUT') this.recovery = false;
    });
  }

  async getSession() {
    const { data, error } = await this.client.auth.getUser();
    if (error || !data.user) return null;
    return { userId: data.user.id, email: data.user.email ?? '' };
  }

  async signInWithPassword(email: string, password: string) {
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }

  async signUpWithPassword(email: string, password: string): Promise<SignUpResult> {
    const { data, error } = await this.client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: location.origin },
    });
    if (error) throw error;
    // Sans session, Supabase attend la vérification de l'adresse e-mail (§19.3).
    return data.session ? 'signed_in' : 'confirmation_required';
  }

  async signInWithGoogle() {
    const { error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: location.origin },
    });
    if (error) throw error;
  }

  async signOut() {
    await this.client.auth.signOut();
  }

  async getMyProfile() {
    const { data: auth } = await this.client.auth.getUser();
    if (!auth.user) return null;
    // RLS : un joueur ne lit que son propre profil.
    const { data, error } = await this.client
      .from('profiles')
      .select('pseudonym, region_code, locale, avatar_key')
      .eq('id', auth.user.id)
      .maybeSingle<ProfileRow>();
    if (error) throw error;
    return data ? toProfile(data) : null;
  }

  async listStarterAvatars(): Promise<StarterCharacter[]> {
    // RLS : un joueur ne lit que les personnages actifs ; le filtre est répété pour un
    // compte du back-office qui jouerait aussi (il voit les brouillons).
    const { data, error } = await this.client
      .from('avatar_catalog')
      .select('key, name_fr, name_en, description_fr, description_en, presentation, image_path')
      .eq('is_starter', true)
      .eq('status', 'active')
      .order('sort_order')
      .order('key');
    if (error) throw error;
    return (data ?? []).map((r: CharacterRow) => ({
      key: r.key,
      name: { fr: r.name_fr, en: r.name_en },
      description: { fr: r.description_fr, en: r.description_en },
      presentation: r.presentation,
      imageUrl: r.image_path ? this.client.storage.from('avatars').getPublicUrl(r.image_path).data.publicUrl : null,
    }));
  }

  async changeMyAvatar(avatarKey: string) {
    const { data, error } = await this.client.rpc('change_my_avatar', { p_avatar_key: avatarKey });
    if (error) throw error;
    return toProfile((Array.isArray(data) ? data[0] : data) as ProfileRow);
  }

  async isPseudonymAvailable(pseudonym: string) {
    const { data, error } = await this.client.rpc('is_pseudonym_available', { p_pseudonym: pseudonym });
    if (error) throw error;
    return data === true;
  }

  async createMyProfile(input: NewProfile) {
    const { data, error } = await this.client.rpc('create_my_profile', {
      p_pseudonym: input.pseudonym,
      p_region_code: input.regionCode,
      p_locale: input.locale,
      p_avatar_key: input.avatarKey,
    });
    if (error) throw error;
    return toProfile((Array.isArray(data) ? data[0] : data) as ProfileRow);
  }

  async requestPasswordReset(email: string) {
    // Supabase répond de la même façon que le compte existe ou non ; il limite aussi le débit
    // d'envoi (erreur over_email_send_rate_limit, traduite en « trop de demandes »).
    const { error } = await this.client.auth.resetPasswordForEmail(email, { redirectTo: location.origin });
    if (error) throw error;
  }

  isPasswordRecovery() {
    return this.recovery;
  }

  async updatePassword(newPassword: string) {
    const { error } = await this.client.auth.updateUser({ password: newPassword });
    if (error) throw error;
    this.recovery = false;
    // Sécurité : si le compte avait été compromis, les autres appareils sont déconnectés.
    // Échec sans conséquence sur le changement lui-même (déjà enregistré) : on ne bloque pas le joueur.
    await this.client.auth.signOut({ scope: 'others' }).catch(() => undefined);
  }

  takeRedirectError() {
    const e = this.redirectError;
    this.redirectError = null;
    return e;
  }

  onChange(listener: () => void) {
    const { data } = this.client.auth.onAuthStateChange(() => listener());
    return () => data.subscription.unsubscribe();
  }
}
