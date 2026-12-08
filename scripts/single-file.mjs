// Variante « fichier HTML autonome » du jeu (publication sur Jouable.app).
// Fonctions pures, partagées par scripts/build-jouable.mjs et scripts/check-jouable.mjs :
// - inlineBuild : remplace les <script src> et <link rel="stylesheet"> locaux d'un build Vite
//   par leur contenu, pour obtenir un seul fichier ;
// - singleFileProblems : vérifie qu'un fichier ne dépend plus d'aucun fichier local.
import { findSecrets } from './check-secrets.mjs';
import { GAME_MARKERS } from './verify-prod-bundle.mjs';

/** Marqueur posé dans le <head> du fichier : variante et environnement Supabase utilisé. */
export const BUILD_META = 'jcc-build';

/** Codes de régies publicitaires : aucun ne doit être embarqué dans le fichier publié. */
export const AD_MARKERS = ['ca-app-pub-', 'pagead2.googlesyndication', 'adsbygoogle', 'adsterra', 'monetag', 'propellerads'];

const isRemote = (url) => /^(https?:)?\/\//i.test(url);

/** Évite qu'une chaîne du code ferme la balise qui l'entoure. */
function escapeClosing(code, tag) {
  return code.replace(new RegExp(`</(${tag})`, 'gi'), '<\\/$1');
}

/**
 * @param {string} html index.html produit par Vite
 * @param {(path: string) => string} read lit un fichier du build (chemin tel qu'écrit dans le HTML)
 * @param {{ meta?: string }} [options]
 * @returns {string} HTML autonome
 */
export function inlineBuild(html, read, options = {}) {
  let out = html.replace(/[ \t]*<link\b[^>]*\brel="modulepreload"[^>]*>\r?\n?/gi, '');
  out = out.replace(/<script\b([^>]*)\bsrc="([^"]+)"([^>]*)><\/script>/gi, (tag, before, src, after) => {
    if (isRemote(src)) throw new Error(`Script distant inattendu dans le build : ${src}`);
    const code = read(src);
    if (code.includes('<!--')) throw new Error(`« <!-- » présent dans ${src} : intégration en ligne non sûre`);
    const type = /\btype="module"/i.test(before + after) ? ' type="module"' : '';
    return `<script${type}>${escapeClosing(code, 'script')}</script>`;
  });
  out = out.replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/gi, (tag) => {
    const href = tag.match(/\bhref="([^"]+)"/i)?.[1];
    if (!href || isRemote(href)) throw new Error(`Feuille de style distante ou sans adresse : ${tag}`);
    return `<style>${escapeClosing(read(href), 'style')}</style>`;
  });
  if (options.meta) out = out.replace(/<head>/i, `<head>\n    <meta name="${BUILD_META}" content="${options.meta}" />`);
  return out;
}

/** Environnement indiqué dans le fichier (« jouable-production » → « production »). */
export function buildMode(html) {
  return html.match(new RegExp(`<meta name="${BUILD_META}" content="jouable-([a-z]+)"`))?.[1] ?? null;
}

/**
 * @param {string} html contenu du fichier autonome
 * @param {{ files?: string[]; supabaseUrl?: string }} [context] fichiers présents à côté ; adresse Supabase attendue
 * @returns {string[]} problèmes (vide si le fichier est publiable)
 */
export function singleFileProblems(html, context = {}) {
  const problems = [];
  const files = context.files ?? ['index.html'];
  if (files.length !== 1) problems.push(`un seul fichier attendu, ${files.length} trouvés : ${files.join(', ')}`);
  for (const m of html.matchAll(/<script\b[^>]*\bsrc="([^"]*)"/gi)) problems.push(`script externe : ${m[1]}`);
  for (const m of html.matchAll(/<link\b[^>]*\bhref="([^"]*)"[^>]*>/gi)) {
    if (/\brel="(stylesheet|modulepreload|preload|icon|manifest)"/i.test(m[0]) && !/^data:/i.test(m[1])) problems.push(`ressource liée : ${m[1]}`);
  }
  if (/\bimport\(\s*["'`]\.{0,2}\//.test(html)) problems.push('chargement à la demande d’un module local (import("./…"))');
  if (/["'`(]\/assets\//.test(html)) problems.push('référence à un fichier local /assets/');
  if (!/<script type="module">/.test(html)) problems.push('script principal intégré introuvable');
  if (!/<style>/.test(html)) problems.push('feuille de style intégrée introuvable');
  for (const marker of GAME_MARKERS) if (html.includes(marker)) problems.push(`code du mode simulé ou du backend local : « ${marker} »`);
  const lower = html.toLowerCase();
  for (const marker of AD_MARKERS) if (lower.includes(marker)) problems.push(`code publicitaire embarqué : « ${marker} »`);
  for (const s of findSecrets(html)) problems.push(`secret (${s.kind}) ligne ${s.line}`);
  if (context.supabaseUrl !== undefined && (!context.supabaseUrl || !html.includes(context.supabaseUrl))) {
    problems.push('adresse Supabase de l’environnement absente du fichier');
  }
  return problems;
}
