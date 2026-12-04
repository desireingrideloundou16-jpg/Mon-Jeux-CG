/**
 * Rôles du back-office (cahier des charges §19.5).
 * Doit rester aligné avec le type SQL `public.admin_role`.
 * ATTENTION : ces fonctions servent uniquement à l'affichage. Les autorisations
 * réelles sont contrôlées côté serveur (RLS + fonctions SQL).
 */
export const ADMIN_ROLES = ['moderator', 'admin', 'super_admin'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

const RANK: Record<AdminRole, number> = { moderator: 1, admin: 2, super_admin: 3 };

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && (ADMIN_ROLES as readonly string[]).includes(value);
}

/** Vrai si `role` donne au moins les droits de `required`. */
export function roleAtLeast(role: AdminRole | null | undefined, required: AdminRole): boolean {
  if (!role) return false;
  return RANK[role] >= RANK[required];
}
