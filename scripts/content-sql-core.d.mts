// Types minimaux du module pur content-sql-core.mjs (utilisé par scripts/content-sql.mjs et le backend local).
export const SECTIONS: readonly string[];
export function geojsonContains(geometry: unknown, lat: number, lng: number): boolean;
export function validateContent(fiche: unknown, boundary: unknown): string[];
export function buildContentSql(content: { fiche: unknown; boundary: unknown }): string;
export function validateQuestions(set: unknown, fiche: unknown): string[];
export function buildQuestionsSql(set: unknown, fiche: unknown): string;
export const DEMO_MARKERS: { slug: string; sourceTitle: RegExp; prompt: RegExp };
