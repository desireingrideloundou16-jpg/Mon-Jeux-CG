#!/usr/bin/env node
/**
 * Exporte vers la landing (apps/landing/src/quiz-questions.json) les questions déjà jouables en bêta,
 * pour le « quiz express » de la page d'accueil, en attendant l'ouverture du jeu.
 *
 * Source de la liste : le contrôle automatique des questions rendues jouables
 * (exports/controles-auto/beta-*.json, le plus récent). Le texte vient des lots du dépôt
 * (content/questions/batches) et les sources du registre (content/sources/registry.json).
 * Rien n'est réécrit : seuls les champs utiles au joueur sont copiés.
 *
 * Attention : la page est statique. Une question retirée du jeu après un signalement reste sur la
 * landing jusqu'au prochain export + déploiement. Relancer ce script à chaque changement.
 *
 * Usage : node scripts/landing-quiz-export.mjs
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

const betaDir = 'exports/controles-auto';
const betaFile = readdirSync(join(root, betaDir)).filter((f) => /^beta-.*\.json$/.test(f)).sort().at(-1);
if (!betaFile) throw new Error(`Aucun fichier beta-*.json dans ${betaDir}`);
const keys = read(join(betaDir, betaFile)).items.map((i) => i.key);

const batches = readdirSync(join(root, 'content/questions/batches')).filter((f) => f.endsWith('.json'));
const all = batches.flatMap((f) => read(join('content/questions/batches', f)).items);
const registry = read('content/sources/registry.json').sources;

const questions = keys.map((key) => {
  const q = all.find((i) => i.key === key);
  if (!q) throw new Error(`Question ${key} introuvable dans les lots`);
  const correct = q.options.findIndex((o) => o.correct);
  if (correct < 0 || q.options.filter((o) => o.correct).length !== 1) throw new Error(`${key} : une seule bonne réponse attendue`);
  return {
    key,
    fr: q.promptFr,
    en: q.promptEn,
    options: q.options.map((o) => ({ fr: o.fr, en: o.en })),
    correct,
    explanation: { fr: q.explanationFr, en: q.explanationEn },
    sources: q.sources.map((s) => {
      const r = registry[s.key];
      if (!r?.url?.startsWith('https://')) throw new Error(`${key} : source ${s.key} sans adresse https`);
      return { title: r.title, publisher: r.publisher ?? '', url: r.url };
    }),
  };
});

const out = { $comment: `Généré par scripts/landing-quiz-export.mjs depuis ${betaDir}/${betaFile}. Ne pas modifier à la main.`, questions };
writeFileSync(join(root, 'apps/landing/src/quiz-questions.json'), JSON.stringify(out, null, 2) + '\n');
console.log(`${questions.length} questions exportées vers apps/landing/src/quiz-questions.json`);
