import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const here = fileURLToPath(new URL('.', import.meta.url));
const supabaseDir = join(here, '..', '..');

/**
 * Crée une base PostgreSQL éphémère (en mémoire), y applique l'émulation Supabase,
 * TOUTES les migrations dans l'ordre, puis les données de développement.
 */
export async function createTestDb(options: { storage?: boolean } = {}) {
  const db = await PGlite.create();
  await db.exec(readFileSync(join(here, 'supabase-stub.sql'), 'utf8'));
  // Schéma Storage émulé (facultatif) : les migrations créent alors compartiments et politiques.
  if (options.storage) await db.exec(readFileSync(join(here, 'storage-stub.sql'), 'utf8'));
  const migrationsDir = join(supabaseDir, 'migrations');
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
  }
  await db.exec(readFileSync(join(supabaseDir, 'seed', 'dev_seed.sql'), 'utf8'));

  /** Crée un utilisateur Supabase Auth (opération d'administration, hors RLS). */
  async function createUser(email: string, confirmed = true): Promise<string> {
    const res = await db.query<{ id: string }>(
      'insert into auth.users (email, email_confirmed_at) values ($1, $2) returning id',
      [email, confirmed ? new Date() : null],
    );
    return res.rows[0]!.id;
  }

  /**
   * Exécute `fn` avec les droits d'un client : `anon` si userId est null,
   * sinon `authenticated` avec auth.uid() = userId. Les droits sont toujours rétablis.
   */
  async function as<T>(userId: string | null, fn: () => Promise<T>): Promise<T> {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId ?? '']);
    await db.exec(`set role ${userId ? 'authenticated' : 'anon'}`);
    try {
      return await fn();
    } finally {
      await db.exec('reset role');
      await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    }
  }

  return { db, createUser, as };
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;
