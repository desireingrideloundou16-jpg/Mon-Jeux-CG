import type { CapacitorConfig } from '@capacitor/cli';
import { appIdentity } from './app.config.mjs';

/**
 * Application Android : embarque le build du jeu (apps/game) copié dans `www/` par
 * `scripts/build-web.mjs`. Le jeu est servi localement par l'application (aucun site distant
 * chargé), en https://localhost, avec les plugins natifs listés dans package.json.
 */
const { appId, appName } = appIdentity();

const config: CapacitorConfig = {
  appId,
  appName,
  webDir: 'www',
  android: {
    // Contenu mixte interdit ; débogage de la vue : actif seulement dans le build de développement (défaut Capacitor).
    allowMixedContent: false,
    captureInput: true,
  },
  server: {
    androidScheme: 'https',
    // Aucun « server.url » : l'application ne charge jamais un site distant à la place du jeu.
  },
  plugins: {
    SplashScreen: {
      // Masqué par le jeu dès la première vue (hideSplash), avec un délai de sécurité.
      launchAutoHide: true,
      launchShowDuration: 4000,
      backgroundColor: '#123524',
      showSpinner: false,
    },
    StatusBar: { backgroundColor: '#123524', style: 'DARK', overlaysWebView: false },
  },
};

export default config;
