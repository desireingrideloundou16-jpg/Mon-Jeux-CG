/**
 * Choix du backend d'une application cliente (jeu ou back-office).
 *
 * Le mode simulé exige TROIS conditions à la fois :
 * 1. Supabase n'est pas configuré du tout ;
 * 2. le code tourne en développement (`import.meta.env.DEV`) ;
 * 3. la page est servie depuis la machine locale (localhost, 127.0.0.1, ::1, *.localhost).
 *
 * La condition 3 existe parce que `DEV` vaut aussi `true` dans un build lancé avec
 * NODE_ENV=development (vérifié avec Vite 8) : un tel build, déployé par erreur, ne doit
 * jamais basculer en mode simulé. Dans tous les autres cas, l'application refuse de démarrer
 * (jamais de repli silencieux sur le mock). Le script `scripts/verify-prod-bundle.mjs`
 * vérifie en plus que le code simulé est absent des builds de production.
 */
export type BackendMode = 'supabase' | 'mock';

export interface EnvLike {
  DEV: boolean;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

export type BackendModeResolution = { mode: BackendMode } | { mode: 'misconfigured'; reason: string };

/** Vrai pour une page servie depuis la machine du développeur. */
export function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1' || h.endsWith('.localhost');
}

export function resolveBackendMode(env: EnvLike, hostname: string): BackendModeResolution {
  const url = env.VITE_SUPABASE_URL?.trim();
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (url && key) {
    if (!/^https:\/\/[^/]+$/.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) {
      return { mode: 'misconfigured', reason: 'VITE_SUPABASE_URL invalide' };
    }
    if (/service_role/i.test(key) || key.startsWith('sb_secret_')) {
      return { mode: 'misconfigured', reason: 'Clé secrète détectée : seule la clé publique est autorisée' };
    }
    return { mode: 'supabase' };
  }
  if (url || key) return { mode: 'misconfigured', reason: 'Configuration Supabase incomplète' };
  if (!env.DEV) return { mode: 'misconfigured', reason: 'Supabase non configuré' };
  if (!isLocalHostname(hostname)) {
    return { mode: 'misconfigured', reason: 'Mode simulé refusé hors de la machine locale' };
  }
  return { mode: 'mock' };
}
