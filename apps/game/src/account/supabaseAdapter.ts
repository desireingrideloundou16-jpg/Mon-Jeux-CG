import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isLocalBackendUrl, type Locale, type RegionCode } from '@jcc/shared';
import { parseAuthRedirect } from './authRedirect';
import type { AccountAdapter, NewProfile, PlayerProfile, SignUpResult } from './types';

interface ProfileRow {
  pseudonym: string;
  region_code: string;
  locale: string;
}

const toProfile = (row: ProfileRow): PlayerProfile => ({
  pseudonym: row.pseudonym,
  regionCode: row.region_code as RegionCode,
  locale: row.locale as Locale,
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
    // Session locale (sans aller-retour réseau) : getSession() vient de valider le jeton auprès du
    // serveur, et la RLS garantit de toute façon qu'un joueur ne lit que son propre profil.
    const { data: auth } = await this.client.auth.getSession();
    const userId = auth.session?.user.id;
    if (!userId) return null;
    const { data, error } = await this.client
      .from('profiles')
      .select('pseudonym, region_code, locale')
      .eq('id', userId)
      .maybeSingle<ProfileRow>();
    if (error) throw error;
    return data ? toProfile(data) : null;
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

  /**
   * Changement de session. Supabase réémet « SIGNED_IN » à chaque retour sur l'onglet et
   * « TOKEN_REFRESHED » à chaque renouvellement de jeton : pour le MÊME utilisateur, rien ne
   * change côté jeu, l'événement est ignoré (sinon tout l'écran est rechargé et redessiné).
   */
  onChange(listener: () => void) {
    let lastUser: string | null | undefined;
    const { data } = this.client.auth.onAuthStateChange((event, session) => {
      const user = session?.user?.id ?? null;
      const same = user === lastUser;
      lastUser = user;
      // Session initiale (y compris retour OAuth) : déjà lue par le premier refreshAccount() du jeu,
      // qui attend l'initialisation via getSession(). La relayer doublait tout le chargement initial.
      if (event === 'INITIAL_SESSION') return;
      if (same && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')) return;
      listener();
    });
    return () => data.subscription.unsubscribe();
  }
}
