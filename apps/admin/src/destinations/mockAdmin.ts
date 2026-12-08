import {
  DESTINATION_PHOTO_TYPES,
  DESTINATION_SECTIONS,
  GEO_LIMITS,
  destinationPhotoPath,
  photoPublicationIssues,
  publicationIssues,
  requiresMapCoordinates,
  roleAtLeast,
  validateDestinationInput,
  type AdminRole,
  type ContentStatus,
  type DestinationInput,
  type DestinationListItem,
  type DestinationPhoto,
  type DestinationRecord,
  type DestinationSearch,
  type DestinationSection,
  type PhotoInput,
  type SourceKind,
  type SourceTopic,
} from '@jcc/shared';
import { toDestination, toDestinationWrite, type DestinationRow, type SourceRecord } from '../geography/repository';
import type { AdminUnits, DestinationAdmin } from './admin';

/**
 * ⚠️ MODE SIMULÉ — destinations en mémoire, perdues au rechargement, AUCUNE sécurité réelle.
 * Imite les refus du serveur (rôle, validation, publication, coordonnées, photos, brouillon)
 * pour vérifier l'interface. Les données fournies sont des EXEMPLES FICTIFS : aucune
 * destination, coordonnée ou donnée culturelle réelle n'est inventée ici.
 */
