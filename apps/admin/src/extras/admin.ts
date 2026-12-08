import type { SupabaseClient } from '@supabase/supabase-js';
import { PREVIEW_LINK_SECONDS } from '../useMediaUrl';
import type { CardRarity, CardType, CardUnlockKind, CollectiveMetric, MinigameKey } from '@jcc/shared';

/**
 * Collections de cartes, défis collectifs, questions des mini-jeux, état des récompenses de
 * retour et de la vie contre publicité (migrations 0018 et 0019).
 * Lecture : modérateur et plus. Écriture : administrateur et plus (RLS ; chaque changement
 * des catalogues est journalisé par la base). Aucune suppression des collections, cartes ou
 * défis depuis l'interface : ils se dépublient, ce qui conserve l'historique des joueurs.
 */
export const UNLOCK_KINDS: readonly CardUnlockKind[] = ['destination_completed', 'category_correct', 'level_reached', 'tournament_played', 'duel_won', 'reward_granted'];
export const BADGE_RARITIES = ['common', 'rare', 'epic', 'legendary'] as const;
export const COLLECTIVE_METRICS: readonly CollectiveMetric[] = ['correct_answers', 'attempts_played', 'destinations_completed'];
/** Mini-jeux dont les questions sont rattachées par l'équipe (les deux autres suivent le format). */
export const TAGGED_MINIGAMES = ['mystery_map', 'who_am_i', 'chronology', 'flags_symbols'] as const;
export type TaggedMinigame = (typeof TAGGED_MINIGAMES)[number];

export interface Reward {
  xp: number;
  coins: number;
  items: Record<string, number>;
}
/** Badge ou trophée (migration 0020) : obtenu par récompense serveur, jamais vendu. */
export interface BadgeInput {
  key: string;
  kind: 'badge' | 'trophy';
  rarity: (typeof BADGE_RARITIES)[number];
  nameFr: string;
  nameEn: string;
  descriptionFr: string | null;
  descriptionEn: string | null;
  isActive: boolean;
  sortOrder: number;
}
const BADGE_COLS = 'key, kind, rarity, name_fr, name_en, description_fr, description_en, is_active, sort_order';
const toBadge = (r: Record<string, unknown>): BadgeInput => ({
  key: String(r.key), kind: r.kind as BadgeInput['kind'], rarity: r.rarity as BadgeInput['rarity'],
  nameFr: String(r.name_fr), nameEn: String(r.name_en),
  descriptionFr: (r.description_fr as string | null) ?? null, descriptionEn: (r.description_en as string | null) ?? null,
  isActive: Boolean(r.is_active), sortOrder: Number(r.sort_order ?? 0),
});
const badgeRow = (i: BadgeInput) => ({
  key: i.key, kind: i.kind, rarity: i.rarity, name_fr: i.nameFr, name_en: i.nameEn,
  description_fr: i.descriptionFr, description_en: i.descriptionEn, is_active: i.isActive, sort_order: i.sortOrder,
});

export interface CollectionInput {
  key: string;
  titleFr: string;
  titleEn: string;
  descriptionFr: string | null;
  descriptionEn: string | null;
  reward: Reward;
  isPublished: boolean;
  sortOrder: number;
}
export interface CardInput {
  key: string;
  collectionKey: string;
  nameFr: string;
  nameEn: string;
  descriptionFr: string | null;
  descriptionEn: string | null;
  cardType: CardType | null;
  rarity: CardRarity;
  categoryKey: string | null;
  regionCode: string | null;
  unlockKind: CardUnlockKind;
  unlockRef: string | null;
  unlockCount: number;
  imagePath: string | null;
  imageRightsVerified: boolean;
  sortOrder: number;
}
export interface ChallengeInput {
  titleFr: string;
  titleEn: string;
  descriptionFr: string | null;
  descriptionEn: string | null;
  metric: CollectiveMetric;
  target: number;
  regionCode: string | null;
  minContribution: number;
  reward: Reward;
  startsAt: string;
  endsAt: string;
  isPublished: boolean;
}
export interface ChallengeRecord extends ChallengeInput {
  id: string;
}
export interface TaggedQuestion {
  id: string;
  promptFr: string;
  status: string;
}
export interface ExtrasStatus {
  comebackEnabled: boolean;
  comeback: Record<string, unknown> | null;
  comebackClaims: number;
  adsEnabled: boolean;
  ads: Record<string, unknown> | null;
  minigames: Record<MinigameKey, { questionCount: number | null; available: number; tagged: number; reward: { xp: number; coins: number } }>;
  collectionsClaimed: number;
  collective: Record<string, { total: number; claims: number }>;
}
export interface Option {
  value: string;
  label: string;
}

