import type { SupabaseClient } from '@supabase/supabase-js';
import type { RegionCode } from '@jcc/shared';
import type { SourceRecord } from './repository';
import { SupabaseGeographyRepository } from './supabaseRepository';

/**
 * Découpage administratif (région → département → arrondissement → localité), migration 0006.
 * Lecture : modérateur et plus. Écriture : administrateur et plus (RLS *_admin_write).
 * La base contrôle la hiérarchie (geo_hierarchy_mismatch), le rattachement définitif
 * (geo_hierarchy_locked), les coordonnées (Cameroun, paire, source) et journalise tout.
 * Aucune donnée n'est fournie par le code : les noms viennent d'une source officielle, citée.
 */
export const LOCALITY_KINDS = ['city', 'town', 'village', 'neighbourhood', 'other'] as const;
export type LocalityKind = (typeof LOCALITY_KINDS)[number];

export interface DepartmentRecord {
  id: string;
  regionCode: RegionCode;
  nameFr: string;
  nameEn: string;
  sourceId: string | null;
  sortOrder: number;
}
export interface ArrondissementRecord {
  id: string;
  departmentId: string;
  nameFr: string;
  nameEn: string;
  sourceId: string | null;
  sortOrder: number;
}
export interface LocalityRecord {
  id: string;
  kind: LocalityKind;
  regionCode: RegionCode;
  departmentId: string | null;
  arrondissementId: string | null;
  nameFr: string;
  nameEn: string;
  latitude: number | null;
  longitude: number | null;
  coordinatesSourceId: string | null;
  sourceId: string | null;
}
export interface GeographyTree {
  departments: DepartmentRecord[];
  arrondissements: ArrondissementRecord[];
  localities: LocalityRecord[];
}
export type DepartmentInput = Omit<DepartmentRecord, 'id'>;
export type ArrondissementInput = Omit<ArrondissementRecord, 'id'>;
export type LocalityInput = Omit<LocalityRecord, 'id'>;

export interface GeographyAdmin {
  tree(regionCode: RegionCode): Promise<GeographyTree>;
  /** id null : création. */
  saveDepartment(input: DepartmentInput, id: string | null): Promise<void>;
  saveArrondissement(input: ArrondissementInput, id: string | null): Promise<void>;
  saveLocality(input: LocalityInput, id: string | null): Promise<void>;
  sources(): Promise<SourceRecord[]>;
}

/** Codes d'erreur affichables (le reste : invalid_data / unknown). */
export const GEO_ADMIN_ERRORS = ['forbidden', 'geo_hierarchy_mismatch', 'geo_hierarchy_locked', 'geo_duplicate', 'localities_coordinates_bbox', 'localities_coordinates_sourced', 'localities_coordinates_pair'] as const;
export type GeoAdminError = (typeof GEO_ADMIN_ERRORS)[number] | 'invalid_data' | 'unknown';
export function geoAdminErrorCode(e: unknown): GeoAdminError {
  const err = e as { message?: string; code?: string } | null;
  const message = String(err?.message ?? e ?? '');
  if (err?.code === '23505' || /duplicate key/i.test(message)) return 'geo_duplicate';
  if (err?.code === '42501' || /row-level security/i.test(message)) return 'forbidden';
  const known = GEO_ADMIN_ERRORS.find((c) => message.includes(c));
  if (known) return known;
  if (/check constraint|foreign key|violates|invalid input/i.test(message)) return 'invalid_data';
  return 'unknown';
}

// --------------------------------------------------------------------------------------------
type Row = Record<string, unknown>;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export class SupabaseGeographyAdmin implements GeographyAdmin {
  private readonly repo: SupabaseGeographyRepository;
  constructor(private readonly client: SupabaseClient) {
    this.repo = new SupabaseGeographyRepository(client);
  }

  async tree(regionCode: RegionCode): Promise<GeographyTree> {
    const [d, l] = await Promise.all([
      this.client.from('departments').select('id, region_code, name_fr, name_en, source_id, sort_order').eq('region_code', regionCode).order('sort_order').order('name_fr'),
      this.client
        .from('localities')
        .select('id, kind, region_code, department_id, arrondissement_id, name_fr, name_en, latitude, longitude, coordinates_source_id, source_id')
        .eq('region_code', regionCode)
        .order('name_fr'),
    ]);
    if (d.error) throw d.error;
    if (l.error) throw l.error;
    const departments = (d.data as Row[]).map((r) => ({
      id: String(r.id), regionCode: r.region_code as RegionCode, nameFr: String(r.name_fr), nameEn: String(r.name_en), sourceId: (r.source_id as string) ?? null, sortOrder: Number(r.sort_order),
    }));
    let arrondissements: ArrondissementRecord[] = [];
    if (departments.length) {
      const a = await this.client
        .from('arrondissements')
        .select('id, department_id, name_fr, name_en, source_id, sort_order')
        .in('department_id', departments.map((x) => x.id))
        .order('sort_order')
        .order('name_fr');
      if (a.error) throw a.error;
      arrondissements = (a.data as Row[]).map((r) => ({
        id: String(r.id), departmentId: String(r.department_id), nameFr: String(r.name_fr), nameEn: String(r.name_en), sourceId: (r.source_id as string) ?? null, sortOrder: Number(r.sort_order),
      }));
    }
    const localities = (l.data as Row[]).map((r) => ({
      id: String(r.id), kind: r.kind as LocalityKind, regionCode: r.region_code as RegionCode, departmentId: (r.department_id as string) ?? null,
      arrondissementId: (r.arrondissement_id as string) ?? null, nameFr: String(r.name_fr), nameEn: String(r.name_en), latitude: num(r.latitude),
      longitude: num(r.longitude), coordinatesSourceId: (r.coordinates_source_id as string) ?? null, sourceId: (r.source_id as string) ?? null,
    }));
    return { departments, arrondissements, localities };
  }

  private async write(table: string, row: Row, id: string | null) {
    const q = id ? this.client.from(table).update(row).eq('id', id) : this.client.from(table).insert(row);
    const { data, error } = await q.select('id');
    if (error) throw error;
    // Écriture refusée par la RLS : aucune ligne renvoyée.
    if (!data?.length) throw new Error('forbidden');
  }
  saveDepartment(i: DepartmentInput, id: string | null) {
    return this.write('departments', { region_code: i.regionCode, name_fr: i.nameFr, name_en: i.nameEn, source_id: i.sourceId, sort_order: i.sortOrder }, id);
  }
  saveArrondissement(i: ArrondissementInput, id: string | null) {
    return this.write('arrondissements', { department_id: i.departmentId, name_fr: i.nameFr, name_en: i.nameEn, source_id: i.sourceId, sort_order: i.sortOrder }, id);
  }
  saveLocality(i: LocalityInput, id: string | null) {
    return this.write(
      'localities',
      {
        kind: i.kind, region_code: i.regionCode, department_id: i.departmentId, arrondissement_id: i.arrondissementId, name_fr: i.nameFr, name_en: i.nameEn,
        latitude: i.latitude, longitude: i.longitude, coordinates_source_id: i.coordinatesSourceId, source_id: i.sourceId,
      },
      id,
    );
  }
  sources() {
    return this.repo.listSources();
  }
}

