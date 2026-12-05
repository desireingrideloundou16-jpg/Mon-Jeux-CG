import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isAdminRole, isLocalBackendUrl, type AdminRole } from '@jcc/shared';
import { SupabaseCharacterCatalog } from '../characters/supabaseCatalog';
import { SupabaseQuestionBank } from '../questions/supabaseBank';
import { SupabaseDestinationAdmin } from '../destinations/supabaseAdmin';
import type { AdminSession, AuthAdapter, CreatedInvitation } from './types';

/** Authentification réelle : Supabase Auth + table `admin_members` protégée par RLS. */
export class SupabaseAuthAdapter implements AuthAdapter {
  /** 'local' : serveur de développement de cette machine (scripts/local-backend), mêmes règles. */
  readonly mode: 'supabase' | 'local';
  private readonly client: SupabaseClient;
  readonly characters: SupabaseCharacterCatalog;
  readonly questions: SupabaseQuestionBank;
  readonly destinations: SupabaseDestinationAdmin;

  constructor(url: string, publishableKey: string) {
    this.mode = isLocalBackendUrl(url) ? 'local' : 'supabase';
    this.client = createClient(url, publishableKey);
    this.characters = new SupabaseCharacterCatalog(this.client);
    this.questions = new SupabaseQuestionBank(this.client);
    this.destinations = new SupabaseDestinationAdmin(this.client);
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
