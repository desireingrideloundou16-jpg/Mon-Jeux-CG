import type {
  AdminQuestionDetail,
  EditorialDecision,
  EditorialReviewKind,
  QuestionPage,
  QuestionRevision,
  QuestionSearch,
  QuestionStatus,
  ReviewVerdict,
  SourceKind,
} from '@jcc/shared';
import type { SourceRecord } from '../geography/repository';

/**
 * Banque de questions du back-office (bloc S9).
 * Toutes les opérations passent par les fonctions SQL `admin_*` (migration 0008) : rôle vérifié
 * par le serveur, contrôles de qualité, versions et journal d'audit. L'interface ne fait que
 * pré-valider et afficher. Modérateur : lecture, recherche, historique, avis.
 * Administrateur et plus : création, modification, statut, suppression d'un brouillon.
 */
export interface QuestionBank {
  search(filter: QuestionSearch): Promise<QuestionPage>;
  get(id: string): Promise<AdminQuestionDetail>;
  /** payload : `formToPayload` ; expectedVersion : version lue (null = création). */
  save(payload: Record<string, unknown>, expectedVersion: number | null): Promise<AdminQuestionDetail>;
  setStatus(id: string, status: QuestionStatus, expectedVersion: number): Promise<AdminQuestionDetail>;
  /** Brouillon jamais joué uniquement ; sinon archiver. */
  deleteDraft(id: string): Promise<void>;
  history(id: string): Promise<QuestionRevision[]>;
  addReview(id: string, verdict: ReviewVerdict, comment: string): Promise<AdminQuestionDetail>;
  /**
   * Avis OBLIGATOIRE (migration 0031) sur la version lue : vérification factuelle ou relecture
   * bilingue. Refusé à l'auteur, hors vérification ou si la version a changé.
   */
  addEditorialReview(id: string, version: number, kind: EditorialReviewKind, decision: EditorialDecision, comment: string): Promise<AdminQuestionDetail>;
  /**
   * Seconde relecture d'une question IA validée en mode solo (migration 0032) : administrateur
   * distinct du validateur et des auteurs des avis de la version lue.
   */
  confirmSolo(id: string, version: number): Promise<AdminQuestionDetail>;
  /** Envoie une image (nom de fichier neutre, qui ne révèle pas la réponse) et renvoie son chemin. */
  uploadImage(file: File): Promise<string>;
  visualUrl(path: string | null): Promise<string | null>;
  categories(): Promise<QuestionCategory[]>;
  /** Création (isNew) ou modification d'une catégorie / sous-catégorie : administrateur et plus. */
  saveCategory(input: CategoryInput, isNew: boolean): Promise<void>;
  destinations(): Promise<DestinationChoice[]>;
  sources(): Promise<SourceRecord[]>;
  createSource(input: { kind: SourceKind; title: string; url: string | null }): Promise<SourceRecord>;
}

export interface QuestionCategory {
  key: string;
  parentKey: string | null;
  nameFr: string;
  nameEn: string;
  isActive: boolean;
  sortOrder: number;
}

export type CategoryInput = QuestionCategory;

export interface DestinationChoice {
  id: string;
  regionCode: string;
  nameFr: string | null;
  nameEn: string | null;
}

/** Chemin neutre d'une image de question (aucun lien avec la réponse). */
export function neutralImagePath(ext: string, random: string = cryptoRandom()): string {
  return `questions/q-${random}/img-${Date.now().toString(36)}.${ext}`;
}

function cryptoRandom() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '').slice(0, 16);
  return Math.random().toString(36).slice(2, 14);
}
