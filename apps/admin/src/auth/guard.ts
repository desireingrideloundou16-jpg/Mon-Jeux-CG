import { roleAtLeast, type AdminRole } from '@jcc/shared';
import type { AdminSession } from './types';

export type Access = 'login' | 'forbidden' | 'allowed';

/**
 * Décision d'affichage d'une route. Purement ergonomique : chaque donnée et chaque action
 * restent protégées côté serveur (RLS + fonctions SQL), même si cette garde était contournée.
 */
export function routeAccess(session: AdminSession | null, required: AdminRole): Access {
  if (!session) return 'login';
  return roleAtLeast(session.role, required) ? 'allowed' : 'forbidden';
}
