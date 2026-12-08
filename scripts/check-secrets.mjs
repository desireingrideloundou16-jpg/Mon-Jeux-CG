// Contrôle des secrets : fichiers versionnés et builds de production.
// - aucun fichier .env versionné (seuls les .env.example le sont) ;
// - aucune clé secrète reconnaissable dans les fichiers versionnés ni dans les bundles ;
// - les fichiers .env.example ne contiennent que des valeurs d'exemple.
// Ne lit et n'affiche jamais une valeur trouvée : seulement le fichier, la ligne et le type.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Motifs de secrets (longueurs minimales : les exemples courts des tests ne sont pas des clés). */
export const SECRET_PATTERNS = [
  ['clé secrète Supabase', /sb_secret_[A-Za-z0-9_-]{20,}/],
  ['jeton JWT service_role', /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, (m) => /service_role/.test(decodeJwt(m))],
  ['secret client Google', /GOCSPX-[A-Za-z0-9_-]{20,}/],
  ['clé privée', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['clé AWS', /AKIA[0-9A-Z]{16}/],
  ['clé Stripe secrète', /sk_live_[A-Za-z0-9]{20,}/],
];

function decodeJwt(token) {
  try {
    return Buffer.from(token.split('.')[1], 'base64url').toString('utf8');
  } catch {
    return '';
  }
}

/** @returns {{ line: number; kind: string }[]} */
export function findSecrets(text) {
  const found = [];
  text.split(/\r?\n/).forEach((l, i) => {
    for (const [kind, re, confirm] of SECRET_PATTERNS) {
      const m = l.match(re);
      if (m && (!confirm || confirm(m[0]))) found.push({ line: i + 1, kind });
    }
  });
  return found;
}

/** Valeur d'exemple acceptable dans un .env.example (jamais une vraie clé). */
export function exampleValueProblems(text) {
  const problems = [];
  text.split(/\r?\n/).forEach((l, i) => {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) return;
    const value = m[2].trim();
    if (findSecrets(value).length || /^eyJ/.test(value) || /^sb_(publishable|secret)_[A-Za-z0-9_-]{20,}/.test(value)) {
      problems.push({ line: i + 1, name: m[1] });
    }
  });
  return problems;
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  const errors = [];
  for (const f of tracked) {
    const base = f.split('/').pop();
    if (/^\.env(\.|$)/.test(base) && base !== '.env.example') errors.push(`${f} : fichier d'environnement versionné`);
  }
  const textFiles = tracked.filter((f) => !/\.(png|jpe?g|webp|glb|gltf|ico|woff2?|mp3|ogg|wav|pdf|zip)$/i.test(f) && existsSync(join(root, f)));
  for (const f of textFiles) {
    const text = readFileSync(join(root, f), 'utf8');
    for (const s of findSecrets(text)) errors.push(`${f}:${s.line} : ${s.kind}`);
    if (f.endsWith('.env.example')) for (const p of exampleValueProblems(text)) errors.push(`${f}:${p.line} : ${p.name} ressemble à une vraie clé`);
  }
  for (const dist of ['apps/game/dist', 'apps/game/dist-jouable', 'apps/admin/dist', 'apps/landing/dist', 'apps/android/www']) {
    const dir = join(root, dist);
    if (!existsSync(dir)) continue;
    for (const f of walk(dir)) {
      if (!/\.(js|html|css|json|map)$/.test(f)) continue;
      for (const s of findSecrets(readFileSync(f, 'utf8'))) errors.push(`${f.slice(root.length)} : ${s.kind} dans un bundle`);
    }
  }
  if (errors.length) {
    console.error(`✗ Secrets : ${errors.length} problème(s)\n - ${errors.join('\n - ')}`);
    process.exit(1);
  }
  console.log(`✓ Secrets : ${textFiles.length} fichiers du dépôt (versionnés ou à versionner) et les builds présents contrôlés, aucun secret trouvé.`);
}

function* walk(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
