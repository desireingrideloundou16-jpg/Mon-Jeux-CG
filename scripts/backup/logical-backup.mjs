// Sauvegarde LOGIQUE des données (hors schéma) et restauration vérifiée.
//
// - Le schéma n'est jamais sauvegardé ici : il est reconstruit par les migrations du dépôt
//   (même version que celle notée dans le manifeste), puis les données sont rechargées.
// - Chaque table reçoit un nombre de lignes et une empreinte SHA-256 de son contenu trié :
//   une restauration n'est déclarée fiable que si toutes les empreintes concordent et si les
//   contrôles d'intégrité (références, grands livres) passent.
// - Fonctionne avec toute connexion exposant `query(sql, params)` et `exec(sql)` (PGlite pour
//   le backend local et les tests). En production, la sauvegarde de référence reste celle de
//   Supabase (voir docs/infrastructure/sauvegardes.md) ; ce module sert aux restaurations
//   d'essai et aux contrôles d'intégrité.
import { createHash } from 'node:crypto';

/** Schémas sauvegardés : données du jeu et comptes (sans mots de passe dans l'émulation locale). */
export const SCHEMAS = ['public', 'auth'];

/** Tables dans l'ordre des dépendances (parents d'abord). */
export async function tablesInOrder(db) {
  const tables = (await db.query(`
    select n.nspname || '.' || c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname = any($1) order by 1`, [SCHEMAS])).rows.map((r) => r.t);
  const deps = (await db.query(`
    select cn.nspname || '.' || c.relname as child, pn.nspname || '.' || p.relname as parent
    from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace cn on cn.oid = c.relnamespace
    join pg_class p on p.oid = k.confrelid join pg_namespace pn on pn.oid = p.relnamespace
    where k.contype = 'f' and cn.nspname = any($1) and pn.nspname = any($1)`, [SCHEMAS])).rows;
  const ordered = [];
  const seen = new Set();
  const visit = (t, path = new Set()) => {
    if (seen.has(t) || path.has(t)) return;
    path.add(t);
    for (const d of deps) if (d.child === t && d.parent !== t) visit(d.parent, path);
    seen.add(t);
    ordered.push(t);
  };
  tables.forEach((t) => visit(t));
  return ordered;
}

const quote = (t) => t.split('.').map((p) => `"${p}"`).join('.');

/** Contenu trié d'une table et son empreinte (indépendante de l'ordre physique). */
async function snapshot(db, table) {
  const rows = (await db.query(`select to_jsonb(x) as r from ${quote(table)} x`)).rows.map((r) => JSON.stringify(sortKeys(r.r)));
  rows.sort();
  return { rows: rows.map((r) => JSON.parse(r)), count: rows.length, sha256: createHash('sha256').update(rows.join('\n')).digest('hex') };
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}

/** Sauvegarde : manifeste (version, nombres, empreintes) et données. */
export async function exportData(db, { migrations }) {
  const tables = await tablesInOrder(db);
  const data = {};
  const manifest = { format: 'jcc-logical-backup/1', created_at: new Date().toISOString(), migrations, tables: {} };
  for (const t of tables) {
    const s = await snapshot(db, t);
    data[t] = s.rows;
    manifest.tables[t] = { rows: s.count, sha256: s.sha256 };
  }
  return { manifest, data };
}

/** Restauration dans une base NEUVE construite par les mêmes migrations. */
export async function importData(db, backup) {
  if (backup.manifest?.format !== 'jcc-logical-backup/1') throw new Error('Format de sauvegarde inconnu');
  const tables = await tablesInOrder(db);
  const missing = Object.keys(backup.manifest.tables).filter((t) => !tables.includes(t));
  if (missing.length) throw new Error(`Tables absentes du schéma cible : ${missing.join(', ')}`);
  // Déclencheurs et contrôles de clés étrangères suspendus pendant le chargement uniquement.
  await db.exec('set session_replication_role = replica');
  try {
    // Les données de référence posées par les migrations (régions, réglages…) sont remplacées
    // par celles de la sauvegarde : la base cible doit être neuve.
    for (const t of [...tables].reverse()) await db.exec(`delete from ${quote(t)}`);
    for (const t of tables) {
      const rows = backup.data[t] ?? [];
      for (let i = 0; i < rows.length; i += 500) {
        await db.query(
          `insert into ${quote(t)} overriding system value select * from jsonb_populate_recordset(null::${quote(t)}, $1::jsonb)`,
          [JSON.stringify(rows.slice(i, i + 500))],
        );
      }
    }
  } finally {
    await db.exec('set session_replication_role = origin');
  }
  // Compteurs d'identité recalés après le chargement.
  const ids = (await db.query(`
    select n.nspname || '.' || c.relname as t, a.attname as col from pg_attribute a
    join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    where a.attidentity <> '' and n.nspname = any($1)`, [SCHEMAS])).rows;
  for (const { t, col } of ids) {
    await db.query(`select setval(pg_get_serial_sequence($1, $2), coalesce((select max("${col}") from ${quote(t)}), 0) + 1, false)`, [quote(t), col]);
  }
}

/** Contrôles : empreintes identiques, références valides, soldes recalculables. */
export async function verifyRestore(db, manifest) {
  const problems = [];
  for (const [t, expected] of Object.entries(manifest.tables)) {
    const s = await snapshot(db, t);
    if (s.count !== expected.rows) problems.push(`${t} : ${s.count} lignes au lieu de ${expected.rows}`);
    else if (s.sha256 !== expected.sha256) problems.push(`${t} : contenu différent (empreinte)`);
  }
  problems.push(...(await integrityProblems(db)));
  return problems;
}

/** Références orphelines (les clés étrangères ont été suspendues pendant le chargement). */
export async function integrityProblems(db) {
  const problems = [];
  const fks = (await db.query(`
    select k.conname, cn.nspname || '.' || c.relname as child, pn.nspname || '.' || p.relname as parent,
           array(select attname from unnest(k.conkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.n order by o) as cols,
           array(select attname from unnest(k.confkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = k.confrelid and a.attnum = u.n order by o) as pcols
    from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace cn on cn.oid = c.relnamespace
    join pg_class p on p.oid = k.confrelid join pg_namespace pn on pn.oid = p.relnamespace
    where k.contype = 'f' and cn.nspname = any($1)`, [SCHEMAS])).rows;
  for (const fk of fks) {
    const notNull = fk.cols.map((c) => `x."${c}" is not null`).join(' and ');
    const match = fk.cols.map((c, i) => `p."${fk.pcols[i]}" = x."${c}"`).join(' and ');
    const [{ n }] = (await db.query(
      `select count(*)::int as n from ${quote(fk.child)} x where ${notNull} and not exists (select 1 from ${quote(fk.parent)} p where ${match})`,
    )).rows;
    if (n) problems.push(`${fk.conname} : ${n} référence(s) orpheline(s)`);
  }
  // Grand livre : aucun solde de Quiz Coins négatif.
  const [{ n: negative }] = (await db.query(`
    select count(*)::int as n from (select player_id, sum(amount) s from public.reward_ledger where kind = 'coins' group by 1) x where s < 0`)).rows;
  if (negative) problems.push(`${negative} solde(s) de Quiz Coins négatif(s)`);
  return problems;
}
