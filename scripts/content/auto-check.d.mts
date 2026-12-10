// Types minimaux du module scripts/content/auto-check.mjs.
export const TOOL: string;
export function normalize(text: string): string;
export function evidenceFragments(evidence: unknown): string[];
export function htmlText(html: string): string;
export function checkBatch(
  registry: Record<string, any>,
  b: any,
  fetchImpl?: typeof fetch,
  now?: Date,
): Promise<{ tool: string; generated_at: string; batch: string; items: { key: string; prompt_fr: string; ok: boolean; checks: any[]; problems: string[] }[] }>;
