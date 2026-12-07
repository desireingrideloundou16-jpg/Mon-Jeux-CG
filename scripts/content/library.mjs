/**
 * Bibliothèque de contenu (étape 4) : registre des sources, catalogue de planification des destinations
 * et lots de questions. Module pur (lecture de fichiers + génération de SQL / charges utiles) partagé par
 * le backend local et les tests. N'écrit jamais sur une base distante.
 *
 * - Le catalogue alimente public.destination_plan (candidates, jamais jouables).
 * - Les lots passent par public.admin_import_questions (mêmes contrôles que le back-office) :
 *   origine déclarée et immuable, brouillons uniquement, doublons refusés, lot déjà importé ignoré.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const REGIONS = ['AD', 'CE', 'ES', 'EN', 'LT', 'NO', 'NW', 'OU', 'SU', 'SW'];
const KINDS = ['regional_capital', 'department_capital', 'town', 'village', 'natural_site', 'protected_area', 'heritage_site', 'cultural_site'];
const KEY = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const lit = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

/** Lit les fichiers de la bibliothèque et renvoie { registry, catalog, batches, problems }. */
export function loadLibrary(root) {
  const read = (...p) => JSON.parse(readFileSync(join(root, ...p), 'utf8'));
  const registry = read('content', 'sources', 'registry.json').sources;
  const catalog = read('content', 'catalog', 'destinations.json');
  const dir = join(root, 'content', 'questions', 'batches');
  const batches = existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => ({ file: f, ...read('content', 'questions', 'batches', f) }))
    : [];
  return { registry, catalog, batches, problems: validateLibrary({ registry, catalog, batches }) };
}

export function validateLibrary({ registry, catalog, batches }) {
  const p = [];
  for (const [k, s] of Object.entries(registry)) {
    if (!KEY.test(k)) p.push(`source ${k} : clé invalide`);
    if (!/^https:\/\/\S+$/.test(s.url ?? '') || !s.title?.trim() || !s.accessedOn) p.push(`source ${k} : url https, titre et date de consultation obligatoires`);
  }
  const keys = new Set();
  const names = new Set();
  for (const d of catalog.destinations ?? []) {
    const w = `catalogue ${d.key}`;
    if (!KEY.test(d.key ?? '') || keys.has(d.key)) p.push(`${w} : clé invalide ou en double`);
    keys.add(d.key);
    const n = `${d.region}|${String(d.nameFr).toLowerCase()}`;
    if (names.has(n)) p.push(`${w} : nom en double dans la région`);
    names.add(n);
    if (!REGIONS.includes(d.region)) p.push(`${w} : région inconnue`);
    if (!KINDS.includes(d.kind)) p.push(`${w} : type inconnu`);
    if (!d.nameFr?.trim() || !d.nameEn?.trim() || d.nameFr.length > 80 || d.nameEn.length > 80) p.push(`${w} : noms FR/EN obligatoires`);
    if (!d.basis?.trim()) p.push(`${w} : justification obligatoire`);
    if (d.source && !registry[d.source]) p.push(`${w} : source inconnue « ${d.source} »`);
  }
  const bkeys = new Set();
  for (const b of batches) {
    const w = `lot ${b.file}`;
    if (!b.batch || !KEY.test(b.batch.key ?? '') || bkeys.has(b.batch.key)) p.push(`${w} : clé de lot invalide ou en double`);
    bkeys.add(b.batch?.key);
    if (!['human', 'ai_generated'].includes(b.batch?.origin)) p.push(`${w} : origine obligatoire (human ou ai_generated)`);
    for (const k of b.batch?.sources ?? []) if (!registry[k]) p.push(`${w} : source inconnue « ${k} »`);
    for (const it of b.items ?? []) {
      for (const s of it.sources ?? []) {
        const k = typeof s === 'string' ? s : s.key;
        if (!(b.batch?.sources ?? []).includes(k)) p.push(`${w} / ${it.key} : source « ${k} » absente des sources du lot`);
      }
    }
  }
  return p;
}

/** SQL idempotent : sources du registre utilisées par le catalogue, puis lignes du catalogue (jamais écrasées). */
export function catalogSql({ registry, catalog }) {
  const used = [...new Set(catalog.destinations.map((d) => d.source).filter(Boolean))];
  const out = ['-- Catalogue de planification des destinations (candidates, jamais jouables).'];
  for (const k of used) {
    const s = registry[k];
    out.push(`insert into public.content_sources (kind, title, author, publisher, url, published_on, accessed_on, notes)
select ${lit(s.kind ?? 'website')}, ${lit(s.title)}, ${lit(s.author)}, ${lit(s.publisher)}, ${lit(s.url)}, ${lit(s.publishedOn)}, ${lit(s.accessedOn)}::date, ${lit(s.notes?.slice(0, 2000))}
where not exists (select 1 from public.content_sources where url = ${lit(s.url)});`);
  }
  for (const d of catalog.destinations) {
    const src = d.source ? `(select id from public.content_sources where url = ${lit(registry[d.source].url)} order by created_at, id limit 1)` : 'null';
    out.push(`insert into public.destination_plan (key, region_code, name_fr, name_en, kind, department_fr, wave, basis, basis_source_id, notes)
values (${lit(d.key)}, ${lit(d.region)}, ${lit(d.nameFr)}, ${lit(d.nameEn)}, ${lit(d.kind)}, ${lit(d.department)}, ${Number(d.wave) || 3}, ${lit(d.basis)}, ${src}, ${lit(d.notes)})
on conflict do nothing;`);
  }
  // Rattachement d'une candidate à une fiche existante de même clé et de même région (ex. Yaoundé).
  out.push(`update public.destination_plan p set destination_id = d.id
from public.destinations d
where d.slug = p.key and d.region_code = p.region_code and p.destination_id is null and p.status = 'candidate'
  and not exists (select 1 from public.destination_plan o where o.destination_id = d.id);`);
  return out.join('\n') + '\n';
}

/** Arguments de public.admin_import_questions pour un lot : sources résolues depuis le registre. */
export function batchPayload(registry, b) {
  const sources = Object.fromEntries((b.batch.sources ?? []).map((k) => [k, registry[k]]));
  const { sources: _ignored, ...rest } = b.batch;
  return { batch: { ...rest, sources }, items: b.items };
}
