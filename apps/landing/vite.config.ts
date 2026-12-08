import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { buildGuard } from '../../scripts/vite-build-guard.mjs';
import { seoPlugin } from './seo';

// Site de présentation statique : aucune connexion à Supabase, aucune donnée de joueur.
// Plusieurs pages HTML (référencement naturel), chacune construite séparément.
const page = (p: string) => resolve(import.meta.dirname, p);

export default defineConfig({
  plugins: [buildGuard({ needsBackend: false }), seoPlugin()],
  server: { port: 5177, strictPort: true },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        index: page('index.html'),
        en: page('en/index.html'),
        confidentialite: page('confidentialite.html'),
        conditions: page('conditions.html'),
        mentions: page('mentions-legales.html'),
      },
    },
  },
});
