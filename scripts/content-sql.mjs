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
import { buildContentSql, buildQuestionsSql, validateContent } from './content-sql-core.mjs';

export { SECTIONS, buildContentSql, buildQuestionsSql, geojsonContains, validateContent, validateQuestions } from './content-sql-core.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Charge une fiche et son contour ; lève une erreur listant tous les problèmes trouvés. */
export function loadContent(file) {
  const fiche = JSON.parse(readFileSync(file, 'utf8'));
  const boundary = JSON.parse(readFileSync(join(repoRoot, fiche.region.boundary), 'utf8'));
  const problems = validateContent(fiche, boundary);
  if (problems.length) throw new Error(`Contenu invalide (${file}) :\n- ${problems.join('\n- ')}`);
  return { fiche, boundary };
}

export function loadQuestions(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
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