interface Stored {
  row: DestinationRow;
  created_at: string;
  sources: { sourceId: string; topic: SourceTopic }[];
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class MockDestinationAdmin implements DestinationAdmin {
  private readonly items = new Map<string, Stored>();
  private readonly photos = new Map<string, DestinationPhoto>();
  private readonly srcs: SourceRecord[] = [
    { id: 'mock-geo-source-1', kind: 'other', title: 'Source fictive du mode simulé (destinations)', author: null, publisher: null, url: null, publishedOn: null, accessedOn: null },
  ];
  private readonly unitData: AdminUnits = {
    departments: [{ id: 'mock-dep-1', regionCode: 'OU', nameFr: 'Département fictif', nameEn: 'Placeholder division' }],
    arrondissements: [{ id: 'mock-arr-1', departmentId: 'mock-dep-1', nameFr: 'Arrondissement fictif', nameEn: 'Placeholder subdivision' }],
    localities: [{ id: 'mock-loc-1', regionCode: 'OU', departmentId: 'mock-dep-1', arrondissementId: 'mock-arr-1', nameFr: 'Localité fictive', nameEn: 'Placeholder locality' }],
  };
  private readonly blobs = new Map<string, string>();
  /**
   * Régions dont le « contour » est chargé en mode simulé : contour FICTIF, uniquement pour
   * pouvoir essayer la cartographie (tout point dans l'emprise du pays y est accepté).
   */
  private readonly boundaryRegions = ['OU'];
  private seq = 0;
  /** Journal simulé (le vrai journal est la table audit_logs). */
  readonly audit: { action: string; id: string; details?: Record<string, unknown> }[] = [];

  constructor(private readonly currentRole: () => AdminRole | null, seed = true) {
    if (seed) {
      for (const n of [1, 2]) {
        const row = this.blankRow(`mock-destination-${n}`, `destination-fictive-${n}`);
        row.name_fr = `Destination fictive du mode simulé ${n}`;
        row.name_en = `Simulated-mode placeholder destination ${n}`;
        row.region_code = 'OU';
        row.categories = ['tourist_site'];
        row.main_path_stage = n === 1 ? 1 : null;
        this.items.set(row.id, { row, created_at: new Date(0).toISOString(), sources: [] });
      }
    }
  }

  // --- Lecture -------------------------------------------------------------------------------

  async search(f: DestinationSearch) {
    this.need('moderator');
    if (f.stage && !['none', 'any', 'map'].includes(f.stage) && !/^\d{1,3}$/.test(f.stage)) throw new Error('invalid_filter');
    const q = f.query?.trim().toLowerCase();
    const loc = (id: string | null) => this.unitData.localities.find((l) => l.id === id);
    const all = [...this.items.values()].filter(({ row: r }) => {
      const l = loc(r.locality_id);
      return (
        (!q || [r.slug, r.name_fr ?? '', r.name_en ?? ''].some((s) => s.toLowerCase().includes(q))) &&
        (!f.region || r.region_code === f.region) &&
        (!f.department || l?.departmentId === f.department) &&
        (!f.arrondissement || l?.arrondissementId === f.arrondissement) &&
        (!f.locality || r.locality_id === f.locality) &&
        (!f.category || r.categories.includes(f.category)) &&
        (!f.status || r.status === f.status) &&
        (!f.stage ||
          (f.stage === 'none' ? r.main_path_stage === null : f.stage === 'any' ? r.main_path_stage !== null : f.stage === 'map' ? r.on_map : r.main_path_stage === Number(f.stage)))
      );
    });
    all.sort(
      (a, b) =>
        a.row.region_code.localeCompare(b.row.region_code) ||
        (a.row.main_path_stage ?? 1e9) - (b.row.main_path_stage ?? 1e9) ||
        a.row.sort_order - b.row.sort_order ||
        a.row.slug.localeCompare(b.row.slug),
    );
    const limit = Math.min(Math.max(f.limit ?? 25, 1), 100);
    const offset = Math.max(f.offset ?? 0, 0);
    const items: DestinationListItem[] = all.slice(offset, offset + limit).map((s) => {
      const r = s.row;
      const l = loc(r.locality_id);
      const photos = [...this.photos.values()].filter((p) => p.destinationId === r.id);
      return {
        id: r.id, slug: r.slug, region_code: r.region_code, locality_id: r.locality_id,
        locality_name_fr: l?.nameFr ?? null, locality_name_en: l?.nameEn ?? null,
        department_id: l?.departmentId ?? null, arrondissement_id: l?.arrondissementId ?? null,
        categories: r.categories, name_fr: r.name_fr, name_en: r.name_en, status: r.status,
        main_path_stage: r.main_path_stage, sort_order: r.sort_order, on_map: r.on_map,
        has_coordinates: r.latitude !== null, coordinates_verified: r.coordinates_verified,
        source_count: s.sources.length, photo_count: photos.length, photo_unverified_count: photos.filter((p) => !p.rightsVerified).length,
        created_at: s.created_at, updated_at: r.updated_at, published_at: r.published_at,
      };
    });
    return { total: all.length, limit, offset, items: clone(items) };
  }

  async get(id: string) {
    this.need('moderator');
    const s = this.find(id);
    return clone({
      destination: toDestination(s.row),
      sources: s.sources,
      photos: [...this.photos.values()].filter((p) => p.destinationId === id).sort((a, b) => a.sortOrder - b.sortOrder),
      usage: { questions: 0, published_questions: 0, discoveries: 0, completions: 0, attempts: 0 },
    });
  }

  async mainPath() {
    this.need('moderator');
    return [...this.items.values()]
      .filter((s) => s.row.main_path_stage !== null)
      .map(({ row: r }) => ({
        id: r.id, slug: r.slug, region_code: r.region_code, name_fr: r.name_fr, name_en: r.name_en,
        status: r.status, main_path_stage: r.main_path_stage!, sort_order: r.sort_order,
        coordinates_verified: r.latitude !== null && r.coordinates_source_id !== null && r.coordinates_verified,
      }))
      .sort((a, b) => a.main_path_stage - b.main_path_stage || a.sort_order - b.sort_order || a.slug.localeCompare(b.slug));
  }

  async units() {
    return clone(this.unitData);
  }
  async regionsWithBoundary() {
    this.need('moderator');
    return [...this.boundaryRegions];
  }
  async sources() {
    this.need('moderator');
    return clone(this.srcs);
  }

  // --- Écriture ------------------------------------------------------------------------------

  async create(input: DestinationInput) {
    this.need('admin');
    const row = { ...this.blankRow(`mock-destination-${++this.seq + 100}`, ''), ...this.validated(input) } as DestinationRow;
    if ([...this.items.values()].some((s) => s.row.slug === row.slug)) throw new Error('slug_taken');
    this.items.set(row.id, { row, created_at: new Date().toISOString(), sources: [] });
    this.audit.push({ action: 'destinations.insert', id: row.id });
    return toDestination(row);
  }

  async update(id: string, input: DestinationInput) {
    this.need('admin');
    const s = this.find(id);
    const next = { ...s.row, ...this.validated(input) } as DestinationRow;
    if ([...this.items.values()].some((x) => x.row.id !== id && x.row.slug === next.slug)) throw new Error('slug_taken');
    if (next.status === 'published') this.assertPublishable(next, s.sources.length, s.row);
    const fields = Object.keys(next).filter((k) => JSON.stringify(next[k as keyof DestinationRow]) !== JSON.stringify(s.row[k as keyof DestinationRow])).sort();
    next.updated_at = new Date().toISOString();
    s.row = next;
    this.audit.push({ action: 'destinations.update', id, details: { fields } });
    return toDestination(next);
  }

  async setStatus(id: string, status: Exclude<ContentStatus, 'draft'>) {
    this.need('admin');
    const s = this.find(id);
    if ((status as ContentStatus) === 'draft') throw new Error('destination_invalid_status');
    if (status === 'published') this.assertPublishable({ ...s.row, status }, s.sources.length, s.row);
    const from = s.row.status;
    if (status === 'published' && from !== 'published') s.row.published_at = new Date().toISOString();
    s.row.status = status;
    s.row.updated_at = new Date().toISOString();
    this.audit.push({ action: 'destinations.update', id, details: { from, to: status } });
    return toDestination(s.row);
  }

  async deleteDraft(id: string) {
    this.need('admin');
    const s = this.find(id);
    if (s.row.status !== 'draft') throw new Error('forbidden');
    this.items.delete(id);
    for (const p of [...this.photos.values()]) if (p.destinationId === id) this.photos.delete(p.id);
    this.audit.push({ action: 'destinations.delete', id });
  }

  async setMainPath(id: string, stage: number | null, sortOrder: number) {
    this.need('admin');
    const s = this.find(id);
    if (stage !== null && (!Number.isInteger(stage) || stage < 1 || stage > GEO_LIMITS.mainPathStageMax)) throw new Error('destination_invalid_stage');
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > GEO_LIMITS.sortOrderMax) throw new Error('destination_invalid_sort_order');
    const next = { ...s.row, main_path_stage: stage, sort_order: sortOrder };
    this.assertMap(next, s.row);
    s.row = next;
    this.audit.push({ action: 'destinations.update', id, details: { fields: ['main_path_stage', 'sort_order'] } });
  }

