import type { SupabaseClient } from '@supabase/supabase-js';
import { PREVIEW_LINK_SECONDS } from '../useMediaUrl';
import {
  QUESTION_IMAGE_TYPES,
  QUESTION_LIMITS,
  type AdminQuestionDetail,
  type EditorialDecision,
  type EditorialReviewKind,
  type QuestionPage,
  type QuestionRevision,
  type QuestionSearch,
  type QuestionStatus,
  type ReviewVerdict,
  type SourceKind,
} from '@jcc/shared';
import { SupabaseGeographyRepository } from '../geography/supabaseRepository';
import { neutralImagePath, type CategoryInput, type DestinationChoice, type QuestionBank, type QuestionCategory } from './bank';

const BUCKET = 'questions';

/** Banque réelle : fonctions SQL `admin_*` (aucune clé privilégiée), images dans Storage. */
export class SupabaseQuestionBank implements QuestionBank {
  private readonly geography: SupabaseGeographyRepository;

  constructor(private readonly client: SupabaseClient) {
    this.geography = new SupabaseGeographyRepository(client);
  }

  private async call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw error;
    return data as T;
  }

  search(f: QuestionSearch) {
    return this.call<QuestionPage>('admin_search_questions', {
      p_query: f.query?.trim() || null,
      p_category: f.category || null,
      p_region: f.region || null,
      p_destination: f.destination || null,
      p_difficulty: f.difficulty || null,
      p_format: f.format || null,
      p_status: f.status || null,
      p_language: f.language || null,
      p_origin: f.origin || null,
      p_limit: f.limit ?? 25,
      p_offset: f.offset ?? 0,
    });
  }

  get(id: string) {
    return this.call<AdminQuestionDetail>('admin_get_question', { p_id: id });
  }

  save(payload: Record<string, unknown>, expectedVersion: number | null) {
    return this.call<AdminQuestionDetail>('admin_save_question', { p_question: payload, p_expected_version: expectedVersion });
  }

  setStatus(id: string, status: QuestionStatus, expectedVersion: number) {
    return this.call<AdminQuestionDetail>('admin_set_question_status', { p_id: id, p_status: status, p_expected_version: expectedVersion });
  }

  async deleteDraft(id: string) {
    await this.call<null>('admin_delete_draft_question', { p_id: id });
  }

  history(id: string) {
    return this.call<QuestionRevision[]>('admin_question_history', { p_id: id });
  }

  addReview(id: string, verdict: ReviewVerdict, comment: string) {
    return this.call<AdminQuestionDetail>('admin_add_question_review', { p_id: id, p_verdict: verdict, p_comment: comment });
  }

  addEditorialReview(id: string, version: number, kind: EditorialReviewKind, decision: EditorialDecision, comment: string) {
    return this.call<AdminQuestionDetail>('admin_add_editorial_review', {
      p_id: id, p_version: version, p_kind: kind, p_decision: decision, p_comment: comment,
    });
  }

  confirmSolo(id: string, version: number) {
    return this.call<AdminQuestionDetail>('admin_confirm_solo_question', { p_id: id, p_version: version });
  }

  async uploadImage(file: File) {
    const ext = QUESTION_IMAGE_TYPES[file.type as keyof typeof QUESTION_IMAGE_TYPES];
    if (!ext) throw new Error('image_type');
    if (file.size > QUESTION_LIMITS.imageBytes) throw new Error('image_too_large');
    const path = neutralImagePath(ext);
    // Politique Storage (migration 0007) : écriture réservée au rôle « admin », sous « questions/ ».
    const { error } = await this.client.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new Error(error.message.includes('row-level security') ? 'forbidden' : 'unknown');
    return path;
  }

  async visualUrl(path: string | null) {
    if (!path) return null;
    // Compartiment privé (0027) : lien temporaire, lisible par l'équipe éditoriale (brouillons compris).
    const { data, error } = await this.client.storage.from(BUCKET).createSignedUrl(path, PREVIEW_LINK_SECONDS);
    return error ? null : data.signedUrl;
  }

  async categories(): Promise<QuestionCategory[]> {
    const { data, error } = await this.client
      .from('quiz_categories')
      .select('key, parent_key, name_fr, name_en, is_active, sort_order')
      .order('sort_order')
      .order('key');
    if (error) throw error;
    return (data ?? []).map((c) => ({ key: c.key, parentKey: c.parent_key, nameFr: c.name_fr, nameEn: c.name_en, isActive: c.is_active, sortOrder: c.sort_order }));
  }

  async saveCategory(c: CategoryInput, isNew: boolean) {
    // Droits : RLS quiz_categories_admin_write (administrateur et plus) ; journal : audit de la base.
    const row = { name_fr: c.nameFr, name_en: c.nameEn, sort_order: c.sortOrder, is_active: c.isActive };
    const { data, error } = isNew
      ? await this.client.from('quiz_categories').insert({ key: c.key, parent_key: c.parentKey, ...row }).select('key')
      : await this.client.from('quiz_categories').update(row).eq('key', c.key).select('key');
    if (error) {
      if (error.code === '23505') throw new Error('category_exists');
      if (error.code === '42501') throw new Error('forbidden');
      throw error;
    }
    // Une mise à jour refusée par la RLS ne renvoie aucune ligne (pas d'erreur).
    if (!data?.length) throw new Error('forbidden');
  }

  async destinations(): Promise<DestinationChoice[]> {
    const { data, error } = await this.client.from('destinations').select('id, region_code, name_fr, name_en').order('region_code').order('slug');
    if (error) throw error;
    return (data ?? []).map((d) => ({ id: d.id, regionCode: d.region_code, nameFr: d.name_fr, nameEn: d.name_en }));
  }

  sources() {
    return this.geography.listSources();
  }

  createSource(input: { kind: SourceKind; title: string; url: string | null }) {
    return this.geography.createSource({ ...input, author: null, publisher: null, publishedOn: null, accessedOn: null, notes: null });
  }
}
