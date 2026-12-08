import { defineConfig } from 'vitest/config';

// Une seule configuration de tests pour tout le monorepo.
// Les tests SQL (supabase/tests) exécutent les vraies migrations dans PostgreSQL (PGlite).
export default defineConfig({
  test: {
    include: ['apps/*/src/**/*.test.{ts,tsx}', 'packages/*/src/**/*.test.ts', 'supabase/tests/**/*.test.ts', 'scripts/**/*.test.ts', 'apps/android/scripts/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    // Les bases PGlite sont créées dans des beforeAll : laisser le temps quand tous les
    // fichiers tournent en parallèle.
    hookTimeout: 60_000,
  },
});