  async createSource(input: { kind: SourceKind; title: string; url: string | null }) {
    this.need('admin');
    if (!input.title.trim()) throw new Error('check constraint');
    const s: SourceRecord = { id: `mock-geo-source-${++this.seq + 100}`, kind: input.kind, title: input.title.trim(), author: null, publisher: null, url: input.url, publishedOn: null, accessedOn: null };
    this.srcs.push(s);
    return clone(s);
  }

  async linkSource(destinationId: string, sourceId: string, topic: SourceTopic) {
    this.need('admin');
    const s = this.find(destinationId);
    if (s.sources.some((x) => x.sourceId === sourceId && x.topic === topic)) throw new Error('duplicate key');
    s.sources.push({ sourceId, topic });
    this.audit.push({ action: 'destination_sources.insert', id: `${destinationId}:${sourceId}:${topic}` });
  }

  async unlinkSource(destinationId: string, sourceId: string, topic: SourceTopic) {
    this.need('admin');
    const s = this.find(destinationId);
    const rest = s.sources.filter((x) => !(x.sourceId === sourceId && x.topic === topic));
    if (s.row.status === 'published' && rest.length === 0) throw new Error('destination_unsourced');
    s.sources = rest;
    this.audit.push({ action: 'destination_sources.delete', id: `${destinationId}:${sourceId}:${topic}` });
  }

  async addPhoto(destinationId: string, slug: string, file: File) {
    this.need('admin');
    this.find(destinationId);
    if (!(file.type in DESTINATION_PHOTO_TYPES)) throw new Error('image_type');
    if (file.size > GEO_LIMITS.photoBytes) throw new Error('image_too_large');
    const path = destinationPhotoPath(slug, file.type, `photo-${Date.now().toString(36)}${++this.seq}`);
    if (!path) throw new Error('destination_invalid_slug');
    if (typeof URL.createObjectURL === 'function') this.blobs.set(path, URL.createObjectURL(file));
    const photo: DestinationPhoto = {
      id: `mock-photo-${++this.seq}`, destinationId, storagePath: path, altFr: null, altEn: null, captionFr: null, captionEn: null,
      credit: null, license: null, sourceId: null, rightsVerified: false, isCover: false, status: 'draft', sortOrder: 0,
    };
    this.photos.set(photo.id, photo);
    this.audit.push({ action: 'destination_photos.insert', id: photo.id });
    return clone(photo);
  }

