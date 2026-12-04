import {
  CHARACTER_IMAGE_TYPES,
  CHARACTER_LIMITS,
  canActivateCharacter,
  characterImagePath,
  roleAtLeast,
  validateCharacterInput,
  type AdminRole,
  type CharacterInput,
  type CharacterRecord,
} from '@jcc/shared';
import type { CharacterCatalog } from './catalog';

/**
 * ⚠️ MODE SIMULÉ — catalogue en mémoire, perdu au rechargement, AUCUNE sécurité réelle.
 * Imite les refus du serveur (rôle, validation, activation, dernier personnage actif) pour
 * vérifier l'interface. Les personnages fournis sont des EXEMPLES FICTIFS sans visuel :
 * aucune direction artistique n'est choisie ici.
 */
export class MockCharacterCatalog implements CharacterCatalog {
  private items: CharacterRecord[] = [1, 2].map((n) => ({
    key: `mock-avatar-${n}`,
    status: 'active',
    isStarter: true,
    nameFr: `Personnage fictif ${n}`,
    nameEn: `Placeholder character ${n}`,
    descriptionFr: 'Exemple du mode simulé, à remplacer.',
    descriptionEn: 'Simulated-mode example, to be replaced.',
    presentation: null,
    imagePath: `starters/mock-avatar-${n}/placeholder.png`,
    modelPath: null,
    sortOrder: n * 10,
    updatedAt: new Date(0).toISOString(),
  }));
  private readonly blobs = new Map<string, string>();
  /** Journal simulé (le vrai journal est la table audit_logs). */
  readonly audit: { action: string; key: string }[] = [];

  constructor(private readonly currentRole: () => AdminRole | null) {}

  async list() {
    if (!roleAtLeast(this.currentRole(), 'moderator')) return this.items.filter((c) => c.status === 'active').map((c) => ({ ...c }));
    return this.items.map((c) => ({ ...c }));
  }

  async create(input: CharacterInput) {
    this.assertAdmin();
    this.assertValid(input);
    const key = input.key.trim().toLowerCase();
    if (this.items.some((c) => c.key === key)) throw new Error('avatar_key_taken');
    const record: CharacterRecord = { ...this.fromInput(input), key, status: 'draft' };
    this.items.push(record);
    this.audit.push({ action: 'avatar.created', key });
    return { ...record };
  }

  async update(input: CharacterInput) {
    this.assertAdmin();
    const current = this.items.find((c) => c.key === input.key);
    if (!current) throw new Error('avatar_not_found');
    this.assertValid(input);
    const next = { ...this.fromInput(input), key: current.key, status: current.status };
    if (current.status === 'active' && !next.imagePath) throw new Error('avatar_incomplete');
    if (current.status === 'active' && current.isStarter && !next.isStarter) this.assertStarterRemains(current.key);
    Object.assign(current, next);
    this.audit.push({ action: 'avatar.updated', key: current.key });
    return { ...current };
  }

  async setStatus(key: string, status: 'active' | 'inactive') {
    this.assertAdmin();
    const current = this.items.find((c) => c.key === key);
    if (!current) throw new Error('avatar_not_found');
    if (current.status === status) return { ...current };
    if (status === 'active' && !canActivateCharacter(current)) throw new Error('avatar_incomplete');
    if (current.status === 'active' && current.isStarter) this.assertStarterRemains(key);
    current.status = status;
    this.audit.push({ action: 'avatar.status_changed', key });
    return { ...current };
  }

  async uploadImage(key: string, file: File) {
    this.assertAdmin();
    if (!(file.type in CHARACTER_IMAGE_TYPES)) throw new Error('image_type');
    if (file.size > CHARACTER_LIMITS.imageBytes) throw new Error('image_too_large');
    const path = characterImagePath(key, file.type, `portrait-${Date.now().toString(36)}`);
    if (!path) throw new Error('avatar_invalid_key');
    if (typeof URL.createObjectURL === 'function') this.blobs.set(path, URL.createObjectURL(file));
    return path;
  }

  visualUrl(path: string | null) {
    return path ? (this.blobs.get(path) ?? null) : null;
  }

  private assertAdmin() {
    if (!roleAtLeast(this.currentRole(), 'admin')) throw new Error('forbidden');
  }

  private assertValid(input: CharacterInput) {
    const issues = Object.values(validateCharacterInput(input));
    if (issues.length) throw new Error(issues[0]);
  }

  private assertStarterRemains(excludedKey: string) {
    if (!this.items.some((c) => c.key !== excludedKey && c.isStarter && c.status === 'active')) {
      throw new Error('avatar_last_active_starter');
    }
  }

  private fromInput(i: CharacterInput): Omit<CharacterRecord, 'key' | 'status'> {
    const t = (s: string) => s.trim() || null;
    return {
      isStarter: i.isStarter,
      nameFr: t(i.nameFr),
      nameEn: t(i.nameEn),
      descriptionFr: t(i.descriptionFr),
      descriptionEn: t(i.descriptionEn),
      presentation: i.presentation || null,
      imagePath: t(i.imagePath),
      modelPath: t(i.modelPath),
      sortOrder: i.sortOrder,
      updatedAt: new Date().toISOString(),
    };
  }
}
