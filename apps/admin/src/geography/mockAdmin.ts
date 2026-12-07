import { roleAtLeast, type AdminRole, type RegionCode } from '@jcc/shared';
import type { ArrondissementInput, ArrondissementRecord, DepartmentInput, DepartmentRecord, GeographyAdmin, GeographyTree, LocalityInput, LocalityRecord } from './admin';
import type { SourceRecord } from './repository';

/** Mode simulé (développement) : mêmes refus principaux que la base, données en mémoire. */
export class MockGeographyAdmin implements GeographyAdmin {
  private seq = 0;
  private readonly deps: DepartmentRecord[] = [];
  private readonly arrs: ArrondissementRecord[] = [];
  private readonly locs: LocalityRecord[] = [];
  constructor(
    private readonly role: () => AdminRole | null,
    private readonly sourceList: () => Promise<SourceRecord[]>,
  ) {}

  private need(min: AdminRole) {
    if (!roleAtLeast(this.role(), min)) throw new Error('forbidden');
  }
  async tree(regionCode: RegionCode): Promise<GeographyTree> {
    this.need('moderator');
    const departments = this.deps.filter((d) => d.regionCode === regionCode);
    const ids = new Set(departments.map((d) => d.id));
    return structuredClone({ departments, arrondissements: this.arrs.filter((a) => ids.has(a.departmentId)), localities: this.locs.filter((l) => l.regionCode === regionCode) });
  }
  private unique(list: { nameFr: string; id: string }[], name: string, id: string | null) {
    if (list.some((x) => x.id !== id && x.nameFr.toLowerCase() === name.toLowerCase())) throw new Error('duplicate key');
  }
  async saveDepartment(i: DepartmentInput, id: string | null) {
    this.need('admin');
    this.unique(this.deps.filter((d) => d.regionCode === i.regionCode), i.nameFr, id);
    if (id) {
      const d = this.deps.find((x) => x.id === id)!;
      if (d.regionCode !== i.regionCode) throw new Error('geo_hierarchy_locked');
      Object.assign(d, i);
    } else this.deps.push({ ...i, id: `mock-dep-${++this.seq}` });
  }
  async saveArrondissement(i: ArrondissementInput, id: string | null) {
    this.need('admin');
    if (!this.deps.some((d) => d.id === i.departmentId)) throw new Error('foreign key');
    this.unique(this.arrs.filter((a) => a.departmentId === i.departmentId), i.nameFr, id);
    if (id) {
      const a = this.arrs.find((x) => x.id === id)!;
      if (a.departmentId !== i.departmentId) throw new Error('geo_hierarchy_locked');
      Object.assign(a, i);
    } else this.arrs.push({ ...i, id: `mock-arr-${++this.seq}` });
  }
  async saveLocality(i: LocalityInput, id: string | null) {
    this.need('admin');
    const v = { ...i };
    if (v.arrondissementId) {
      const dep = this.arrs.find((a) => a.id === v.arrondissementId)?.departmentId ?? null;
      if (v.departmentId && v.departmentId !== dep) throw new Error('geo_hierarchy_mismatch');
      v.departmentId = dep;
    }
    if (v.departmentId && this.deps.find((d) => d.id === v.departmentId)?.regionCode !== v.regionCode) throw new Error('geo_hierarchy_mismatch');
    if ((v.latitude === null) !== (v.longitude === null)) throw new Error('localities_coordinates_pair');
    if (v.latitude !== null && !v.coordinatesSourceId) throw new Error('localities_coordinates_sourced');
    if (v.latitude !== null && !(v.latitude >= 1.5 && v.latitude <= 13.2 && v.longitude! >= 8.3 && v.longitude! <= 16.3)) throw new Error('localities_coordinates_bbox');
    if (id) {
      const l = this.locs.find((x) => x.id === id)!;
      if (l.regionCode !== v.regionCode) throw new Error('geo_hierarchy_locked');
      Object.assign(l, v);
    } else this.locs.push({ ...v, id: `mock-loc-${++this.seq}` });
  }
  sources() {
    return this.sourceList();
  }
}
