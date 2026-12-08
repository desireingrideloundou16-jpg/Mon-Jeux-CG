import { MINIGAME_KEYS, roleAtLeast, type AdminRole } from '@jcc/shared';
import type { BadgeInput, CardInput, ChallengeInput, ChallengeRecord, CollectionInput, ExtrasAdmin, ExtrasStatus, TaggedMinigame, TaggedQuestion } from './admin';

const DEMO = /^\[(DÉMO|DEMO)\]/;

/** Mode simulé (développement) : mêmes refus principaux que la base, données en mémoire. */
export class MockExtrasAdmin implements ExtrasAdmin {
  private seq = 0;
  private readonly cols: CollectionInput[] = [];
  private readonly badgeList: BadgeInput[] = [];
  private readonly cardList: CardInput[] = [];
  private readonly challengeList: ChallengeRecord[] = [];
  private readonly tags = new Map<TaggedMinigame, Set<string>>();
  /** Questions simulées (aucun contenu réel). */
  readonly questionBank: TaggedQuestion[] = [
    { id: 'mock-q-1', promptFr: 'Question simulée publiée', status: 'published' },
    { id: 'mock-q-2', promptFr: 'Question simulée en brouillon', status: 'draft' },
  ];
  constructor(private readonly role: () => AdminRole | null) {}

  private need(min: AdminRole) {
    if (!roleAtLeast(this.role(), min)) throw Object.assign(new Error('forbidden'), { code: '42501' });
  }
  private demo(...texts: string[]) {
    if (texts.some((x) => DEMO.test(x))) throw Object.assign(new Error('demo_content_forbidden'), { code: '42501' });
  }
  async badges() {
    this.need('moderator');
    return structuredClone(this.badgeList);
  }
  async saveBadge(i: BadgeInput, isNew: boolean) {
    this.need('admin');
    this.demo(i.nameFr, i.nameEn);
    if (isNew && this.badgeList.some((b) => b.key === i.key)) throw Object.assign(new Error('duplicate key'), { code: '23505' });
    if (isNew) this.badgeList.push(structuredClone(i));
    else Object.assign(this.badgeList.find((b) => b.key === i.key)!, structuredClone(i));
  }
  async collections() {
    this.need('moderator');
    return structuredClone(this.cols);
  }
  async cards() {
    this.need('moderator');
    return structuredClone(this.cardList);
  }
  async saveCollection(i: CollectionInput, isNew: boolean) {
    this.need('admin');
    this.demo(i.titleFr, i.titleEn);
    if (isNew && this.cols.some((c) => c.key === i.key)) throw Object.assign(new Error('duplicate key'), { code: '23505' });
    if (isNew) this.cols.push(structuredClone(i));
    else Object.assign(this.cols.find((c) => c.key === i.key)!, structuredClone(i));
  }
  async saveCard(i: CardInput, isNew: boolean) {
    this.need('admin');
    this.demo(i.nameFr, i.nameEn);
    if (isNew && this.cardList.some((c) => c.key === i.key)) throw Object.assign(new Error('duplicate key'), { code: '23505' });
    if (isNew) this.cardList.push(structuredClone(i));
    else Object.assign(this.cardList.find((c) => c.key === i.key)!, structuredClone(i));
  }
  async challenges() {
    this.need('moderator');
    return structuredClone(this.challengeList);
  }
  async saveChallenge(i: ChallengeInput, id: string | null) {
    this.need('admin');
    this.demo(i.titleFr, i.titleEn);
    if (id) Object.assign(this.challengeList.find((c) => c.id === id)!, structuredClone(i));
    else this.challengeList.push({ ...structuredClone(i), id: `mock-challenge-${++this.seq}` });
  }
  async tagged(key: TaggedMinigame) {
    this.need('moderator');
    const ids = this.tags.get(key) ?? new Set();
    return this.questionBank.filter((q) => ids.has(q.id));
  }
  async searchQuestions(text: string) {
    this.need('moderator');
    return this.questionBank.filter((q) => q.promptFr.toLowerCase().includes(text.toLowerCase()));
  }
  async tag(key: TaggedMinigame, questionId: string) {
    this.need('admin');
    const s = this.tags.get(key) ?? new Set();
    if (s.has(questionId)) throw Object.assign(new Error('duplicate key'), { code: '23505' });
    s.add(questionId);
    this.tags.set(key, s);
  }
  async untag(key: TaggedMinigame, questionId: string) {
    this.need('admin');
    this.tags.get(key)?.delete(questionId);
  }
  async status(): Promise<ExtrasStatus> {
    this.need('moderator');
    // Mode simulé : réglages « en attente », comme une base fraîchement migrée.
    return {
      comebackEnabled: false,
      comeback: { inactive_days: null, xp: 0, coins: 0, items: {}, claim_days: 7 },
      comebackClaims: 0,
      adsEnabled: false,
      ads: { provider: null, daily_cap: null },
      minigames: Object.fromEntries(
        MINIGAME_KEYS.map((k) => [k, { questionCount: null, available: 0, tagged: this.tags.get(k as TaggedMinigame)?.size ?? 0, reward: { xp: 0, coins: 0 } }]),
      ) as ExtrasStatus['minigames'],
      collectionsClaimed: 0,
      collective: {},
    };
  }
  async uploadImage(collectionKey: string, file: File) {
    this.need('admin');
    return `collections/${collectionKey.replace(/_/g, '-')}/${file.name.toLowerCase().replace(/[^a-z0-9_.-]+/g, '-')}`;
  }
  async imageUrl(path: string) {
    return `mock://${path}`;
  }
  async options() {
    this.need('moderator');
    return {
      destinations: [{ value: 'mock-destination', label: 'Destination simulée' }],
      categories: [{ value: 'geography', label: 'Géographie' }, { value: 'history', label: 'Histoire' }],
      regions: [{ value: 'CE', label: 'Centre' }, { value: 'LT', label: 'Littoral' }],
    };
  }
}
