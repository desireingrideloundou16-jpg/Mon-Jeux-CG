#!/usr/bin/env node
/**
 * Contenu réel → SQL d'import (destination pilote Yaoundé et données géographiques associées).
 *
 *   node scripts/content-sql.mjs content/destinations/yaounde.json [content/questions/yaounde.json] > yaounde.sql
 *
 * Le SQL produit :
 *   - est IDEMPOTENT et NE REMPLACE RIEN : chaque ligne n'est ajoutée que si elle n'existe pas
 *     (sources par URL, département / arrondissements / localité par nom, destination par slug) ;
 *     le contour de région n'est chargé que si la région n'en a pas encore ;
 *   - laisse la destination en BROUILLON, coordonnées NON vérifiées (vérification humaine) ;
 *   - n'importe aucune photo (fichiers et droits à établir par une personne) ;
 *   - importe les questions éventuelles en BROUILLON, avec leur origine déclarée ;
 *   - s'exécute avec des droits d'administration de la base (hors RLS), sur une base LOCALE.
 *     Ne pas l'exécuter sur un projet distant sans l'accord du porteur du projet.
 *
 * Les règles de publication restent celles de la base (migrations 0006 et 0010) : ce script
 * ne les contourne pas et ne publie rien.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SECTIONS = ['overview', 'history', 'geography', 'relief', 'climate', 'environment', 'wildlife', 'culture', 'languages', 'heritage', 'tourism', 'places'];
const LIMITS = { name: 80, summary: 600, section: 5000 };
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Littéral SQL (chaîne standard : apostrophes doublées). */
const lit = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

/** Charge une fiche et son contour ; lève une erreur listant tous les problèmes trouvés. */
export function loadContent(file) {
  const fiche = JSON.parse(readFileSync(file, 'utf8'));
  const boundary = JSON.parse(readFileSync(join(repoRoot, fiche.region.boundary), 'utf8'));
  const problems = validateContent(fiche, boundary);
  if (problems.length) throw new Error(`Contenu invalide (${file}) :\n- ${problems.join('\n- ')}`);
  return { fiche, boundary };
}

/** Point [lng, lat] dans un Polygon / MultiPolygon GeoJSON (règle pair-impair, comme la base). */
export function geojsonContains(geometry, lat, lng) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polys.some((rings) => {
    let inside = false;
    for (const r of rings)
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i];
        const [xj, yj] = r[j];
        if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
    return inside;
  });
}

