import type { SupabaseClient } from '@supabase/supabase-js';
import type { ContentStatus, DestinationInput, RegionCode, SourceTopic } from '@jcc/shared';
import {
  DESTINATION_COLUMNS,
  SOURCE_COLUMNS,
  toDestination,
  toDestinationWrite,
  toSource,
  type DestinationRow,
  type GeographyRepository,
  type SourceInput,
  type SourceRow,
} from './repository';

const opt = (s: string | null) => (s === null || s.trim() === '' ? null : s.trim());

/** Implémentation réelle : RLS + contraintes de la migration 0006 (aucune clé privilégiée). */
export class SupabaseGeographyRepository implements GeographyRepository {
  constructor(private readonly client: SupabaseClient) {}

  async listDestinations(filter: { regionCode?: RegionCode; status?: ContentStatus } = {}) {
    let q = this.client.from('destinations').select(DESTINATION_COLUMNS);
    if (filter.regionCode) q = q.eq('region_code', filter.regionCode);
    if (filter.status) q = q.eq('status', filter.status);
    const { data, error } = await q.order('region_code').order('main_path_stage', { nullsFirst: false }).order('sort_order').order('slug');
    if (error) throw error;
    return ((data ?? []) as unknown as DestinationRow[]).map(toDestination);
  }

  async createDestination(input: DestinationInput) {
    // Toujours créée en brouillon (valeur par défaut du serveur).
    const { data, error } = await this.client.from('destinations').insert(toDestinationWrite(input)).select(DESTINATION_COLUMNS).single();
    if (error) throw error;
    return toDestination(data as unknown as DestinationRow);
  }

  async updateDestination(id: string, input: DestinationInput) {
    const { data, error } = await this.client.from('destinations').update(toDestinationWrite(input)).eq('id', id).select(DESTINATION_COLUMNS).single();
    if (error) throw error;
    return toDestination(data as unknown as DestinationRow);
  }

  async setDestinationStatus(id: string, status: Exclude<ContentStatus, 'draft'>) {
    const { data, error } = await this.client.from('destinations').update({ status }).eq('id', id).select(DESTINATION_COLUMNS).single();
    if (error) throw error;
    return toDestination(data as unknown as DestinationRow);
  }

  async deleteDraftDestination(id: string) {
    const { data, error } = await this.client.from('destinations').delete().eq('id', id).eq('status', 'draft').select('id');
    if (error) throw error;
    // RLS : aucune ligne supprimée = droits insuffisants ou destination non brouillon.
    if (!data || data.length === 0) throw new Error('forbidden');
  }

  async listSources() {
    const { data, error } = await this.client.from('content_sources').select(SOURCE_COLUMNS).order('title');
    if (error) throw error;
    return ((data ?? []) as SourceRow[]).map(toSource);
  }

  async createSource(input: SourceInput) {
    const row = {
      kind: input.kind,
      title: input.title.trim(),
      author: opt(input.author),
      publisher: opt(input.publisher),
      url: opt(input.url),
      published_on: opt(input.publishedOn),
      accessed_on: opt(input.accessedOn),
      notes: opt(input.notes),
    };
    const { data, error } = await this.client.from('content_sources').insert(row).select(SOURCE_COLUMNS).single();
    if (error) throw error;
    return toSource(data as SourceRow);
  }

  async linkSource(destinationId: string, sourceId: string, topic: SourceTopic) {
    const { error } = await this.client.from('destination_sources').insert({ destination_id: destinationId, source_id: sourceId, topic });
    if (error) throw error;
  }

  async unlinkSource(destinationId: string, sourceId: string, topic: SourceTopic) {
    const { error } = await this.client
      .from('destination_sources')
      .delete()
      .eq('destination_id', destinationId)
      .eq('source_id', sourceId)
      .eq('topic', topic);
    if (error) throw error;
  }

  async sourcesOf(destinationId: string) {
    const { data, error } = await this.client.from('destination_sources').select('source_id, topic').eq('destination_id', destinationId);
    if (error) throw error;
    return ((data ?? []) as { source_id: string; topic: SourceTopic }[]).map((r) => ({ sourceId: r.source_id, topic: r.topic }));
  }
}
