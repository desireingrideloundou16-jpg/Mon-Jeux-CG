// Référencement de la landing, généré au build à partir de VITE_SITE_URL (adresse définitive du site).
// Tant que cette adresse n'est pas choisie : pages marquées « noindex », robots.txt fermé, pas de
// sitemap ni d'adresse canonique (aucun domaine n'est inventé).
import { loadEnv, type Plugin } from 'vite';

/** Pages publiées : fichier source → chemin public. */
export const PAGES: Record<string, string> = {
  '/index.html': '/',
  '/en/index.html': '/en/',
  '/confidentialite.html': '/confidentialite.html',
  '/conditions.html': '/conditions.html',
  '/mentions-legales.html': '/mentions-legales.html',
};

/** Adresse du site : https, sans chemin ni barre finale ; sinon null (site non indexable). */
export function siteUrl(raw: string | undefined): string | null {
  const v = raw?.trim().replace(/\/+$/, '') ?? '';
  return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(v) ? v : null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Balises <head> d'une page (Open Graph toujours ; canonique et langues seulement avec l'adresse du site). */
export function seoTags(html: string, file: string, site: string | null): string {
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '';
  const lang = html.match(/<html lang="([a-z]{2})"/)?.[1] ?? 'fr';
  const path = PAGES[file];
  const tags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:locale" content="${lang === 'en' ? 'en_GB' : 'fr_FR'}" />`,
  ];
  if (!site || !path) {
    tags.push(`<meta name="robots" content="noindex" />`);
    return tags.join('\n    ');
  }
  tags.push(`<link rel="canonical" href="${site}${path}" />`, `<meta property="og:url" content="${site}${path}" />`);
  if (path === '/' || path === '/en/') {
    tags.push(
      `<link rel="alternate" hreflang="fr" href="${site}/" />`,
      `<link rel="alternate" hreflang="en" href="${site}/en/" />`,
      `<link rel="alternate" hreflang="x-default" href="${site}/" />`,
    );
  }
  return tags.join('\n    ');
}

export function robotsTxt(site: string | null): string {
  return site ? `User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n` : `# Adresse définitive non choisie : site non indexable.\nUser-agent: *\nDisallow: /\n`;
}

export function sitemapXml(site: string): string {
  const urls = Object.values(PAGES).map((p) => `  <url><loc>${site}${p}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function seoPlugin(): Plugin {
  let site: string | null = null;
  return {
    name: 'jcc-landing-seo',
    configResolved(config) {
      const raw = { ...loadEnv(config.mode, config.envDir || config.root, 'VITE_'), ...process.env }.VITE_SITE_URL;
      site = siteUrl(raw);
      if (raw?.trim() && !site && config.command === 'build') throw new Error('VITE_SITE_URL doit être une adresse https sans chemin');
    },
    transformIndexHtml: {
      order: 'post',
      handler: (html, ctx) => html.replace('</head>', `    ${seoTags(html, ctx.path, site)}\n  </head>`),
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(site) });
      if (site) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(site) });
    },
  };
}