export interface ExtrasAdmin {
  badges(): Promise<BadgeInput[]>;
  saveBadge(input: BadgeInput, isNew: boolean): Promise<void>;
  collections(): Promise<CollectionInput[]>;
  cards(): Promise<CardInput[]>;
  saveCollection(input: CollectionInput, isNew: boolean): Promise<void>;
  saveCard(input: CardInput, isNew: boolean): Promise<void>;
  challenges(): Promise<ChallengeRecord[]>;
  saveChallenge(input: ChallengeInput, id: string | null): Promise<void>;
  tagged(key: TaggedMinigame): Promise<TaggedQuestion[]>;
  /** Questions (tous statuts) dont l'énoncé contient le texte : seules les publiées sont jouées. */
  searchQuestions(text: string): Promise<TaggedQuestion[]>;
  tag(key: TaggedMinigame, questionId: string): Promise<void>;
  untag(key: TaggedMinigame, questionId: string): Promise<void>;
  status(): Promise<ExtrasStatus>;
  /** Dépose un visuel de carte (compartiment « collections », administrateur) ; renvoie son chemin. */
  uploadImage(collectionKey: string, file: File): Promise<string>;
  /** URL publique d'un visuel (aperçu). */
  imageUrl(path: string): Promise<string | null>;
  /** Listes de choix : destinations, catégories, régions. */
  options(): Promise<{ destinations: Option[]; categories: Option[]; regions: Option[] }>;
}

export const EXTRAS_ADMIN_ERRORS = ['forbidden', 'demo_content_forbidden', 'invalid_reward', 'duplicate', 'invalid_data', 'unknown'] as const;
export type ExtrasAdminError = (typeof EXTRAS_ADMIN_ERRORS)[number];

