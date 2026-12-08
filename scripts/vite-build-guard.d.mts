import type { Plugin } from 'vite';
export function buildProblems(input: {
  mode: string;
  env: Record<string, string>;
  requireBackend: boolean;
  needsBackend: boolean;
  sharedEnv?: Record<string, string>;
  otherEnv?: Record<string, string>;
}): string[];
export function buildGuard(options?: { needsBackend?: boolean }): Plugin;
