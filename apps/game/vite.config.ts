import { defineConfig } from 'vite';
import { buildGuard } from '../../scripts/vite-build-guard.mjs';

const LOCAL = { VITE_SUPABASE_URL: 'http://127.0.0.1:54329', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_dev_only' };

export default defineConfig(({ mode }) => ({
  plugins: [buildGuard()],
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022' },
  // Mode « localdb » (npm run dev:game:local) : backend local partagé avec le back-office
  // (scripts/local-backend, port 54329). Développement uniquement : resolveBackendMode le
  // refuse hors de la machine locale et dans un build de production.
  define:
    mode === 'localdb'
      ? Object.fromEntries(Object.entries(LOCAL).map(([k, v]) => [`import.meta.env.${k}`, JSON.stringify(v)]))
      : {},
}));