export function extrasAdminErrorCode(e: unknown): ExtrasAdminError {
  const err = e as { code?: string; message?: string } | null;
  const msg = String(err?.message ?? e ?? '');
  if (msg.includes('demo_content_forbidden')) return 'demo_content_forbidden';
  if (msg.includes('invalid_reward')) return 'invalid_reward';
  if (err?.code === '23505' || /duplicate key/i.test(msg)) return 'duplicate';
  if (err?.code === '42501' || /row-level security|forbidden|permission denied/i.test(msg)) return 'forbidden';
  if (err?.code?.startsWith('23') || err?.code?.startsWith('22')) return 'invalid_data';
  return 'unknown';
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
const items = (r: Reward) => Object.fromEntries(Object.entries(r.items).filter(([, n]) => n > 0));

const COLLECTION_COLS = 'key, title_fr, title_en, description_fr, description_en, reward_xp, reward_coins, reward_items, is_published, sort_order';
const CARD_COLS =
  'key, collection_key, name_fr, name_en, description_fr, description_en, card_type, rarity, category_key, region_code, unlock_kind, unlock_ref, unlock_count, image_path, image_rights_verified, sort_order';
const CHALLENGE_COLS =
  'id, title_fr, title_en, description_fr, description_en, metric, target, region_code, min_contribution, reward_xp, reward_coins, reward_items, starts_at, ends_at, is_published';

export const toCollection = (r: Row): CollectionInput => ({
  key: String(r.key),
  titleFr: String(r.title_fr),
  titleEn: String(r.title_en),
  descriptionFr: str(r.description_fr),
  descriptionEn: str(r.description_en),
  reward: { xp: Number(r.reward_xp), coins: Number(r.reward_coins), items: (r.reward_items ?? {}) as Record<string, number> },
  isPublished: r.is_published === true,
  sortOrder: Number(r.sort_order ?? 0),
});
export const toCard = (r: Row): CardInput => ({
  key: String(r.key),
  collectionKey: String(r.collection_key),
  nameFr: String(r.name_fr),
  nameEn: String(r.name_en),
  descriptionFr: str(r.description_fr),
  descriptionEn: str(r.description_en),
  cardType: (r.card_type as CardType | null) ?? null,
  rarity: (r.rarity as CardRarity) ?? 'common',
  categoryKey: str(r.category_key),
  regionCode: str(r.region_code),
  unlockKind: r.unlock_kind as CardUnlockKind,
  unlockRef: str(r.unlock_ref),
  unlockCount: Number(r.unlock_count),
  imagePath: str(r.image_path),
  imageRightsVerified: r.image_rights_verified === true,
  sortOrder: Number(r.sort_order ?? 0),
});
export const toChallenge = (r: Row): ChallengeRecord => ({
  id: String(r.id),
  titleFr: String(r.title_fr),
  titleEn: String(r.title_en),
  descriptionFr: str(r.description_fr),
  descriptionEn: str(r.description_en),
  metric: r.metric as CollectiveMetric,
  target: Number(r.target),
  regionCode: str(r.region_code),
  minContribution: Number(r.min_contribution),
  reward: { xp: Number(r.reward_xp), coins: Number(r.reward_coins), items: (r.reward_items ?? {}) as Record<string, number> },
  startsAt: String(r.starts_at),
  endsAt: String(r.ends_at),
  isPublished: r.is_published === true,
});

const collectionRow = (i: CollectionInput) => ({
  key: i.key, title_fr: i.titleFr, title_en: i.titleEn, description_fr: i.descriptionFr, description_en: i.descriptionEn,
  reward_xp: i.reward.xp, reward_coins: i.reward.coins, reward_items: items(i.reward), is_published: i.isPublished, sort_order: i.sortOrder,
});
const cardRow = (i: CardInput) => ({
  key: i.key, collection_key: i.collectionKey, name_fr: i.nameFr, name_en: i.nameEn, description_fr: i.descriptionFr, description_en: i.descriptionEn,
  card_type: i.cardType, rarity: i.rarity, category_key: i.categoryKey, region_code: i.regionCode, unlock_kind: i.unlockKind,
  unlock_ref: i.unlockKind === 'destination_completed' || i.unlockKind === 'category_correct' ? i.unlockRef : null,
  unlock_count: i.unlockCount, image_path: i.imagePath, image_rights_verified: i.imageRightsVerified, sort_order: i.sortOrder,
});
const challengeRow = (i: ChallengeInput) => ({
  title_fr: i.titleFr, title_en: i.titleEn, description_fr: i.descriptionFr, description_en: i.descriptionEn, metric: i.metric, target: i.target,
  region_code: i.regionCode, min_contribution: i.minContribution, reward_xp: i.reward.xp, reward_coins: i.reward.coins, reward_items: items(i.reward),
  starts_at: i.startsAt, ends_at: i.endsAt, is_published: i.isPublished,
});

export class SupabaseExtrasAdmin implements ExtrasAdmin {
  constructor(private readonly client: SupabaseClient) {}

  private async rows(q: PromiseLike<{ data: unknown; error: unknown }>) {
    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []) as Row[];
  }
  /** RLS : une écriture refusée ne renvoie aucune ligne (et aucune erreur). */
  private async write(q: PromiseLike<{ data: unknown; error: unknown }>) {
    const data = await this.rows(q);
    if (!data.length) throw Object.assign(new Error('forbidden'), { code: '42501' });
  }

  async badges() {
    return (await this.rows(this.client.from('badges').select(BADGE_COLS).order('sort_order').order('key'))).map(toBadge);
  }
  saveBadge(i: BadgeInput, isNew: boolean) {
    const t = this.client.from('badges');
    return this.write(isNew ? t.insert(badgeRow(i)).select('key') : t.update(badgeRow(i)).eq('key', i.key).select('key'));
  }
  async collections() {
    return (await this.rows(this.client.from('collections').select(COLLECTION_COLS).order('sort_order').order('key'))).map(toCollection);
  }
  async cards() {
    return (await this.rows(this.client.from('collection_cards').select(CARD_COLS).order('sort_order').order('key'))).map(toCard);
  }
  saveCollection(i: CollectionInput, isNew: boolean) {
    const t = this.client.from('collections');
    return this.write(isNew ? t.insert(collectionRow(i)).select('key') : t.update(collectionRow(i)).eq('key', i.key).select('key'));
  }
  saveCard(i: CardInput, isNew: boolean) {
    const t = this.client.from('collection_cards');
    return this.write(isNew ? t.insert(cardRow(i)).select('key') : t.update(cardRow(i)).eq('key', i.key).select('key'));
  }
  async challenges() {
    return (await this.rows(this.client.from('collective_challenges').select(CHALLENGE_COLS).order('starts_at', { ascending: false }))).map(toChallenge);
  }
  saveChallenge(i: ChallengeInput, id: string | null) {
    const t = this.client.from('collective_challenges');
    return this.write(id ? t.update(challengeRow(i)).eq('id', id).select('id') : t.insert(challengeRow(i)).select('id'));
  }
  private async questions(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.rows(this.client.from('questions').select('id, prompt_fr, status').in('id', ids));
    return rows.map((r) => ({ id: String(r.id), promptFr: String(r.prompt_fr), status: String(r.status) }));
  }
  async tagged(key: TaggedMinigame) {
    const tags = await this.rows(this.client.from('minigame_questions').select('question_id').eq('minigame_key', key));
    return this.questions(tags.map((t) => String(t.question_id)));
  }
  async searchQuestions(text: string) {
    const rows = await this.rows(this.client.from('questions').select('id, prompt_fr, status').ilike('prompt_fr', `%${text}%`).limit(20));
    return rows.map((r) => ({ id: String(r.id), promptFr: String(r.prompt_fr), status: String(r.status) }));
  }
  tag(key: TaggedMinigame, questionId: string) {
    return this.write(this.client.from('minigame_questions').insert({ minigame_key: key, question_id: questionId }).select('question_id'));
  }
  untag(key: TaggedMinigame, questionId: string) {
    return this.write(this.client.from('minigame_questions').delete().eq('minigame_key', key).eq('question_id', questionId).select('question_id'));
  }
  async status(): Promise<ExtrasStatus> {
    const { data, error } = await this.client.rpc('admin_extras_status');
    if (error) throw error;
    const d = data as Row;
    const mg = (d.minigames ?? {}) as Record<string, Row>;
    return {
      comebackEnabled: d.comeback_enabled === true,
      comeback: (d.comeback as Record<string, unknown> | null) ?? null,
      comebackClaims: Number(d.comeback_claims ?? 0),
      adsEnabled: d.ads_enabled === true,
      ads: (d.ads as Record<string, unknown> | null) ?? null,
      minigames: Object.fromEntries(
        Object.entries(mg).map(([k, v]) => [
          k,
          {
            questionCount: typeof v.question_count === 'number' ? v.question_count : null,
            available: Number(v.available ?? 0),
            tagged: Number(v.tagged ?? 0),
            reward: (v.reward as { xp: number; coins: number }) ?? { xp: 0, coins: 0 },
          },
        ]),
      ) as ExtrasStatus['minigames'],
      collectionsClaimed: Number(d.collections_claimed ?? 0),
      collective: (d.collective ?? {}) as ExtrasStatus['collective'],
    };
  }
  async uploadImage(collectionKey: string, file: File) {
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg' : 'webp';
    const name = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'visuel';
    const path = `collections/${collectionKey.replace(/_/g, '-').slice(0, 40)}/${name}.${ext}`;
    const { error } = await this.client.storage.from('collections').upload(path, file, { upsert: true, contentType: file.type });
    if (error) throw error;
    return path;
  }
  async imageUrl(path: string) {
    // Compartiment privé (0027) : lien temporaire, lisible par l'équipe éditoriale.
    const { data, error } = await this.client.storage.from('collections').createSignedUrl(path, PREVIEW_LINK_SECONDS);
    return error ? null : data.signedUrl;
  }
  async options() {
    const [dest, cats, regions] = await Promise.all([
      this.rows(this.client.from('destinations').select('id, name_fr').order('name_fr')),
      this.rows(this.client.from('quiz_categories').select('key, name_fr').order('sort_order')),
      this.rows(this.client.from('regions').select('code, name_fr').order('name_fr')),
    ]);
    return {
      destinations: dest.map((r) => ({ value: String(r.id), label: String(r.name_fr) })),
      categories: cats.map((r) => ({ value: String(r.key), label: String(r.name_fr) })),
      regions: regions.map((r) => ({ value: String(r.code), label: String(r.name_fr) })),
    };
  }
}
