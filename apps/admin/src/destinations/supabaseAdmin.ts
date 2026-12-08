import type { SupabaseClient } from '@supabase/supabase-js';
import { PREVIEW_LINK_SECONDS } from '../useMediaUrl';
import {
  DESTINATION_PHOTO_TYPES,
  GEO_LIMITS,
  destinationPhotoPath,
  type ContentStatus,
  type DestinationInput,
  type DestinationPage,
  type DestinationSearch,
  type DestinationUsage,
  type MainPathEntry,
  type PhotoInput,
  type SourceKind,
  type SourceTopic,
} from '@jcc/shared';
import { DESTINATION_COLUMNS, toDestination, type DestinationRow } from '../geography/repository';
import { SupabaseGeographyRepository } from '../geography/supabaseRepository';
import { PHOTO_COLUMNS, toPhoto, toPhotoWrite, type AdminUnits, type DestinationAdmin, type PhotoRow } from './admin';

const BUCKET = 'destinations';

/** Accès réel : RLS et contraintes de S6, fonctions de lecture de la migration 0009. Aucune clé privilégiée. */
export class SupabaseDestinationAdmin implements DestinationAdmin {
  private readonly geo: SupabaseGeographyRepository;

  constructor(private readonly client: SupabaseClient) {
    this.geo = new SupabaseGeographyRepository(client);
  }

