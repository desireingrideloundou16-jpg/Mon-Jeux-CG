import type { Plugin } from 'vite';
export function buildProblems(input: { mode: string; env: Record<string, string>; requireBackend: boolean; needsBackend: boolean }): string[];
export function buildGuard(options?: { needsBackend?: boolean }): Plugin;
