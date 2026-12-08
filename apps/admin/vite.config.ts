import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { buildGuard } from '../../scripts/vite-build-guard.mjs';

// `vite --mode localdb` : backend local partagé avec le jeu (scripts/local-backend, port 54329).
const LOCAL = { VITE_SUPABASE_URL: 'http://127.0.0.1:54329', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_dev_only' };

export default defineConfig(({ mode }) => ({
  plugins: [react(), buildGuard()],
  define:
    mode === 'localdb'
      ? Object.fromEntries(Object.entries(LOCAL).map(([k, v]) => [`import.meta.env.${k}`, JSON.stringify(v)]))
      : {},
  server: { port: 5174, strictPort: true },
  build: { target: 'es2022' },
}));
