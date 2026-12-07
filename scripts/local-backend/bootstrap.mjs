/**
 * Amorçage de la base du BACKEND LOCAL (développement uniquement) : vraies migrations du dépôt,
 * données de développement, fiche Yaoundé (brouillon, même SQL que scripts/content-sql.mjs),
 * comptes de test, valeurs PROPOSÉES des barèmes et destination de démonstration fictive.
 *
 * Comme `supabase migration up` : les migrations déjà appliquées sont mémorisées
 * (devlocal.migrations) ; seules les nouvelles sont appliquées. Une migration déjà appliquée
 * puis modifiée bloque le démarrage (base à réinitialiser : npm run local:reset).
 */
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildContentSql, buildQuestionsSql, validateContent, validateQuestions } from '../content-sql-core.mjs';
import { batchPayload, catalogSql, loadLibrary } from '../content/library.mjs';
import { applyDemoExtras, applyDemoMissions, applyDemoSeed, applyDemoTournament } from './demo-seed.mjs';

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => readFileSync(join(repoRoot, ...p), 'utf8');
const sha = (s) => createHash('sha256').update(s).digest('hex');

/** Comptes de TEST du backend local (valeurs de test, aucun secret réel). */
export const devAccounts = () => JSON.parse(read('scripts', 'local-backend', 'dev-accounts.json')).accounts;
/** Valeurs PROPOSÉES (non validées) des barèmes, appliquées uniquement en local. */
const localSettings = () => JSON.parse(read('scripts', 'local-backend', 'local-settings.json'));

export function loadSources() {
  const fiche = JSON.parse(read('content', 'destinations', 'yaounde.json'));
  const boundary = JSON.parse(read(fiche.region.boundary));
  const questions = JSON.parse(read('content', 'questions', 'yaounde.json'));
  const problems = [...validateContent(fiche, boundary), ...validateQuestions(questions, fiche)];
  if (problems.length) throw new Error(`Contenu invalide : ${problems.join(' ; ')}`);
  const library = loadLibrary(repoRoot);
  if (library.problems.length) throw new Error(`Bibliothèque de contenu invalide : ${library.problems.join(' ; ')}`);
  const dir = join(repoRoot, 'supabase', 'migrations');
  return {
    library,
    stub: read('supabase', 'tests', 'support', 'supabase-stub.sql'),
    migrations: readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => [f, readFileSync(join(dir, f), 'utf8')]),
    devSeed: read('supabase', 'seed', 'dev_seed.sql'),
    contentSql: buildContentSql({ fiche, boundary }) + buildQuestionsSql(questions, fiche),
  };
}

const LOCAL_SCHEMA = `
create schema devlocal;
-- Comptes : empreinte scrypt salée. Le backend local n'est PAS un service d'authentification sûr.
create table devlocal.credentials (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  email         text not null unique,
  password_hash text not null
);
create table devlocal.sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  refresh    text not null unique,
  created_at timestamptz not null default now()
);
create table devlocal.migrations (name text primary key, sha256 text not null, applied_at timestamptz not null default now());
create table devlocal.storage (bucket text not null, path text not null, content_type text not null, owner uuid, data bytea not null,
  created_at timestamptz not null default now(), primary key (bucket, path));
revoke all on schema devlocal from public;
`;

/** Exécute `fn` dans une transaction, sous le rôle `authenticated` de `uid` (null = administration de la base). */
async function asUser(tx, uid, fn) {
  if (!uid) return fn();
  await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]);
  await tx.exec('set local role authenticated');
  try {
    return await fn();
  } finally {
    await tx.exec('reset role');
  }
}

export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
}
export async function checkPassword(password, stored) {
  const [salt] = String(stored).split(':');
  return (await hashPassword(password, salt)) === stored;
}

export async function createAccount(tx, email, password) {
  const [{ id }] = (await tx.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [email])).rows;
  await tx.query('insert into devlocal.credentials (user_id, email, password_hash) values ($1, $2, $3)', [id, email, await hashPassword(password)]);
  return id;
}

