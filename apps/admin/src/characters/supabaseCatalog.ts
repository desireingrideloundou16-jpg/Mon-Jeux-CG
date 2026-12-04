import type { SupabaseClient } from '@supabase/supabase-js';
import { CHARACTER_IMAGE_TYPES, CHARACTER_LIMITS, characterImagePath, type CharacterInput } from '@jcc/shared';
import { CHARACTER_COLUMNS, toParams, toRecord, type CharacterCatalog } from './catalog';

const BUCKET = 'avatars';

/** Catalogue réel : lecture RLS de `avatar_catalog`, écritures par fonctions SQL, visuels dans Storage. */
export class SupabaseCharacterCatalog implements CharacterCatalog {
  constructor(private readonly client: SupabaseClient) {}

  async list() {
    const { data, error } = await this.client.from('avatar_catalog').select(CHARACTER_COLUMNS).order('sort_order').order('key');
    if (error) throw error;
    return (data ?? []).map(toRecord);
  }

  async create(input: CharacterInput) {
    const { data, error } = await this.client.rpc('admin_create_avatar', toParams(input));
    if (error) throw error;
    return toRecord(Array.isArray(data) ? data[0] : data);
  }

  async update(input: CharacterInput) {
    const { data, error } = await this.client.rpc('admin_update_avatar', toParams(input));
    if (error) throw error;
    return toRecord(Array.isArray(data) ? data[0] : data);
  }

  async setStatus(key: string, status: 'active' | 'inactive') {
    const { data, error } = await this.client.rpc('admin_set_avatar_status', { p_key: key, p_status: status });
    if (error) throw error;
    return toRecord(Array.isArray(data) ? data[0] : data);
  }

  async uploadImage(key: string, file: File) {
    if (!(file.type in CHARACTER_IMAGE_TYPES)) throw new Error('image_type');
    if (file.size > CHARACTER_LIMITS.imageBytes) throw new Error('image_too_large');
    const path = characterImagePath(key, file.type, `portrait-${Date.now().toString(36)}`);
    if (!path) throw new Error('avatar_invalid_key');
    // Politique Storage : écriture réservée au rôle « admin », sous « starters/ » (migration 0005).
    const { error } = await this.client.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new Error(error.message.includes('row-level security') ? 'forbidden' : 'unknown');
    return path;
  }

  visualUrl(path: string | null) {
    return path ? this.client.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : null;
  }
}
