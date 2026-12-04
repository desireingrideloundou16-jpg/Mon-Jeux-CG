import { describe, expect, it } from 'vitest';
import { groupMainPath, mainPathIssues, photoPublicationIssues, type MainPathEntry } from './destinationAdmin';

const e = (slug: string, stage: number, sort_order = 0, status: MainPathEntry['status'] = 'published'): MainPathEntry => ({
  id: slug, slug, region_code: 'CE', name_fr: slug, name_en: slug, status, main_path_stage: stage, sort_order, coordinates_verified: true,
});

describe('parcours principal', () => {
  it('parcours cohérent : aucune alerte, plusieurs destinations par étape acceptées', () => {
    expect(mainPathIssues([e('a', 1), e('b', 1, 1), e('c', 2)])).toEqual([]);
    expect(mainPathIssues([])).toEqual([]);
  });

  it('étape manquante, étape sans destination publiée, ordre en double', () => {
    expect(mainPathIssues([e('a', 1), e('b', 3, 0, 'draft'), e('c', 3, 0, 'unpublished'), e('d', 3, 0, 'draft')])).toEqual([
      { kind: 'missing_stage', stage: 2 },
      { kind: 'no_published', stage: 3 },
      { kind: 'same_order', stage: 3, sortOrder: 0 },
    ]);
  });

  it('coordonnées non vérifiées : signalées (destination non jouable)', () => {
    expect(mainPathIssues([e('a', 1), { ...e('b', 1, 1, 'draft'), coordinates_verified: false }])).toEqual([{ kind: 'coordinates_unverified', stage: 1, slug: 'b' }]);
  });

  it('regroupement par étape, tri par ordre puis identifiant', () => {
    const g = groupMainPath([e('z', 2), e('b', 1, 5), e('a', 1, 5), e('c', 1, 1)]);
    expect(g.map((x) => [x.stage, x.items.map((i) => i.slug)])).toEqual([[1, ['c', 'a', 'b']], [2, ['z']]]);
  });
});

describe('photographies : téléversée ≠ publiable', () => {
  const blank = { altFr: null, altEn: null, credit: null, license: null, rightsVerified: false };
  it('liste ce qui manque', () => {
    expect(photoPublicationIssues(blank)).toEqual(['photo_rights_unverified', 'photo_alt_missing', 'photo_credit_missing', 'photo_license_missing']);
    expect(photoPublicationIssues({ ...blank, altFr: 'x', altEn: ' ', credit: 'c', license: 'l', rightsVerified: true })).toEqual(['photo_alt_missing']);
  });
  it('complète et vérifiée : publiable', () => {
    expect(photoPublicationIssues({ altFr: 'Texte', altEn: 'Text', credit: 'Crédit', license: 'CC BY 4.0', rightsVerified: true })).toEqual([]);
  });
});
