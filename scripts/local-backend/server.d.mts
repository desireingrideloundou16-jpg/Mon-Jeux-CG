import type { PGlite } from '@electric-sql/pglite';

export declare const DEFAULT_PORT: number;
export declare const LOCAL_PUBLISHABLE_KEY: string;

export interface LocalBackend {
  url: string;
  db: PGlite;
  boot: { created: boolean; applied: string[] };
  close(): Promise<void>;
}

/** dataDir null : base en mémoire (tests). port 0 : port libre choisi par le système. */
export declare function startLocalBackend(options?: {
  dataDir?: string | null;
  port?: number;
  host?: string;
  log?: (...args: unknown[]) => void;
}): Promise<LocalBackend>;
