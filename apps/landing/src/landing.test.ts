import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { gameUrl } from './main';
import { robotsTxt, seoTags, siteUrl, sitemapXml } from '../seo';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const pages = ['index.html', 'en/index.html', 'confidentialite.html', 'conditions.html', 'mentions-legales.html'];

describe('landing : contenu vérifiable', () => {
  it.each(['index.html', 'en/index.html'])('%s : sections attendues', (p) => {
    const html = read(p);
    for (const id of ['modes', 'regions', 'faq', 'contact']) expect(html, id).toContain(`id="${id}"`);
    expect((html.match(/<ul class="regions">([\s\S]*?)<\/ul>/)![1]!.match(/<li[\s>]/g) ?? []).length).toBe(10);
    for (const legal of ['conditions.html', 'confidentialite.html', 'mentions-legales.html']) expect(html).toContain(`/${legal}`);
  });

  it('aucune date de sortie, aucun lien de téléchargement ni fonctionnalité annoncée comme disponible', () => {
    for (const p of pages) {
      const html = read(p);
      expect(html, p).not.toMatch(/(play\.google\.com|apps\.apple\.com|App Store|disponible le|available on)/i);
      // Google Play n'apparaît que sous forme « bientôt » tant que l'application n'est pas publiée.
      for (const m of html.matchAll(/Google Play/g)) expect(html.slice(Math.max(0, m.index! - 60), m.index), p).toMatch(/(Bientôt sur|Coming soon to)<\/small> <b>$/);
      // Seule exception : la référence de la loi camerounaise sur les données personnelles.
      const sansLoi = html.replace(/(loi n°&nbsp;|Law No\. )2024\/017 (du 23&nbsp;décembre&nbsp;|of 23 December )2024/g, '');
      expect(sansLoi, p).not.toMatch(/\b20\d\d\b/);
    }
  });

  it('pages légales marquées comme projets à valider, rien d’inventé', () => {
    for (const p of ['confidentialite.html', 'conditions.html', 'mentions-legales.html']) {
      const html = read(p);
      expect(html, p).toContain('PROJET — à faire valider par un juriste');
      expect(html, p).toContain('[À COMPLÉTER');
      expect(html, p).toContain('id="en"');
    }
  });

  it.each(['index.html', 'en/index.html'])('%s : chaque photo affichée est hébergée sur le site et créditée', (p) => {
    const html = read(p);
    const used = html + read('src/styles.css');
    const photos = new Set([...used.matchAll(/\/photos\/([a-z]+)-\d+\.jpg/g)].map((m) => m[1]!));
    const credits = { lobe: 'Les_chutes_de_la_lob', moncameroun: 'Mount_Cameroon_from_douala', rhumsiki: 'Moody_sunrise_in_Rhumsiki', bafut: 'Bafut_Palace', adamaoua: 'Mont_Ngaound', yaounde: 'The_Star_Building', lobeke: 'Lob%C3%A9k%C3%A9_buffalo', wouri: 'Pont_Wouri_1', garoua: 'Marche_Garoua', bandjoun: 'Cour_du_Palais_de_Bandjoun' } as Record<string, string>;
    expect(photos.size).toBeGreaterThan(0);
    for (const photo of photos) {
      expect(credits[photo], photo).toBeDefined();
      expect(html, photo).toContain('https://commons.wikimedia.org/wiki/File:' + credits[photo]);
    }
    for (const photo of photos) expect(readFileSync(join(root, 'public/photos', photo + '-960.jpg')).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  });

  it('aucune ressource externe chargée (pas de suivi, pas de police distante)', () => {
    for (const p of pages) expect(read(p), p).not.toMatch(/<(script|link|img)[^>]+(src|href)="https?:/i);
  });

  it('bouton « Jouer » seulement avec une adresse https configurée', () => {
    expect(gameUrl(undefined)).toBeNull();
    expect(gameUrl('')).toBeNull();
    expect(gameUrl('http://jeu.example')).toBeNull();
    expect(gameUrl('javascript:alert(1)')).toBeNull();
    expect(gameUrl('https://jeu.example.org')).toBe('https://jeu.example.org');
  });
});

describe('landing : référencement (VITE_SITE_URL)', () => {
  const html = read('index.html');
  it('sans adresse définitive : non indexable, aucun domaine inventé', () => {
    const tags = seoTags(html, '/index.html', siteUrl(''));
    expect(tags).toContain('name="robots" content="noindex"');
    expect(tags).not.toContain('canonical');
    expect(tags).toContain('og:title');
    expect(robotsTxt(null)).toContain('Disallow: /');
  });
  it('avec une adresse https : canonique, versions FR/EN et sitemap', () => {
    const site = siteUrl('https://site.example.org/')!;
    expect(site).toBe('https://site.example.org');
    const tags = seoTags(read('en/index.html'), '/en/index.html', site);
    expect(tags).toContain('<link rel="canonical" href="https://site.example.org/en/" />');
    expect(tags).toContain('hreflang="fr" href="https://site.example.org/"');
    expect(tags).toContain('og:locale" content="en_GB"');
    expect(tags).not.toContain('noindex');
    expect(sitemapXml(site).match(/<loc>/g)).toHaveLength(5);
    expect(robotsTxt(site)).toContain('Sitemap: https://site.example.org/sitemap.xml');
  });
  it('adresse invalide refusée', () => {
    for (const bad of ['http://site.example.org', 'https://site.example.org/chemin', 'javascript:x']) expect(siteUrl(bad), bad).toBeNull();
  });
});
