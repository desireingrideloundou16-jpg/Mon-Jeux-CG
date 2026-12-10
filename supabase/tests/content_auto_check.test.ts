import { beforeAll, describe, expect, it } from 'vitest';
import { checkBatch, evidenceFragments, htmlText, normalize } from '../../scripts/content/auto-check.mjs';
import { createTestDb, type TestDb } from './support/db';

/**
 * Contrôle automatique préalable à la mise en bêta « non relue » (scripts/content/auto-check.mjs) :
 * pages simulées, aucune requête réseau. Puis le rapport produit est accepté par la base (0033).
 */
const registry = {
  ok: { url: 'https://source.test/ok' },
  refuse: { url: 'https://source.test/refuse' },
  pdf: { url: 'https://source.test/doc.pdf' },
};
const pages: Record<string, { status: number; type: string; body: string }> = {
  'https://source.test/ok': {
    status: 200,
    type: 'text/html; charset=utf-8',
    body: '<html><script>var x="Le Cameroun en compte 99";</script><p>Le Cameroun en compte 10, placées chacune sous l&rsquo;autorité d&#8217;un Gouverneur&nbsp;de Région.</p><p>Date of Ratification: 07 December 1982</p></html>',
  },
  'https://source.test/refuse': { status: 403, type: 'text/html', body: 'Forbidden' },
  'https://source.test/doc.pdf': { status: 200, type: 'application/pdf', body: '%PDF' },
};
const calls: string[] = [];
const fakeFetch = (async (url: string) => {
  calls.push(url);
  const p = pages[url]!;
  return new Response(p.body, { status: p.status, headers: { 'content-type': p.type } });
}) as unknown as typeof fetch;

const item = (key: string, sources: string[], evidence: string, promptFr = `Question ${key} ?`) => ({
  key,
  promptFr,
  sources: sources.map((k) => ({ key: k, locator: 'p. 1' })),
  evidence,
});

describe('fonctions de comparaison', () => {
  it('normalisation : apostrophes, guillemets, espaces, casse', () => {
    expect(normalize('« L’autorité  d’un\nGouverneur »')).toBe("l'autorité d'un gouverneur");
  });
  it('citation découpée aux « … » et aux « ; », fragments trop courts ignorés', () => {
    expect(evidenceFragments('« … Diy-Gid-Biy, qui signifie « Ruine de la demeure du Chef » en langue mafa ».')).toEqual([
      'diy-gid-biy, qui signifie ruine de la demeure du chef en langue mafa',
    ]);
    expect(evidenceFragments('Date of Ratification: 07 December 1982 ; Dja (1987).')).toEqual(['date of ratification: 07 december 1982', 'dja (1987)']);
  });
  it('texte d’une page : scripts retirés, entités décodées', () => {
    expect(normalize(htmlText(pages['https://source.test/ok']!.body))).not.toContain('99');
    expect(normalize(htmlText(pages['https://source.test/ok']!.body))).toContain("sous l'autorité d'un gouverneur de région");
  });
});

describe('contrôle d’un lot', () => {
  let report: Awaited<ReturnType<typeof checkBatch>>;
  beforeAll(async () => {
    report = await checkBatch(
      registry,
      {
        batch: { key: 'lot-test' },
        items: [
          item('trouvee', ['ok'], '« Le Cameroun en compte 10, placées chacune sous l’autorité d’un Gouverneur de Région. »'),
          item('absente', ['ok'], '« Le Cameroun en compte 12 régions administratives. »'),
          item('refusee', ['refuse'], '« Le Cameroun en compte 10, placées chacune sous l’autorité »'),
          item('pdf', ['pdf', 'ok'], 'Date of Ratification: 07 December 1982'),
          item('sans-citation', ['ok'], ''),
        ],
      },
      fakeFetch,
      new Date('2026-12-10T12:00:00Z'),
    );
  });

  it('format du rapport et résultats', () => {
    expect(report).toMatchObject({ batch: 'lot-test', generated_at: '2026-12-10T12:00:00.000Z' });
    expect(report.tool).toContain('auto-check');
    expect(report.items.map((i) => [i.key, i.ok])).toEqual([
      ['trouvee', true],
      ['absente', false],
      ['refusee', false],
      ['pdf', false],
      ['sans-citation', false],
    ]);
    expect(report.items[1]!.problems[0]).toContain('evidence_not_found');
    expect(report.items[2]!.problems).toContain('http_error (https://source.test/refuse)');
    expect(report.items[3]!.problems).toEqual(['pdf_not_read (https://source.test/doc.pdf)']);
    expect(report.items[4]!.problems).toEqual(['no_evidence']);
  });

  it('chaque source n’est téléchargée qu’une fois', () => {
    expect(calls.filter((u) => u === 'https://source.test/ok')).toHaveLength(1);
  });

  it('le rapport est accepté par la base : seule la question réussie devient jouable', async () => {
    const t: TestDb = await createTestDb();
    const owner = await t.createUser('porteur.auto@example.test');
    await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, 'super_admin', 'active')`, [owner]);
    await t.db.query(`update public.app_settings set value = jsonb_set(value, '{beta_unreviewed_mode}', 'true') where key = 'editorial_rules'`);
    const src = (await t.as(owner, () => t.db.query<{ id: string }>(`insert into public.content_sources (kind, title) values ('book', 'Source') returning id`))).rows[0]!.id;
    for (const i of report.items) {
      const q = {
        format: 'mcq', difficulty: 'easy', category_key: 'geography', origin: 'ai_generated',
        prompt_fr: i.prompt_fr, prompt_en: `EN ${i.key}?`, explanation_fr: 'Explication.', explanation_en: 'Explanation.',
        fact_fr: 'Fait.', fact_en: 'Fact.',
        options: [1, 2, 3, 4].map((p) => ({ position: p, label_fr: `P${p}`, label_en: `O${p}`, is_correct: p === 1 })),
        sources: [{ source_id: src, locator: 'p. 1' }],
      };
      const d = (await t.as(owner, () => t.db.query<{ r: any }>('select public.admin_save_question($1, null) as r', [JSON.stringify(q)]))).rows[0]!.r;
      await t.db.query('update public.questions set content_key = $2 where id = $1', [d.question.id, i.key]);
    }
    const r = (await t.as(owner, () => t.db.query<{ r: any }>('select public.admin_beta_unreviewed_publish($1, false) as r', [JSON.stringify(report)]))).rows[0]!.r;
    expect(r.published).toBe(1);
    expect(r.items.filter((x: any) => x.ok).map((x: any) => x.key)).toEqual(['trouvee']);
    const rows = (await t.db.query<{ content_key: string; status: string }>(`select content_key, status from public.questions order by content_key`)).rows;
    expect(rows.filter((x) => x.status === 'published').map((x) => x.content_key)).toEqual(['trouvee']);
  }, 60_000);
});
