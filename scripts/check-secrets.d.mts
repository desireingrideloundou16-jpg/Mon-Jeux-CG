export const SECRET_PATTERNS: unknown[];
export function findSecrets(text: string): { line: number; kind: string }[];
export function exampleValueProblems(text: string): { line: number; name: string }[];