  private async call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw error;
    return data as T;
  }

  search(f: DestinationSearch) {
    return this.call<DestinationPage>('admin_search_destinations', {
      p_query: f.query?.trim() || null,
      p_region: f.region || null,
      p_department: f.department || null,
      p_arrondissement: f.arrondissement || null,
      p_locality: f.locality || null,
      p_category: f.category || null,
      p_status: f.status || null,
      p_stage: f.stage || null,
      p_limit: f.limit ?? 25,
      p_offset: f.offset ?? 0,
    });
  }

  async get(id: string) {
    const { data, error } = await this.client.from('destinations').select(DESTINATION_COLUMNS).eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('destination_not_found');
    const [sources, photos, usage] = await Promise.all([
      this.geo.sourcesOf(id),
      this.client.from('destination_photos').select(PHOTO_COLUMNS).eq('destination_id', id).order('sort_order').order('storage_path'),
      this.call<DestinationUsage>('admin_destination_usage', { p_id: id }),
    ]);
    if (photos.error) throw photos.error;
    return {
      destination: toDestination(data as unknown as DestinationRow),
      sources,
      photos: ((photos.data ?? []) as PhotoRow[]).map(toPhoto),
      usage,
    };
  }

  create(input: DestinationInput) {
    return this.geo.createDestination(input);
  }
  update(id: string, input: DestinationInput) {
    return this.geo.updateDestination(id, input);
  }
  setStatus(id: string, status: Exclude<ContentStatus, 'draft'>) {
    return this.geo.setDestinationStatus(id, status);
  }
  deleteDraft(id: string) {
    return this.geo.deleteDraftDestination(id);
  }

  mainPath() {
    return this.call<MainPathEntry[]>('admin_main_path_overview');
  }

  async setMainPath(id: string, stage: number | null, sortOrder: number) {
    const { data, error } = await this.client.from('destinations').update({ main_path_stage: stage, sort_order: sortOrder }).eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('forbidden');
  }

  async regionsWithBoundary() {
    const { data, error } = await this.client.rpc('admin_regions_with_boundary');
    if (error) throw error;
    return (data ?? []) as string[];
  }

  async units(): Promise<AdminUnits> {
    const [d, a, l] = await Promise.all([
      this.client.from('departments').select('id, region_code, name_fr, name_en').order('region_code').order('sort_order').order('name_fr'),
      this.client.from('arrondissements').select('id, department_id, name_fr, name_en').order('sort_order').order('name_fr'),
      this.client.from('localities').select('id, region_code, department_id, arrondissement_id, name_fr, name_en').order('name_fr'),
    ]);
    for (const r of [d, a, l]) if (r.error) throw r.error;
    return {
      departments: (d.data ?? []).map((x) => ({ id: x.id, regionCode: x.region_code, nameFr: x.name_fr, nameEn: x.name_en })),
      arrondissements: (a.data ?? []).map((x) => ({ id: x.id, departmentId: x.department_id, nameFr: x.name_fr, nameEn: x.name_en })),
      localities: (l.data ?? []).map((x) => ({
        id: x.id, regionCode: x.region_code, departmentId: x.department_id, arrondissementId: x.arrondissement_id, nameFr: x.name_fr, nameEn: x.name_en,
      })),
    };
  }

  sources() {
    return this.geo.listSources();
  }
  createSource(input: { kind: SourceKind; title: string; url: string | null }) {
    return this.geo.createSource({ ...input, author: null, publisher: null, publishedOn: null, accessedOn: null, notes: null });
  }
  linkSource(destinationId: string, sourceId: string, topic: SourceTopic) {
    return this.geo.linkSource(destinationId, sourceId, topic);
  }
  unlinkSource(destinationId: string, sourceId: string, topic: SourceTopic) {
    return this.geo.unlinkSource(destinationId, sourceId, topic);
  }

  async addPhoto(destinationId: string, slug: string, file: File) {
    if (!(file.type in DESTINATION_PHOTO_TYPES)) throw new Error('image_type');
    if (file.size > GEO_LIMITS.photoBytes) throw new Error('image_too_large');
    const path = destinationPhotoPath(slug, file.type, `photo-${Date.now().toString(36)}`);
    if (!path) throw new Error('destination_invalid_slug');
    // Politique Storage (migration 0006) : écriture réservée au rôle « admin », sous « destinations/ ».
    const up = await this.client.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) throw new Error(up.error.message.includes('row-level security') ? 'forbidden' : 'unknown');
    // Associée en brouillon, droits NON vérifiés : téléverser ne rend jamais une photo publiable.
    const { data, error } = await this.client.from('destination_photos').insert({ destination_id: destinationId, storage_path: path }).select(PHOTO_COLUMNS).single();
    if (error) throw error;
    return toPhoto(data as PhotoRow);
  }

  async updatePhoto(id: string, input: PhotoInput) {
    if (input.isCover) {
      // Une seule couverture par destination (index unique) : retirer l'ancienne d'abord.
      const { data: cur } = await this.client.from('destination_photos').select('destination_id').eq('id', id).maybeSingle();
      if (cur) {
        const { error } = await this.client.from('destination_photos').update({ is_cover: false }).eq('destination_id', cur.destination_id).neq('id', id).eq('is_cover', true);
        if (error) throw error;
      }
    }
    const { data, error } = await this.client.from('destination_photos').update(toPhotoWrite(input)).eq('id', id).select(PHOTO_COLUMNS).single();
    if (error) throw error;
    return toPhoto(data as PhotoRow);
  }

  async setPhotoStatus(id: string, status: Exclude<ContentStatus, 'draft'>) {
    const { data, error } = await this.client.from('destination_photos').update({ status }).eq('id', id).select(PHOTO_COLUMNS).single();
    if (error) throw error;
    return toPhoto(data as PhotoRow);
  }

  async deletePhoto(id: string) {
    // Photo publiée : refusée par la base (« photo_published », migration 0010).
    const { data, error } = await this.client.from('destination_photos').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('forbidden');
  }

  async visualUrl(path: string | null) {
    if (!path) return null;
    // Compartiment privé (0027) : lien temporaire, lisible par l'équipe éditoriale (brouillons compris).
    const { data, error } = await this.client.storage.from(BUCKET).createSignedUrl(path, PREVIEW_LINK_SECONDS);
    return error ? null : data.signedUrl;
  }
}
