// Garde de build partagée par le jeu, le back-office et la landing (`vite build`).
// Empêche un build de production d'embarquer par erreur le backend local, une clé secrète
// ou une configuration incomplète. Le contrôle d'exécution (resolveBackendMode) reste en place :
// ceci arrête le problème plus tôt, au moment du build.
import { loadEnv } from 'vite';

const LOCAL_URL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i;
const SECRET_VALUE = /(sb_secret_|service_role|-----BEGIN [A-Z ]*PRIVATE KEY|GOCSPX-)/i;
const SECRET_NAME = /(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD)/i;

/**
 * Pour un build de déploiement, `sharedEnv` (fichiers .env et .env.local, communs à tous les modes) et
 * `otherEnv` (l'autre environnement : préproduction pour la production, et inversement) servent à
 * garantir des configurations indépendantes.
 * @param {{ mode: string; env: Record<string, string>; requireBackend: boolean; needsBackend: boolean;
 *           sharedEnv?: Record<string, string>; otherEnv?: Record<string, string> }} input
 * @returns {string[]} problèmes trouvés (vide si le build peut continuer)
 */
export function buildProblems({ mode, env, requireBackend, needsBackend, sharedEnv = {}, otherEnv = {} }) {
  const problems = [];
  if (mode === 'localdb') problems.push('le mode « localdb » (backend local) est réservé au serveur de développement');
  for (const [name, value] of Object.entries(env)) {
    if (!name.startsWith('VITE_')) continue;
    if (SECRET_NAME.test(name)) problems.push(`${name} : une variable VITE_* est publique, aucun secret ne doit y figurer`);
    if (SECRET_VALUE.test(value ?? '')) problems.push(`${name} : valeur secrète détectée (seule la clé publique est autorisée)`);
  }
  const url = env.VITE_SUPABASE_URL?.trim() ?? '';
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  if (url && LOCAL_URL.test(url)) problems.push('VITE_SUPABASE_URL pointe vers le backend local');
  if (url && !/^https:\/\/[^/]+$/.test(url) && !LOCAL_URL.test(url)) problems.push('VITE_SUPABASE_URL doit être une adresse https sans chemin');
  if (needsBackend && requireBackend && (!url || !key)) {
    problems.push('VITE_SUPABASE_URL et VITE_SUPABASE_PUBLISHABLE_KEY sont obligatoires pour un build de déploiement');
  }
  if (requireBackend) {
    // Environnements indépendants : rien de commun aux modes, aucune clé partagée avec l'autre environnement.
    for (const name of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY']) {
      if (sharedEnv[name]?.trim()) problems.push(`${name} ne doit pas venir de .env ou .env.local (communs à tous les modes) : utiliser .env.${mode}`);
      const v = env[name]?.trim();
      if (v && otherEnv[name]?.trim() === v) problems.push(`${name} est identique en préproduction et en production : deux projets Supabase distincts sont requis`);
    }
  }
  return problems;
}

/**
 * Greffon Vite. `JCC_DEPLOY_BUILD=1` (scripts build:deploy) exige en plus une configuration
 * Supabase complète ; sans lui, un build sans configuration reste possible (vérification locale),
 * l'application refusant alors de démarrer.
 * @param {{ needsBackend?: boolean }} [options]
 */
export function buildGuard(options = {}) {
  const needsBackend = options.needsBackend ?? true;
  return {
    name: 'jcc-build-guard',
    apply: 'build',
    configResolved(config) {
      const dir = config.envDir || config.root;
      const env = { ...loadEnv(config.mode, dir, 'VITE_'), ...pick(process.env) };
      const other = { production: 'staging', staging: 'production' }[config.mode];
      const problems = buildProblems({
        mode: config.mode,
        env,
        requireBackend: process.env.JCC_DEPLOY_BUILD === '1',
        needsBackend,
        sharedEnv: loadEnv('', dir, 'VITE_'),
        otherEnv: other ? loadEnv(other, dir, 'VITE_') : {},
      });
      if (problems.length) throw new Error(`Build refusé :\n - ${problems.join('\n - ')}`);
    },
  };
}

function pick(source) {
  return Object.fromEntries(Object.entries(source).filter(([k, v]) => k.startsWith('VITE_') && typeof v === 'string'));
}
