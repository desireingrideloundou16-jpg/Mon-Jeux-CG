import type { AdminQuestionDetail, QuestionStatus } from '@jcc/shared';
import type { QuestionBank } from '../questions/bank';

/**
 * Relecture rapide : une question à la fois, un clic par décision.
 * Ce module n'ajoute aucun droit : il enchaîne les appels que la fiche complète fait déjà
 * (passage en vérification, avis obligatoires, validation, publication). Le serveur reste
 * seul juge (rôle, séparation éditoriale, délai du mode solo).
 */

/** Motifs d'erreur proposés en un clic ; « english » vise la relecture bilingue. */
export const PROBLEMS = ['wrong_answer', 'two_answers', 'english', 'unclear', 'other'] as const;
export type Problem = (typeof PROBLEMS)[number];

/** Une question a encore besoin d'une relecture humaine (avis factuel ou bilingue absent). */
export function needsReview(d: AdminQuestionDetail): boolean {
  if (d.question.status === 'draft') return true;
  if (d.question.status !== 'in_review') return false;
  return d.editorial.factual === 'missing' || d.editorial.bilingual === 'missing';
}

/** Prête pour la mise en ligne par la personne connectée (le serveur revérifie). */
export function readyToPublish(d: AdminQuestionDetail): boolean {
  if (d.question.status === 'validated') return true;
  return d.question.status === 'in_review'
    && d.editorial.factual === 'approved' && d.editorial.bilingual === 'approved'
    && d.editorial.blockers.length === 0;
}

/** Relue, mais le délai de relecture à froid (mode solo, 24 h) n'est pas encore passé. */
export function waitingDelay(d: AdminQuestionDetail): boolean {
  return d.question.status === 'in_review'
    && d.editorial.factual === 'approved' && d.editorial.bilingual === 'approved'
    && d.editorial.blockers.length > 0
    && d.editorial.blockers.every((b) => b === 'question_solo_delay_not_elapsed');
}

/** Note d'import « [clé] Preuve : … — À vérifier : … » découpée pour l'affichage. */
export function splitNotes(notes: string | null): { evidence: string | null; check: string | null } {
  if (!notes?.trim()) return { evidence: null, check: null };
  const body = notes.replace(/^\[[^\]]*\]\s*/, '');
  const [proof, ...rest] = body.split(' — À vérifier : ');
  const evidence = proof!.replace(/^Preuve\s*:\s*/, '').trim() || null;
  return { evidence, check: rest.join(' — ').trim() || null };
}

async function toReview(bank: QuestionBank, d: AdminQuestionDetail): Promise<AdminQuestionDetail> {
  return d.question.status === 'draft' ? bank.setStatus(d.question.id, 'in_review', d.question.version) : d;
}

/** « C'est juste » : faits vérifiés ET traduction anglaise relue, sur la version affichée. */
export async function approve(bank: QuestionBank, d: AdminQuestionDetail): Promise<AdminQuestionDetail> {
  let r = await toReview(bank, d);
  if (r.editorial.factual === 'missing') r = await bank.addEditorialReview(r.question.id, r.question.version, 'factual', 'approved', '');
  if (r.editorial.bilingual === 'missing') r = await bank.addEditorialReview(r.question.id, r.question.version, 'bilingual', 'approved', '');
  return r;
}

/** « Il y a une erreur » : demande de correction, avec le motif écrit en clair. */
export async function reject(bank: QuestionBank, d: AdminQuestionDetail, problem: Problem, label: string, details: string) {
  const r = await toReview(bank, d);
  const comment = [label, details.trim()].filter(Boolean).join(' — ');
  return bank.addEditorialReview(r.question.id, r.question.version, problem === 'english' ? 'bilingual' : 'factual', 'changes_requested', comment);
}

/** Validation puis publication. */
export async function publish(bank: QuestionBank, d: AdminQuestionDetail): Promise<AdminQuestionDetail> {
  let r = d;
  if (r.question.status === 'in_review') r = await bank.setStatus(r.question.id, 'validated', r.question.version);
  if (r.question.status === 'validated') r = await bank.setStatus(r.question.id, 'published', r.question.version);
  return r;
}

