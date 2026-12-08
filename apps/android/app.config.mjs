// Identité PROVISOIRE de l'application Android, lue par capacitor.config.ts et les scripts.
// Le nom définitif et l'identifiant de package ne sont pas choisis : valeurs remplaçables par
// les variables d'environnement JCC_ANDROID_APP_ID et JCC_ANDROID_APP_NAME (ou ce fichier).
// ATTENTION : une fois l'application publiée sur Google Play, l'identifiant de package
// (applicationId) ne peut plus jamais changer.
export const PROVISIONAL_APP_ID = 'cm.jeuculture.provisoire';
export const PROVISIONAL_APP_NAME = 'Jeu Cameroun (provisoire)';

export function appIdentity(env = process.env) {
  const appId = (env.JCC_ANDROID_APP_ID ?? PROVISIONAL_APP_ID).trim();
  const appName = (env.JCC_ANDROID_APP_NAME ?? PROVISIONAL_APP_NAME).trim();
  // Règles Android : segments séparés par des points, commençant par une lettre.
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(appId)) throw new Error(`JCC_ANDROID_APP_ID invalide : ${appId}`);
  if (!appName || appName.length > 50) throw new Error('JCC_ANDROID_APP_NAME vide ou trop long (50 caractères au plus)');
  return { appId, appName };
}
