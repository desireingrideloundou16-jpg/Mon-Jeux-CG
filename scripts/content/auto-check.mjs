#!/usr/bin/env node
/**
 * Contrôle automatique des questions d'un lot, préalable à la mise en bêta « non relue »
 * (migration 0033, docs/decisions/2026-12-10-proposition-ia-non-relue.md).
 *
 * Pour chaque question : chaque source citée doit répondre (HTTP 2xx), et chaque fragment de la
 * citation enregistrée (« evidence ») doit se retrouver dans le texte d'au moins une de ces sources.
 * Ce contrôle confirme que la citation EXISTE ; il ne dit pas que la question l'interprète bien ni que
 * la traduction est fidèle. Il n'est jamais enregistré comme un avis humain.
 *
 * Limites assumées (la question échoue alors, et reste en brouillon) :
 *   * un site qui refuse les accès automatisés (ex. 403, 418) n'est PAS contourné ;
 *   * le texte d'un PDF n'est pas lu.
 *
 * Écrit exports/controles-auto/<clé du lot>.json, à charger dans le back-office
 * (Production de contenu → Bêta : questions IA non relues). Ne se connecte à aucune base.
 * Usage : npm run content:auto-check -- <clé du lot> [<clé du lot> …]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadLibrary } from './library.mjs';

export const TOOL = 'auto-check 1.0 (sources joignables, citation retrouvée)';
const USER_AGENT = 'jeu-culture-auto-check/1.0';
const MIN_FRAGMENT = 8;

/** Texte comparable : minuscules, apostrophes et guillemets unifiés, espaces réduits. */
export function normalize(text) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[«»“”"]/g, ' ')
    .replace(/[‐-―]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fragments à retrouver : la citation est coupée aux « … » et aux « ; ». */
export function evidenceFragments(evidence) {
  return String(evidence ?? '')
    .split(/…|\.\.\.|\s;\s/)
    .map((f) => normalize(f).replace(/^[\s.,:;'-]+|[\s.,:;'-]+$/g, ''))
    .filter((f) => f.length >= MIN_FRAGMENT);
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', hellip: '…' };
/** Texte visible approximatif d'une page HTML. */
export function htmlText(html) {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

/** Télécharge une source une seule fois ; jamais de contournement d'un refus. */
export async function fetchSource(url, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(url, { headers: { 'user-agent': USER_AGENT, accept: 'text/html,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok) return { url, status: res.status, text: null, problem: 'http_error' };
    if (type.includes('pdf')) return { url, status: res.status, text: null, problem: 'pdf_not_read' };
    return { url, status: res.status, text: normalize(htmlText(await res.text())), problem: null };
  } catch (e) {
    return { url, status: null, text: null, problem: 'unreachable' };
  }
}

/** Contrôle d'une question (sources : [{ key, locator }], registre : clé → { url }). */
export async function checkItem(item, registry, getSource) {
  const pages = [];
  for (const s of item.sources ?? []) {
    const url = registry[s.key]?.url;
    pages.push(url ? await getSource(url) : { url: null, status: null, text: null, problem: 'no_url' });
  }
  const fragments = evidenceFragments(item.evidence);
  const missing = fragments.filter((f) => !pages.some((p) => p.text?.includes(f)));
  const problems = [
    ...pages.filter((p) => p.problem).map((p) => `${p.problem}${p.url ? ` (${p.url})` : ''}`),
    ...(fragments.length === 0 ? ['no_evidence'] : []),
    ...missing.map((f) => `evidence_not_found: ${f.slice(0, 80)}`),
  ];
  return {
    key: item.key,
    prompt_fr: String(item.promptFr ?? '').trim(),
    ok: problems.length === 0,
    checks: pages.map((p) => ({ url: p.url, status: p.status, problem: p.problem })),
    fragments: fragments.length,
    problems,
  };
}

/** Rapport d'un lot, au format attendu par admin_beta_unreviewed_publish. */
export async function checkBatch(registry, b, fetchImpl = fetch, now = new Date()) {
  const cache = new Map();
  const getSource = (url) => {
    if (!cache.has(url)) cache.set(url, fetchSource(url, fetchImpl));
    return cache.get(url);
  };
  const items = [];
  for (const item of b.items) items.push(await checkItem(item, registry, getSource));
  return { tool: TOOL, generated_at: now.toISOString(), batch: b.batch.key, items };
}

async function main() {
  const root = process.cwd();
  const lib = loadLibrary(root);
  if (lib.problems.length) {
    console.error('Bibliothèque invalide :\n- ' + lib.problems.join('\n- '));
    process.exit(1);
  }
  const wanted = process.argv.slice(2);
  if (!wanted.length) {
    console.error('Indiquer au moins une clé de lot. Lots : ' + lib.batches.map((b) => b.batch.key).join(', '));
    process.exit(1);
  }
  const unknown = wanted.filter((k) => !lib.batches.some((b) => b.batch.key === k));
  if (unknown.length) {
    console.error(`Lot inconnu : ${unknown.join(', ')}`);
    process.exit(1);
  }
  const dir = join(root, 'exports', 'controles-auto');
  mkdirSync(dir, { recursive: true });
  for (const b of lib.batches.filter((x) => wanted.includes(x.batch.key))) {
    const report = await checkBatch(lib.registry, b);
    writeFileSync(join(dir, `${b.batch.key}.json`), JSON.stringify(report, null, 2) + '\n');
    const ok = report.items.filter((i) => i.ok).length;
    console.log(`${b.batch.key} : ${ok}/${report.items.length} question(s) réussissent le contrôle → exports/controles-auto/${b.batch.key}.json`);
    for (const i of report.items.filter((x) => !x.ok)) console.log(`  ✗ ${i.key} : ${i.problems.join(' · ')}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
