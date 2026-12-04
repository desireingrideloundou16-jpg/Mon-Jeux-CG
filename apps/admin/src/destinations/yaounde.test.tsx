// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DESTINATION_SECTIONS, type SourceTopic } from '@jcc/shared';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { toDestination, type DestinationRow } from '../geography/repository';
import { LocaleContext } from '../i18n';
import type { DestinationDetail } from './admin';
import { DestinationEditor } from './DestinationEditor';
import { MockDestinationAdmin } from './mockAdmin';

/**
 * Affichage de la fiche RÉELLE de Yaoundé (content/destinations/yaounde.json) dans l'éditeur
 * du back-office, telle que la base la renvoie (même forme de ligne, même conversion).
 * Tests lancés depuis la racine du dépôt (npm test).
 * L'import en base est contrôlé par supabase/tests/yaounde_content.test.ts.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));
type Section = { fr: string | null; en: string | null; sources: string[] };
const fiche = JSON.parse(readFileSync(join(process.cwd(), 'content', 'destinations', 'yaounde.json'), 'utf8'));
const d = fiche.destination;
const sections: Record<string, Section> = d.sections;

const row = {
  id: 'yaounde-id', slug: d.slug, region_code: 'CE', locality_id: null, categories: d.categories,
  name_fr: d.nameFr, name_en: d.nameEn, summary_fr: d.summaryFr, summary_en: d.summaryEn,
  ...Object.fromEntries(DESTINATION_SECTIONS.flatMap((s) => [[`${s}_fr`, sections[s]!.fr], [`${s}_en`, sections[s]!.en]])),
  latitude: String(fiche.locality.latitude), longitude: String(fiche.locality.longitude), coordinates_source_id: 'src-hdx',
  coordinates_verified: false, status: 'draft', published_at: null, main_path_stage: null, sort_order: 0, on_map: true, updated_at: '2026-12-04T00:00:00Z',
} as DestinationRow;
const sourceIds = Object.keys(fiche.sources).map((k) => `src-${k}`);
const detail: DestinationDetail = {
  destination: toDestination(row),
  sources: [
    ...DESTINATION_SECTIONS.flatMap((s) => sections[s]!.sources.map((k) => ({ sourceId: `src-${k}`, topic: s as SourceTopic }))),
    { sourceId: 'src-hdx', topic: 'coordinates' },
  ],
  photos: [],
  usage: { questions: 0, published_questions: 0, discoveries: 0, completions: 0, attempts: 0 },
};
const refs = {
  units: { departments: [], arrondissements: [], localities: [] },
  sources: Object.entries(fiche.sources).map(([k, s]: [string, any]) => ({
    id: `src-${k}`, kind: s.kind, title: s.title, author: s.author ?? null, publisher: s.publisher ?? null,
    url: s.url, publishedOn: s.publishedOn ?? null, accessedOn: s.accessedOn ?? null,
  })),
  regionsWithBoundary: ['CE'],
};

describe('fiche Yaoundé dans le back-office', () => {
  let container: HTMLElement;
  let root: Root;
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    container = document.getElementById('root')!;
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  it('douze rubriques FR/EN affichées, brouillon, publication bloquée (coordonnées non vérifiées)', async () => {
    expect(sourceIds).toContain('src-hdx');
    const adapter = new MockAuthAdapter();
    await adapter.signIn('admin@example.invalid');
    adapter.setRole('admin');
    await act(async () =>
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <AuthProvider adapter={adapter}>
            <DestinationEditor admin={new MockDestinationAdmin(() => 'admin')} initial={detail} refs={refs as never}
              onChanged={() => {}} onClose={() => {}} onSourceCreated={() => {}} />
          </AuthProvider>
        </LocaleContext.Provider>,
      ),
    );
    await flush();
    const text = container.textContent ?? '';
    expect(container.querySelectorAll('section.rubrique')).toHaveLength(12);
    const values = [...container.querySelectorAll('section.rubrique textarea')].map((e) => (e as HTMLTextAreaElement).value);
    for (const s of DESTINATION_SECTIONS) {
      expect(values, s).toContain(sections[s]!.fr);
      expect(values, s).toContain(sections[s]!.en);
    }
    // Remplissage : aucune rubrique signalée vide ou incomplète.
    expect(container.querySelector('nav.section-nav')!.textContent).not.toMatch(/vide|FR seul|EN seul/i);
    expect(text).toContain('Contour de la région chargé');
    expect(text).toContain('À compléter avant publication');
    expect(text).toContain('Les coordonnées doivent être vérifiées avant publication.');
    const publish = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Publier') as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
  });
});
