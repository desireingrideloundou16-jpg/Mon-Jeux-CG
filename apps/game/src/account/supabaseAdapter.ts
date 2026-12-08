import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isLocalBackendUrl, type Locale, type RegionCode } from '@jcc/shared';
import { parseAuthRedirect } from './authRedirect';

/** Différences de plateforme (application Android) ; navigateur par défaut. */
export interface AuthPlatform {
  /** Adresse de retour des liens d'e-mail et de la connexion Google. */
  redirectUrl(): Promise<string>;
  /** Ouvre la page de connexion Google hors de la vue du jeu (Google refuse les vues intégrées). */
  openExternal?: (url: string) => Promise<void>;
  /** Referme cette page au retour dans l'application. */
  closeExternal?: () => Promise<void>;
}
const WEB_PLATFORM: AuthPlatform = { redirectUrl: async () => location.origin };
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

  constructor(url: string, publishableKey: string, private readonly platform: AuthPlatform = WEB_PLATFORM) {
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
      options: { emailRedirectTo: await this.platform.redirectUrl() },
    });
    if (error) throw error;
    // Sans session, Supabase attend la vérification de l'adresse e-mail (§19.3).
    return data.session ? 'signed_in' : 'confirmation_required';
  }

  async signInWithGoogle() {
    const external = this.platform.openExternal;
    const { data, error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: await this.platform.redirectUrl(), skipBrowserRedirect: !!external },
    });
    if (error) throw error;
    if (external && data.url) await external(data.url);
  }

  /**
   * Application : lien profond reçu après un lien d'e-mail ou la connexion Google
   * (`<id>://auth#access_token=…` ou `?code=…`). Même lecture que l'adresse du navigateur ;
   * la session est ensuite ouverte par supabase-js, qui notifie le jeu (onChange).
   */
  async handleAuthRedirect(url: string): Promise<boolean> {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return false;
    }
    // Uniquement le lien profond de l'application (<id>://auth), jamais une page web.
    if (/^https?:$/.test(u.protocol) || u.host !== 'auth') return false;
    await this.platform.closeExternal?.();
    const redirect = parseAuthRedirect(u.hash, u.search);
    if (redirect.error) {
      this.redirectError = redirect.error;
      return true;
    }
    const hash = new URLSearchParams(u.hash.replace(/^#/, ''));
    const access = hash.get('access_token');
    const refresh = hash.get('refresh_token');
    const code = u.searchParams.get('code');
    if (redirect.recovery) this.recovery = true;
    const { error } = access && refresh
      ? await this.client.auth.setSession({ access_token: access, refresh_token: refresh })
      : code
        ? await this.client.auth.exchangeCodeForSession(code)
        : { error: null };
    if (error) {
      this.recovery = false;
      this.redirectError = redirect.recovery ? 'reset_link_invalid' : 'oauth_failed';
    }
    return true;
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
    const { error } = await this.client.auth.resetPasswordForEmail(email, { redirectTo: await this.platform.redirectUrl() });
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
