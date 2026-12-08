// Garde de build partagée par le jeu, le back-office et la landing (`vite build`).
// Empêche un build de production d'embarquer par erreur le backend local, une clé secrète
// ou une configuration incomplète. Le contrôle d'exécution (resolveBackendMode) reste en place :
// ceci arrête le problème plus tôt, au moment du build.
import { loadEnv } from 'vite';

const LOCAL_URL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i;
const SECRET_VALUE = /(sb_secret_|service_role|-----BEGIN [A-Z ]*PRIVATE KEY|GOCSPX-)/i;
const SECRET_NAME = /(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD)/i;

/**
 * @param {{ mode: string; env: Record<string, string>; requireBackend: boolean; needsBackend: boolean }} input
 * @returns {string[]} problèmes trouvés (vide si le build peut continuer)
 */
export function buildProblems({ mode, env, requireBackend, needsBackend }) {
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
      const env = { ...loadEnv(config.mode, config.envDir || config.root, 'VITE_'), ...pick(process.env) };
      const problems = buildProblems({ mode: config.mode, env, requireBackend: process.env.JCC_DEPLOY_BUILD === '1', needsBackend });
      if (problems.length) throw new Error(`Build refusé :\n - ${problems.join('\n - ')}`);
    },
  };
}

function pick(source) {
  return Object.fromEntries(Object.entries(source).filter(([k, v]) => k.startsWith('VITE_') && typeof v === 'string'));
}
