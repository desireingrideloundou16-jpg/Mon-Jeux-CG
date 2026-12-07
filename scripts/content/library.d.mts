// Types minimaux du module pur scripts/content/library.mjs.
export type Library = { registry: Record<string, any>; catalog: { destinations: any[]; target: number }; batches: any[]; problems: string[] };
export function loadLibrary(root: string): Library;
export function validateLibrary(lib: Omit<Library, 'problems'>): string[];
export function catalogSql(lib: Pick<Library, 'registry' | 'catalog'>): string;
export function batchPayload(registry: Record<string, any>, b: any): { batch: Record<string, any>; items: any[] };