export function validateContent(fiche, boundary) {
  const p = [];
  const keys = new Set(Object.keys(fiche.sources ?? {}));
  const known = (k, where) => keys.has(k) || p.push(`${where} : source inconnue « ${k} »`);
  for (const [k, s] of Object.entries(fiche.sources ?? {})) {
    if (!/^https:\/\/[^\s<>"]+$/.test(s.url ?? '')) p.push(`source ${k} : URL https obligatoire`);
    if (!s.title || !s.kind) p.push(`source ${k} : titre et type obligatoires`);
    if (s.publishedOn && s.publishedOn.length > 40) p.push(`source ${k} : date de publication trop longue`);
  }
  const g = boundary.geometry;
  if (!g || !['Polygon', 'MultiPolygon'].includes(g.type)) p.push('contour : Polygon ou MultiPolygon attendu');
  else {
    const rings = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flat();
    for (const r of rings) {
      const [a, b] = [r[0], r.at(-1)];
      if (r.length < 4 || a[0] !== b[0] || a[1] !== b[1]) p.push('contour : anneau non fermé ou trop court');
      if (r.some(([x, y]) => !(x >= 8.3 && x <= 16.3 && y >= 1.5 && y <= 13.2))) p.push('contour : sommet hors de l\'emprise du Cameroun (ordre lng, lat ?)');
    }
  }
  known(fiche.region.boundarySource, 'contour');
  known(fiche.department.source, 'département');
  known(fiche.arrondissementsSource, 'arrondissements');
  known(fiche.locality.coordinatesSource, 'coordonnées de la localité');
  const d = fiche.destination;
  if (d.status !== 'draft') p.push('destination : doit rester en brouillon (status « draft »)');
  if (d.coordinatesVerified) p.push('destination : la vérification des coordonnées est humaine, pas importée');
  if (!d.nameFr || !d.nameEn || d.nameFr.length > LIMITS.name || d.nameEn.length > LIMITS.name) p.push('destination : noms FR/EN obligatoires (80 caractères max.)');
  if (!d.summaryFr || !d.summaryEn || d.summaryFr.length > LIMITS.summary || d.summaryEn.length > LIMITS.summary) p.push('destination : résumés FR/EN obligatoires (600 caractères max.)');
  const loc = fiche.locality;
  if (g && !geojsonContains(g, loc.latitude, loc.longitude)) p.push('localité : point hors du contour de la région');
  for (const s of SECTIONS) {
    const r = d.sections?.[s];
    if (!r) { p.push(`rubrique ${s} : absente`); continue; }
    if ((r.fr === null) !== (r.en === null)) p.push(`rubrique ${s} : français et anglais vont ensemble`);
    for (const t of [r.fr, r.en]) if (t !== null && (!t.trim() || t.length > LIMITS.section)) p.push(`rubrique ${s} : texte vide ou trop long`);
    if (r.fr !== null && !r.sources?.length) p.push(`rubrique ${s} : texte sans source`);
    for (const k of r.sources ?? []) known(k, `rubrique ${s}`);
  }
  for (const k of d.generalSources ?? []) known(k, 'sources générales');
  // Photos : seulement documentées (jamais importées) ; une candidate a tout ce qu'il faut pour être créditée.
  for (const ph of fiche.photoCandidates ?? []) {
    if (!['candidate', 'restricted', 'blocked'].includes(ph.status)) p.push(`photo ${ph.place} : statut candidate, restricted ou blocked`);
    if (!ph.file || !ph.author || !ph.license || !ph.credit) p.push(`photo ${ph.place} : fichier, auteur, licence et crédit obligatoires`);
    if (ph.status === 'candidate' && (!ph.altFr || !ph.altEn || !ph.licenseUrl)) p.push(`photo ${ph.place} : textes alternatifs FR/EN et lien de licence obligatoires`);
  }
  return p;
}

/** SQL d'import (voir l'en-tête). `boundary` : Feature GeoJSON du contour de la région. */
export function buildContentSql({ fiche, boundary }) {
  const out = [];
  const src = (k) => `(select id from public.content_sources where url = ${lit(fiche.sources[k].url)} order by created_at, id limit 1)`;
  const region = lit(fiche.region.code);
  const dept = `(select id from public.departments where region_code = ${region} and lower(name_fr) = lower(${lit(fiche.department.nameFr)}))`;
  const loc = fiche.locality;
  const locality = `(select id from public.localities where region_code = ${region} and department_id = ${dept} and arrondissement_id is null and lower(name_fr) = lower(${lit(loc.nameFr)}))`;

  out.push('-- Sources documentaires (ajoutées seulement si leur URL est absente).');
  for (const s of Object.values(fiche.sources)) {
    out.push(`insert into public.content_sources (kind, title, author, publisher, url, published_on, accessed_on, notes)
select ${lit(s.kind)}, ${lit(s.title)}, ${lit(s.author)}, ${lit(s.publisher)}, ${lit(s.url)}, ${lit(s.publishedOn)}, ${lit(s.accessedOn)}::date, ${lit(s.notes)}
where not exists (select 1 from public.content_sources where url = ${lit(s.url)});`);
  }

  out.push('-- Contour de la région : chargé seulement si la région n\'en a pas (aucun remplacement).');
  out.push(`update public.regions set boundary_geojson = ${lit(JSON.stringify(boundary.geometry))}::jsonb, boundary_source_id = ${src(fiche.region.boundarySource)}
where code = ${region} and boundary_geojson is null;`);

  const dp = fiche.department;
  out.push('-- Département, arrondissements, localité (ajoutés seulement s\'ils sont absents).');
  out.push(`insert into public.departments (region_code, name_fr, name_en, source_id)
select ${region}, ${lit(dp.nameFr)}, ${lit(dp.nameEn)}, ${src(dp.source)}
where not exists ${dept.replace('(select id', '(select 1')};`);
  fiche.arrondissements.forEach((a, i) => {
    out.push(`insert into public.arrondissements (department_id, name_fr, name_en, source_id, sort_order)
select ${dept}, ${lit(a.nameFr)}, ${lit(a.nameEn)}, ${src(fiche.arrondissementsSource)}, ${i + 1}
where not exists (select 1 from public.arrondissements where department_id = ${dept} and lower(name_fr) = lower(${lit(a.nameFr)}));`);
  });
  out.push(`insert into public.localities (kind, region_code, department_id, name_fr, name_en, latitude, longitude, coordinates_source_id, source_id)
select ${lit(loc.kind)}, ${region}, ${dept}, ${lit(loc.nameFr)}, ${lit(loc.nameEn)}, ${loc.latitude}, ${loc.longitude}, ${src(loc.coordinatesSource)}, ${src(loc.source)}
where not exists ${locality.replace('(select id', '(select 1')};`);
  out.push(`update public.departments set seat_locality_id = ${locality} where id = ${dept} and seat_locality_id is null;`);

  const d = fiche.destination;
  const cols = ['slug', 'region_code', 'locality_id', 'categories', 'name_fr', 'name_en', 'summary_fr', 'summary_en'];
  const vals = [lit(d.slug), region, locality, `${lit(`{${d.categories.join(',')}}`)}::text[]`, lit(d.nameFr), lit(d.nameEn), lit(d.summaryFr), lit(d.summaryEn)];
  for (const s of SECTIONS) {
    cols.push(`${s}_fr`, `${s}_en`);
    vals.push(lit(d.sections[s].fr), lit(d.sections[s].en));
  }
  cols.push('latitude', 'longitude', 'coordinates_source_id', 'coordinates_verified', 'on_map', 'main_path_stage', 'status');
  vals.push(String(loc.latitude), String(loc.longitude), src(loc.coordinatesSource), 'false', String(Boolean(d.onMap)), d.mainPathStage ?? 'null', "'draft'");
  out.push('-- Destination : BROUILLON, coordonnées non vérifiées (ajoutée seulement si le slug est libre).');
  out.push(`insert into public.destinations (${cols.join(', ')})
select ${vals.join(',\n  ')}
where not exists (select 1 from public.destinations where slug = ${lit(d.slug)});`);

  const links = [
    ...(d.generalSources ?? []).map((k) => [k, 'general']),
    ...SECTIONS.flatMap((s) => (d.sections[s].sources ?? []).map((k) => [k, s])),
    [loc.coordinatesSource, 'coordinates'],
  ];
  out.push('-- Sources de la fiche, par rubrique.');
  for (const [k, topic] of links) {
    out.push(`insert into public.destination_sources (destination_id, source_id, topic)
select (select id from public.destinations where slug = ${lit(d.slug)}), ${src(k)}, ${lit(topic)}
on conflict do nothing;`);
  }
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------------------------------------
// Questions (propositions) : toujours importées en BROUILLON et avec leur origine déclarée.
// ---------------------------------------------------------------------------------------------
const Q_FORMATS = { mcq: 4, true_false: 2 };
const Q_DIFFICULTIES = ['easy', 'medium', 'hard'];
const Q_CATEGORIES = ['geography', 'history', 'culture', 'music', 'sport', 'politics', 'religion', 'arts', 'cinema', 'personalities', 'tourism', 'environment', 'science'];

export function loadQuestions(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Problèmes d'une série de questions (règles de publication de la banque, migration 0007). */
export function validateQuestions(set, fiche) {
  const p = [];
  const keys = new Set(Object.keys(fiche.sources ?? {}));
  if (set.destination !== fiche.destination.slug) p.push('questions : destination différente de la fiche');
  if (!['human', 'ai_generated'].includes(set.origin)) p.push('questions : origine « human » ou « ai_generated » obligatoire');
  if (set.status !== 'draft') p.push('questions : import en brouillon uniquement');
  const seen = new Set();
  for (const q of set.questions ?? []) {
    const w = `question ${q.key}`;
    if (!q.key || seen.has(q.key)) p.push(`${w} : clé absente ou en double`);
    seen.add(q.key);
    if (!(q.format in Q_FORMATS)) p.push(`${w} : format non pris en charge (mcq, true_false)`);
    if (!Q_DIFFICULTIES.includes(q.difficulty)) p.push(`${w} : difficulté inconnue`);
    if (!Q_CATEGORIES.includes(q.category)) p.push(`${w} : catégorie inconnue`);
    for (const [k, max] of [['promptFr', 500], ['promptEn', 500], ['explanationFr', 1000], ['explanationEn', 1000], ['factFr', 1000], ['factEn', 1000]])
      if (!q[k]?.trim() || q[k].length > max) p.push(`${w} : ${k} obligatoire (${max} caractères max.)`);
    const opts = q.options ?? [];
    if (opts.length !== Q_FORMATS[q.format]) p.push(`${w} : ${Q_FORMATS[q.format] ?? '?'} propositions attendues`);
    if (opts.filter((o) => o.correct).length !== 1) p.push(`${w} : une seule bonne réponse`);
    if (opts.some((o) => !o.fr?.trim() || !o.en?.trim() || o.fr.length > 200 || o.en.length > 200)) p.push(`${w} : propositions FR/EN obligatoires (200 caractères max.)`);
    if (new Set(opts.map((o) => o.fr.trim().toLowerCase())).size !== opts.length) p.push(`${w} : propositions en double`);
    if (!q.sources?.length) p.push(`${w} : au moins une source`);
    for (const k of q.sources ?? []) if (!keys.has(k)) p.push(`${w} : source inconnue « ${k} »`);
    if (!q.evidence?.trim()) p.push(`${w} : passage de la source (evidence) obligatoire`);
  }
  return p;
}

/** SQL d'import des questions (après celui de la fiche) : brouillons, ajoutés seulement s'ils sont absents. */
export function buildQuestionsSql(set, fiche) {
  const problems = validateQuestions(set, fiche);
  if (problems.length) throw new Error(`Questions invalides :\n- ${problems.join('\n- ')}`);
  const out = ['-- Questions : BROUILLONS, origine déclarée (une question « ai_generated » ne peut jamais être validée).'];
  const dest = `(select id from public.destinations where slug = ${lit(set.destination)})`;
  for (const q of set.questions) {
    const qid = `(select id from public.questions where destination_id = ${dest} and prompt_fr = ${lit(q.promptFr)} order by created_at, id limit 1)`;
    out.push(`insert into public.questions (format, difficulty, category_key, destination_id, prompt_fr, prompt_en, explanation_fr, explanation_en, fact_fr, fact_en, origin, editor_notes)
select ${lit(q.format)}, ${lit(q.difficulty)}, ${lit(q.category)}, ${dest}, ${lit(q.promptFr)}, ${lit(q.promptEn)}, ${lit(q.explanationFr)}, ${lit(q.explanationEn)}, ${lit(q.factFr)}, ${lit(q.factEn)}, ${lit(set.origin)},
  ${lit(`[${q.key}] Preuve : ${q.evidence}${q.reviewNote ? ` — À vérifier : ${q.reviewNote}` : ''}`.slice(0, 2000))}
where not exists ${qid.replace('(select id', '(select 1').replace(' order by created_at, id limit 1', '')};`);
    q.options.forEach((o, i) => {
      out.push(`insert into public.question_options (question_id, position, label_fr, label_en, is_correct)
select ${qid}, ${i + 1}, ${lit(o.fr)}, ${lit(o.en)}, ${o.correct ? 'true' : 'false'}
on conflict (question_id, position) do nothing;`);
    });
    for (const k of q.sources) {
      out.push(`insert into public.question_sources (question_id, source_id)
select ${qid}, (select id from public.content_sources where url = ${lit(fiche.sources[k].url)} order by created_at, id limit 1)
on conflict do nothing;`);
    }
  }
  return out.join('\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [file, questionsFile] = process.argv.slice(2);
  if (!file) {
    console.error('Usage : node scripts/content-sql.mjs content/destinations/<fiche>.json [content/questions/<série>.json]');
    process.exit(2);
  }
  const content = loadContent(resolve(file));
  const questions = questionsFile ? buildQuestionsSql(loadQuestions(resolve(questionsFile)), content.fiche) : '';
  process.stdout.write(`-- Généré par scripts/content-sql.mjs depuis ${file}${questionsFile ? ` et ${questionsFile}` : ''}. Base LOCALE uniquement.\nbegin;\n${buildContentSql(content)}${questions}commit;\n`);
}