/**
 * Crée ou met à jour le schéma. Renvoie { created, applied } (noms des migrations appliquées).
 * @param {import('@electric-sql/pglite').PGlite} db
 */
export async function bootstrap(db, src = loadSources()) {
  const ready = (await db.query(`select to_regclass('devlocal.migrations')::text as t`)).rows[0]?.t;
  const applied = [];
  let created = false;
  await db.transaction(async (tx) => {
    if (!ready) {
      created = true;
      await tx.exec(src.stub);
      await tx.exec(LOCAL_SCHEMA);
    }
    const done = new Map((await tx.query('select name, sha256 from devlocal.migrations')).rows.map((r) => [r.name, r.sha256]));
    for (const [name, sql] of src.migrations) {
      if (done.has(name)) {
        if (done.get(name) !== sha(sql)) {
          throw new Error(`Migration déjà appliquée puis modifiée : ${name}. Réinitialiser la base locale (npm run local:reset).`);
        }
        continue;
      }
      await tx.exec(sql);
      await tx.query('insert into devlocal.migrations (name, sha256) values ($1, $2)', [name, sha(sql)]);
      applied.push(name);
    }
    if (created) await tx.exec(src.devSeed);
    // Contenu réel en BROUILLON : idempotent, ne remplace rien.
    await tx.exec(src.contentSql);
    // Catalogue de planification (candidates) : idempotent, ne remplace aucune ligne existante.
    if (src.library) await tx.exec(catalogSql(src.library));

    // Barèmes : la valeur PROPOSÉE ne remplace que la valeur « en attente » posée par la migration,
    // ou une proposition locale PRÉCÉDENTE (« supersedes ») : jamais une valeur décidée.
    for (const s of localSettings().settings) {
      for (const from of [s.pending, ...(s.supersedes ?? [])]) {
        await tx.query('update public.app_settings set value = $2::jsonb where key = $1 and value = $3::jsonb', [
          s.key,
          JSON.stringify(s.proposed),
          JSON.stringify(from),
        ]);
      }
    }

    // Comptes de test (back-office) : créés une seule fois.
    for (const a of devAccounts()) {
      const exists = (await tx.query('select 1 from devlocal.credentials where email = $1', [a.email])).rows.length;
      if (exists) continue;
      const id = await createAccount(tx, a.email, a.password);
      if (a.role) await tx.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, a.role]);
    }

    // Lots de questions : importés par la même fonction contrôlée que le back-office, sous un compte admin
    // local ; un lot déjà importé est ignoré, un lot avec une erreur bloquante n'écrit rien.
    const [importer] = (await tx.query(`select m.user_id from public.admin_members m where m.status = 'active' and m.role in ('admin', 'super_admin') order by m.role desc, m.created_at limit 1`)).rows;
    for (const b of src.library?.batches ?? []) {
      if (!importer) break;
      const { batch, items } = batchPayload(src.library.registry, b);
      const report = await asUser(tx, importer.user_id, async () =>
        (await tx.query('select public.admin_import_questions($1, $2, false) as r', [batch, JSON.stringify(items)])).rows[0].r);
      if (!report.ok && !report.batch_exists) console.warn(`[contenu] lot ${batch.key} non importé : ${report.blocking} erreur(s) bloquante(s)`);
    }

    const demoRun = async (uid, sql, params = []) => asUser(tx, uid, async () => (await tx.query(sql, params)).rows);
    await applyDemoSeed(demoRun);
    await applyDemoMissions(demoRun);
    await applyDemoTournament(demoRun);
    await applyDemoExtras(demoRun);
  });
  await db.syncToFs();
  return { created, applied };
}

/** Exécution sous le rôle du client (anon / authenticated), comme PostgREST. */
export function runner(db) {
  return async function run(uid, sql, params = []) {
    const rows = await db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
      await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`);
      return (await tx.query(sql, params)).rows;
    });
    await db.syncToFs();
    return rows;
  };
}