  async updatePhoto(id: string, input: PhotoInput) {
    this.need('admin');
    const p = this.findPhoto(id);
    const t = (s: string | null) => (s && s.trim() ? s.trim() : null);
    const next: DestinationPhoto = {
      ...p, altFr: t(input.altFr), altEn: t(input.altEn), captionFr: t(input.captionFr), captionEn: t(input.captionEn),
      credit: t(input.credit), license: t(input.license), sourceId: t(input.sourceId), rightsVerified: input.rightsVerified,
      isCover: input.isCover, sortOrder: input.sortOrder,
    };
    if (next.status === 'published' && photoPublicationIssues(next).length) throw new Error('destination_photos_publishable');
    if (next.isCover) for (const o of this.photos.values()) if (o.destinationId === p.destinationId && o.id !== id) o.isCover = false;
    this.photos.set(id, next);
    this.audit.push({ action: 'destination_photos.update', id });
    return clone(next);
  }

  async setPhotoStatus(id: string, status: Exclude<ContentStatus, 'draft'>) {
    this.need('admin');
    const p = this.findPhoto(id);
    if (status === 'published' && photoPublicationIssues(p).length) throw new Error('destination_photos_publishable');
    p.status = status;
    this.audit.push({ action: 'destination_photos.update', id, details: { to: status } });
    return clone(p);
  }

  async deletePhoto(id: string) {
    this.need('admin');
    const p = this.findPhoto(id);
    if (p.status === 'published') throw new Error('photo_published');
    this.photos.delete(id);
    this.audit.push({ action: 'destination_photos.delete', id });
  }

  async visualUrl(path: string | null) {
    return path ? (this.blobs.get(path) ?? null) : null;
  }

  // --- Interne -------------------------------------------------------------------------------

  private need(role: AdminRole) {
    if (!roleAtLeast(this.currentRole(), role)) throw new Error('forbidden');
  }

  private find(id: string) {
    const s = this.items.get(id);
    if (!s) throw new Error('destination_not_found');
    return s;
  }

  private findPhoto(id: string) {
    const p = this.photos.get(id);
    if (!p) throw new Error('destination_not_found');
    return p;
  }

  private validated(input: DestinationInput) {
    const issues = Object.values(validateDestinationInput(input));
    if (issues.length) throw new Error(issues[0]);
    const w = toDestinationWrite(input) as Partial<DestinationRow>;
    if (w.locality_id) {
      const l = this.unitData.localities.find((x) => x.id === w.locality_id);
      if (!l || l.regionCode !== w.region_code) throw new Error('geo_hierarchy_mismatch');
    }
    return w;
  }

  private assertPublishable(r: DestinationRow, sourceCount: number, prev: DestinationRow | null) {
    const d: Pick<DestinationRecord, 'name' | 'summary' | 'coordinates' | 'coordinatesVerified'> = toDestination(r);
    const issues = publicationIssues(d, sourceCount);
    if (issues.length) throw new Error(issues[0]);
    this.assertMap(r, prev);
  }

  /** Imite _destinations_publication_map : contrôlé si une ligne publiée change de carte, d'étape ou de coordonnées. */
  private assertMap(r: DestinationRow, prev: DestinationRow | null) {
    if (r.status !== 'published' || !requiresMapCoordinates({ onMap: r.on_map, mainPathStage: r.main_path_stage })) return;
    const keys = ['latitude', 'longitude', 'coordinates_source_id', 'coordinates_verified', 'on_map', 'main_path_stage', 'region_code', 'locality_id'] as const;
    if (prev && prev.status === 'published' && keys.every((k) => prev[k] === r[k])) return;
    if (r.latitude === null || r.coordinates_source_id === null || !r.coordinates_verified) throw new Error('destination_map_coordinates_required');
    if (!this.boundaryRegions.includes(r.region_code)) throw new Error('destination_region_boundary_missing');
  }

  private blankRow(id: string, slug: string): DestinationRow {
    return {
      id, slug, region_code: 'CE', locality_id: null, categories: [], latitude: null, longitude: null,
      coordinates_source_id: null, coordinates_verified: false, status: 'draft', published_at: null,
      main_path_stage: null, sort_order: 0, on_map: false, updated_at: new Date(0).toISOString(),
      name_fr: null, name_en: null, summary_fr: null, summary_en: null,
      ...(Object.fromEntries(DESTINATION_SECTIONS.flatMap((s) => [[`${s}_fr`, null], [`${s}_en`, null]])) as Pick<DestinationRow, `${DestinationSection}_${'fr' | 'en'}`>),
    };
  }
}
