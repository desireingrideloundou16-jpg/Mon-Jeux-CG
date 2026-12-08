export const BUILD_META: string;
export const AD_MARKERS: string[];
export function inlineBuild(html: string, read: (path: string) => string, options?: { meta?: string }): string;
export function buildMode(html: string): string | null;
export function singleFileProblems(html: string, context?: { files?: string[]; supabaseUrl?: string }): string[];