/**
 * File des questions à relire : brouillons d'abord, puis questions en vérification sans avis.
 * Les questions déjà vues pendant la séance (relues ou passées) ne reviennent pas.
 */
export class ReviewQueue {
  private readonly seen = new Set<string>();
  private readonly offsets: Record<string, number> = { draft: 0, in_review: 0 };
  private readonly order: QuestionStatus[] = ['draft', 'in_review'];
  private step = 0;
  remaining: number | null = null;

  constructor(private readonly bank: QuestionBank, private readonly pageSize = 25) {}

  skip(id: string) {
    this.seen.add(id);
  }

  async next(): Promise<AdminQuestionDetail | null> {
    while (this.step < this.order.length) {
      const status = this.order[this.step]!;
      const page = await this.bank.search({ status, limit: this.pageSize, offset: this.offsets[status] });
      if (status === 'draft') this.remaining = page.total;
      const fresh = page.items.filter((i) => !this.seen.has(i.id));
      if (!fresh.length) {
        if (this.offsets[status]! + this.pageSize < page.total) this.offsets[status]! += this.pageSize;
        else this.step++;
        continue;
      }
      for (const item of fresh) {
        this.seen.add(item.id);
        const d = await this.bank.get(item.id);
        if (needsReview(d)) return d;
      }
    }
    return null;
  }
}

/** Parcourt les questions en vérification et validées ; renvoie celles qu'on peut mettre en ligne. */
export async function scanPublishable(
  bank: QuestionBank,
  onProgress: (done: number, total: number) => void,
): Promise<{ ready: AdminQuestionDetail[]; waiting: number }> {
  const ids: string[] = [];
  for (const status of ['in_review', 'validated'] as const) {
    for (let offset = 0; ; offset += 100) {
      const page = await bank.search({ status, limit: 100, offset });
      ids.push(...page.items.map((i) => i.id));
      if (offset + 100 >= page.total) break;
    }
  }
  const ready: AdminQuestionDetail[] = [];
  let waiting = 0;
  let done = 0;
  await pool(ids, 6, async (id) => {
    const d = await bank.get(id);
    if (readyToPublish(d)) ready.push(d);
    else if (waitingDelay(d)) waiting++;
    onProgress(++done, ids.length);
  });
  return { ready, waiting };
}

/** Exécute fn sur chaque élément, au plus `size` à la fois. */
export async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  const worker = async () => {
    while (i < items.length) await fn(items[i++]!);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

/**
 * Lot de questions à relire pour la vue en liste : brouillons d'abord (hors questions passées),
 * puis questions en vérification sans avis. Détails chargés en parallèle.
 */
export async function loadBatch(
  bank: QuestionBank,
  size: number,
  exclude: ReadonlySet<string>,
): Promise<{ items: AdminQuestionDetail[]; remaining: number }> {
  const items: AdminQuestionDetail[] = [];
  let remaining = 0;
  for (const status of ['draft', 'in_review'] as const) {
    for (let offset = 0; items.length < size; offset += 100) {
      const page = await bank.search({ status, limit: 100, offset });
      if (status === 'draft') remaining = page.total;
      const fresh = page.items.map((i) => i.id).filter((id) => !exclude.has(id));
      // Un brouillon a toujours besoin d'une relecture : inutile d'en charger plus que nécessaire.
      const ids = status === 'draft' ? fresh.slice(0, size - items.length) : fresh;
      const details: AdminQuestionDetail[] = [];
      await pool(ids, 6, async (id) => {
        details.push(await bank.get(id));
      });
      // Ordre de la recherche conservé malgré le chargement en parallèle.
      details.sort((a, b) => ids.indexOf(a.question.id) - ids.indexOf(b.question.id));
      items.push(...details.filter(needsReview).slice(0, size - items.length));
      if (offset + 100 >= page.total) break;
    }
    if (items.length >= size) break;
  }
  return { items, remaining };
}
