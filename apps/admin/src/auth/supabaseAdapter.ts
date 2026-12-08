import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isAdminRole, isLocalBackendUrl, type AdminRole } from '@jcc/shared';
import { SupabaseQuestionBank } from '../questions/supabaseBank';
import { SupabaseDestinationAdmin } from '../destinations/supabaseAdmin';
import { SupabaseGeographyAdmin } from '../geography/admin';
import { SupabaseMissionsAdmin } from '../missions/admin';
import { SupabaseModesAdmin } from '../modes/admin';
import { SupabaseContentAdmin } from '../content/admin';
import { SupabaseExtrasAdmin } from '../extras/admin';
import { SupabaseAnalyticsAdmin } from '../analytics/admin';
import { SupabaseCompetitionAdmin } from '../competition/admin';
import { SupabaseModerationAdmin } from '../moderation/admin';
import type { AdminSession, AuthAdapter, CreatedInvitation } from './types';

/** Authentification réelle : Supabase Auth + table `admin_members` protégée par RLS. */
export class SupabaseAuthAdapter implements AuthAdapter {
  /** 'local' : serveur de développement de cette machine (scripts/local-backend), mêmes règles. */
  readonly mode: 'supabase' | 'local';
  private readonly client: SupabaseClient;
  readonly questions: SupabaseQuestionBank;
  readonly destinations: SupabaseDestinationAdmin;
  readonly geography: SupabaseGeographyAdmin;
  readonly missions: SupabaseMissionsAdmin;
  readonly modes: SupabaseModesAdmin;
  readonly content: SupabaseContentAdmin;
  readonly extras: SupabaseExtrasAdmin;
  readonly analytics: SupabaseAnalyticsAdmin;
  readonly competition: SupabaseCompetitionAdmin;
  readonly moderation: SupabaseModerationAdmin;

  constructor(url: string, publishableKey: string) {
    this.mode = isLocalBackendUrl(url) ? 'local' : 'supabase';
    this.client = createClient(url, publishableKey);
    this.questions = new SupabaseQuestionBank(this.client);
    this.destinations = new SupabaseDestinationAdmin(this.client);
    this.geography = new SupabaseGeographyAdmin(this.client);
    this.missions = new SupabaseMissionsAdmin(this.client);
    this.modes = new SupabaseModesAdmin(this.client);
    this.content = new SupabaseContentAdmin(this.client);
    this.extras = new SupabaseExtrasAdmin(this.client);
    this.analytics = new SupabaseAnalyticsAdmin(this.client);
    this.competition = new SupabaseCompetitionAdmin(this.client);
    this.moderation = new SupabaseModerationAdmin(this.client);
  }

  async getSession(): Promise<AdminSession | null> {
    const { data, error } = await this.client.auth.getUser();
    if (error || !data.user) return null;
    // RLS : un utilisateur ne peut lire que sa propre ligne de membre.
    const { data: member } = await this.client
      .from('admin_members')
      .select('role, status')
      .eq('user_id', data.user.id)
      .maybeSingle();
    const role: AdminRole | null = member?.status === 'active' && isAdminRole(member.role) ? member.role : null;
    return { userId: data.user.id, email: data.user.email ?? '', role };
  }

  async signIn(email: string, password: string) {
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
  }

  async signOut() {
    await this.client.auth.signOut();
  }

  async acceptInvitation(token: string) {
    const { error } = await this.client.rpc('accept_admin_invitation', { p_token: token });
    if (error) throw new Error(error.message);
  }

  async createInvitation(email: string, role: AdminRole): Promise<CreatedInvitation> {
    const { data, error } = await this.client.rpc('admin_create_invitation', { p_email: email, p_role: role });
    if (error) throw new Error(error.message);
    const row = (Array.isArray(data) ? data[0] : data) as { id: string; token: string; expires_at: string };
    return { id: row.id, token: row.token, expiresAt: row.expires_at };
  }

  onChange(listener: () => void) {
    const { data } = this.client.auth.onAuthStateChange(() => listener());
    return () => data.subscription.unsubscribe();
  }
}
