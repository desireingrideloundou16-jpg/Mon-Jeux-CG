import type { AdminRole } from '@jcc/shared';
import { MockQuestionBank } from '../questions/mockBank';
import { MockDestinationAdmin } from '../destinations/mockAdmin';
import { MockGeographyAdmin } from '../geography/mockAdmin';
import { MockMissionsAdmin } from '../missions/mockAdmin';
import { MockModesAdmin } from '../modes/mockAdmin';
import { MockContentAdmin } from '../content/mockAdmin';
import { MockExtrasAdmin } from '../extras/mockAdmin';
import { MockAnalyticsAdmin } from '../analytics/mockAdmin';
import { MockCompetitionAdmin } from '../competition/mockAdmin';
import { MockModerationAdmin } from '../moderation/mockAdmin';
import type { AdminSession, AuthAdapter, CreatedInvitation } from './types';

/**
 * ⚠️ MODE SIMULÉ — AUCUNE SÉCURITÉ RÉELLE.
 * Sert uniquement à naviguer dans l'interface en développement, sans projet Supabase.
 * N'est jamais utilisable dans un build de production (voir resolveAuthMode).
 */
export class MockAuthAdapter implements AuthAdapter {
  readonly mode = 'mock' as const;
  private session: AdminSession | null = null;
  private listeners = new Set<() => void>();
  readonly destinations = new MockDestinationAdmin(() => this.session?.role ?? null);
  readonly geography = new MockGeographyAdmin(() => this.session?.role ?? null, () => this.destinations.sources());
  readonly missions = new MockMissionsAdmin(() => this.session?.role ?? null);
  readonly modes = new MockModesAdmin(() => this.session?.role ?? null);
  readonly content = new MockContentAdmin(() => this.session?.role ?? null);
  readonly extras = new MockExtrasAdmin(() => this.session?.role ?? null);
  readonly analytics = new MockAnalyticsAdmin(() => this.session?.role ?? null);
  readonly competition = new MockCompetitionAdmin(() => this.session?.role ?? null);
  readonly moderation = new MockModerationAdmin(() => this.session?.role ?? null);
  readonly questions = new MockQuestionBank(
    () => this.session?.role ?? null,
    () => this.session?.email ?? null,
  );

  async getSession() {
    return this.session;
  }

  async signIn(email: string) {
    this.session = { userId: 'mock-user', email, role: 'super_admin' };
    this.emit();
  }

  async signOut() {
    this.session = null;
    this.emit();
  }

  /** Outil de développement : simuler un autre rôle pour vérifier l'affichage. */
  setRole(role: AdminRole | null) {
    if (!this.session) return;
    this.session = { ...this.session, role };
    this.emit();
  }

  async acceptInvitation(): Promise<void> {
    throw new Error('Mode simulé : l’acceptation d’invitation nécessite Supabase.');
  }

  async createInvitation(): Promise<CreatedInvitation> {
    throw new Error('Mode simulé : la création d’invitation nécessite Supabase.');
  }

  onChange(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }
}
