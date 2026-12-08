// Contrôles de l'application Android, sans Java ni SDK (exécutables partout) :
// - configuration : jeu servi localement (aucun server.url), contenu mixte interdit, sauvegarde
//   désactivée, permissions limitées, lien profond d'authentification, aucune clé versionnée ;
// - publicité : aucune régie intégrée, aucun SDK ni identifiant publicitaire ;
// - contenu embarqué (www, assets, ressources) et, s'ils existent, APK / AAB produits par Gradle :
//   aucun secret, aucun backend local, aucun identifiant publicitaire.
// Usage : node apps/android/scripts/check-android.mjs   (code de sortie 1 en cas de problème)
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { findSecrets } from '../../../scripts/check-secrets.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, '..');
const android = join(app, 'android');

/** Identifiants publicitaires reconnaissables (AdMob et équivalents), et backend local. */
export const FORBIDDEN_IN_PACKAGE = [
  ['identifiant publicitaire AdMob', /ca-app-pub-\d{10,}/],
  ['backend local', /https?:\/\/(127\.0\.0\.1|localhost):54329/],
  ['clé du backend local', /sb_publishable_local_dev_only/],
  ['code du mode simulé ou données de démonstration', /mock-player|Exemple du mode simul|@local\.test|demo-locale-fictive/],
];

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const TEXT = /\.(js|mjs|css|html|json|xml|txt|properties|gradle|java|svg|webmanifest|map)$/i;

/** Problèmes trouvés dans un contenu texte (jamais la valeur, seulement le type). */
export function scanText(name, text) {
  const problems = findSecrets(text).map((f) => `${name}:${f.line} : ${f.kind}`);
  for (const [kind, re] of FORBIDDEN_IN_PACKAGE) if (re.test(text)) problems.push(`${name} : ${kind}`);
  return problems;
}

/** Lecture minimale d'une archive zip (APK / AAB) : entrées texte décompressées. */
export function zipTextEntries(buf) {
  const entries = [];
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('archive zip illisible');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('répertoire zip invalide');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (!TEXT.test(name) && !/\.dex$/.test(name)) continue;
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataStart, dataStart + size);
    const data = method === 8 ? inflateRawSync(raw) : method === 0 ? raw : null;
    if (data) entries.push({ name, text: data.toString('latin1') });
  }
  return entries;
}

export function checkAndroid() {
  const problems = [];
  const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

  // --- Configuration Capacitor ---
  const capConfig = read(join(app, 'capacitor.config.ts'));
  if (/\burl\s*:/.test(capConfig.replace(/\/\/.*$/gm, ''))) problems.push('capacitor.config.ts : server.url interdit (le jeu doit être embarqué)');
  if (!/allowMixedContent:\s*false/.test(capConfig)) problems.push('capacitor.config.ts : allowMixedContent doit valoir false');
  if (!/androidScheme:\s*'https'/.test(capConfig)) problems.push('capacitor.config.ts : androidScheme https attendu');

  // --- Manifeste ---
  const manifest = read(join(android, 'app/src/main/AndroidManifest.xml'));
  const perms = [...manifest.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)].map((m) => m[1]);
  const allowed = ['android.permission.INTERNET'];
  for (const perm of perms) if (!allowed.includes(perm)) problems.push(`AndroidManifest.xml : permission non justifiée ${perm}`);
  if (!/android:allowBackup="false"/.test(manifest)) problems.push('AndroidManifest.xml : allowBackup doit valoir false');
  if (!/android:usesCleartextTraffic="false"/.test(manifest)) problems.push('AndroidManifest.xml : trafic non chiffré interdit');
  if (!/android:scheme="\$\{applicationId\}"\s+android:host="auth"/.test(manifest)) problems.push('AndroidManifest.xml : lien profond <applicationId>://auth manquant');

  // --- Publicité : aucune régie intégrée ---
  const plugin = read(join(android, 'app/src/main/java/cm/jeuculture/provisoire/JccAdsPlugin.java'));
  if (!/private static final String PROVIDER = null;/.test(plugin)) problems.push('JccAdsPlugin : une régie est déclarée (aucune n\'est autorisée)');
  const gradle = read(join(android, 'app/build.gradle'));
  if (/play-services-ads|com\.google\.android\.gms:play-services-ads|applovin|unity3d\.ads|ironsource|facebook\.ads/i.test(gradle)) {
    problems.push('app/build.gradle : SDK publicitaire présent (aucune régie n\'est choisie)');
  }
  if (/APPLICATION_ID|com\.google\.android\.gms\.ads/.test(manifest)) problems.push('AndroidManifest.xml : identifiant publicitaire présent');

  // --- Aucune clé de signature dans le projet ---
  for (const f of walk(android)) {
    if (/\.(jks|keystore)$/i.test(f) || /keystore\.properties$/.test(f)) problems.push(`${relative(app, f)} : fichier de signature dans le projet (à garder hors du dépôt)`);
  }

  // --- Contenu embarqué : www, assets copiés, ressources ---
  const files = [...walk(join(app, 'www')), ...walk(join(android, 'app/src/main'))].filter((f) => TEXT.test(f));
  for (const f of files) problems.push(...scanText(relative(app, f), readFileSync(f, 'utf8')));

  // --- Paquets produits (si Gradle a été lancé) ---
  const outputs = walk(join(android, 'app/build/outputs')).filter((f) => /\.(apk|aab)$/i.test(f));
  for (const pkg of outputs) {
    try {
      for (const e of zipTextEntries(readFileSync(pkg))) problems.push(...scanText(`${relative(app, pkg)}!${e.name}`, e.text));
    } catch (err) {
      problems.push(`${relative(app, pkg)} : ${err.message}`);
    }
  }
  return { problems, scanned: files.length, packages: outputs.map((f) => relative(app, f)) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { problems, scanned, packages } = checkAndroid();
  if (problems.length) {
    console.error(problems.map((p) => `✗ ${p}`).join('\n'));
    process.exit(1);
  }
  console.log(`✓ Android : configuration conforme, aucune régie ni identifiant publicitaire, ${scanned} fichiers embarqués contrôlés`
    + (packages.length ? `, paquets contrôlés : ${packages.join(', ')}` : ' (aucun APK/AAB produit : Java et SDK Android absents)') + '.');
}
