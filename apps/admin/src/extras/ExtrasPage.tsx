import { useCallback, useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { CARD_RARITIES, CARD_TYPES, MINIGAME_KEYS, roleAtLeast, type CardRarity, type CardType, type CardUnlockKind, type CollectiveMetric } from '@jcc/shared';
import { useAuth } from '../auth/AuthContext';
import { useMediaUrl } from '../useMediaUrl';
import { LocaleContext, useT, type AdminMessageKey } from '../i18n';
import {
  BADGE_RARITIES,
  COLLECTIVE_METRICS,
  TAGGED_MINIGAMES,
  UNLOCK_KINDS,
  extrasAdminErrorCode,
  type BadgeInput,
  type CardInput,
  type ChallengeRecord,
  type CollectionInput,
  type ExtrasStatus,
  type Option,
  type Reward,
  type TaggedMinigame,
  type TaggedQuestion,
} from './admin';

type Tab = 'collections' | 'challenges' | 'minigames' | 'badges' | 'status';
const ITEMS = ['fifty_fifty', 'hint'] as const;
const KEY_RE = /^[a-z][a-z0-9_]{1,39}$/;
const isInt = (s: string, min: number, max: number) => /^\d+$/.test(s.trim()) && Number(s) >= min && Number(s) <= max;
const opt = (s: string) => (s.trim() ? s.trim() : null);

function toLocalInput(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

interface RewardDraft {
  xp: string;
  coins: string;
  fifty_fifty: string;
  hint: string;
}
const rewardDraft = (r?: Reward): RewardDraft => ({
  xp: String(r?.xp ?? 0),
  coins: String(r?.coins ?? 0),
  fifty_fifty: String(r?.items.fifty_fifty ?? 0),
  hint: String(r?.items.hint ?? 0),
});
const rewardOk = (r: RewardDraft) => isInt(r.xp, 0, 100000) && isInt(r.coins, 0, 100000) && isInt(r.fifty_fifty, 0, 1000) && isInt(r.hint, 0, 1000);
const toReward = (r: RewardDraft): Reward => ({ xp: Number(r.xp), coins: Number(r.coins), items: { fifty_fifty: Number(r.fifty_fifty), hint: Number(r.hint) } });

type ColDraft = Record<'key' | 'titleFr' | 'titleEn' | 'descriptionFr' | 'descriptionEn' | 'sortOrder', string> & { isNew: boolean; isPublished: boolean; reward: RewardDraft };
type CardDraft = Record<'key' | 'collectionKey' | 'nameFr' | 'nameEn' | 'descriptionFr' | 'descriptionEn' | 'categoryKey' | 'regionCode' | 'unlockRef' | 'unlockCount' | 'imagePath' | 'sortOrder', string> & {
  isNew: boolean;
  cardType: CardType | '';
  rarity: CardRarity;
  unlockKind: CardUnlockKind;
  imageRightsVerified: boolean;
};
type BadgeDraft = Record<'key' | 'nameFr' | 'nameEn' | 'descriptionFr' | 'descriptionEn' | 'sortOrder', string> & {
  isNew: boolean;
  kind: BadgeInput['kind'];
  rarity: BadgeInput['rarity'];
  isActive: boolean;
};
type ChDraft = Record<'titleFr' | 'titleEn' | 'descriptionFr' | 'descriptionEn' | 'target' | 'regionCode' | 'minContribution' | 'startsAt' | 'endsAt', string> & {
  id: string | null;
  metric: CollectiveMetric;
  isPublished: boolean;
  reward: RewardDraft;
};

/**
 * Section « Collections et défis » : collections de cartes, défis collectifs, questions des
 * mini-jeux, état des récompenses de retour et de la vie contre publicité (lecture seule).
 * Modérateur : consultation. Administrateur : création et modification. Tout est créé non
 * publié ; rien ne se supprime (un élément se dépublie), sauf le rattachement d'une question
 * à un mini-jeu.
 */
export function ExtrasPage() {
  const t = useT();
  const tf = (key: AdminMessageKey, p: Record<string, string | number>) => t(key).replace(/\{(\w+)\}/g, (m, n: string) => (n in p ? String(p[n]) : m));
  const { locale } = useContext(LocaleContext);
  const { adapter, session } = useAuth();
  const api = adapter.extras;
  const canEdit = roleAtLeast(session?.role ?? null, 'admin');
  const [tab, setTab] = useState<Tab>('collections');
  const [cols, setCols] = useState<CollectionInput[]>([]);
  const [cards, setCards] = useState<CardInput[]>([]);
  const [challenges, setChallenges] = useState<ChallengeRecord[]>([]);
  const [status, setStatus] = useState<ExtrasStatus | null>(null);
  const [options, setOptions] = useState<{ destinations: Option[]; categories: Option[]; regions: Option[] }>({ destinations: [], categories: [], regions: [] });
  const [colDraft, setColDraft] = useState<ColDraft | null>(null);
  const [cardDraft, setCardDraft] = useState<CardDraft | null>(null);
  const cardImageUrl = useCallback((p: string) => api.imageUrl(p), [api]);
  const cardImage = useMediaUrl(cardImageUrl, cardDraft?.imagePath || null);
  const [chDraft, setChDraft] = useState<ChDraft | null>(null);
  const [badges, setBadges] = useState<BadgeInput[]>([]);
  const [badgeDraft, setBadgeDraft] = useState<BadgeDraft | null>(null);
  const [mg, setMg] = useState<TaggedMinigame>('mystery_map');
  const [tagged, setTagged] = useState<TaggedQuestion[]>([]);
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<TaggedQuestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminMessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [a, b, c, d] = await Promise.all([api.collections(), api.cards(), api.challenges(), api.badges()]);
      setCols(a);
      setCards(b);
      setChallenges(c);
      setBadges(d);
    } catch (e) {
      setError(extrasAdminErrorCode(e));
    }
    api.status().then(setStatus, () => setStatus(null));
  }, [api]);
  useEffect(() => {
    void load();
    api.options().then(setOptions, () => undefined);
  }, [api, load]);
  useEffect(() => {
    if (tab === 'minigames') api.tagged(mg).then(setTagged, (e) => setError(extrasAdminErrorCode(e)));
  }, [api, tab, mg]);

  const run = async (fn: () => Promise<void>, ok: AdminMessageKey) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(ok);
      await load();
      return true;
    } catch (e) {
      setError(extrasAdminErrorCode(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const itemName = (k: string) => (k === 'fifty_fifty' || k === 'hint' ? t(`missions.item.${k}`) : k);
  const rewardText = (r: Reward) => {
    const parts: string[] = [];
    if (r.xp) parts.push(`${r.xp} XP`);
    if (r.coins) parts.push(`${r.coins} Quiz Coins`);
    for (const [k, n] of Object.entries(r.items)) if (n > 0) parts.push(`${n} × ${itemName(k)}`);
    return parts.length ? parts.join(', ') : t('missions.reward.none');
  };
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
  const label = (list: Option[], v: string | null) => (v ? (list.find((o) => o.value === v)?.label ?? v) : '—');

  const field = (text: string, input: ReactNode) => (
    <label>
      {text}
      {input}
    </label>
  );
  const rewardFields = (r: RewardDraft, set: (r: RewardDraft) => void) => (
    <>
      {field(t('missions.field.xp'), <input inputMode="numeric" value={r.xp} onChange={(e) => set({ ...r, xp: e.target.value })} />)}
      {field(t('missions.field.coins'), <input inputMode="numeric" value={r.coins} onChange={(e) => set({ ...r, coins: e.target.value })} />)}
      {ITEMS.map((k) => (
        <label key={k}>
          {tf('missions.field.item', { name: itemName(k) })}
          <input inputMode="numeric" value={r[k]} onChange={(e) => set({ ...r, [k]: e.target.value })} />
        </label>
      ))}
    </>
  );
  const errorLine = error && <p className="form-error" role="alert">{t(`extras.error.${error}` as AdminMessageKey)}</p>;
  const actions = (cancel: () => void, disabled: boolean) => (
    <div className="actions">
      <button type="submit" disabled={busy || disabled}>{t('missions.save')}</button>
      <button type="button" className="secondary" onClick={cancel}>{t('missions.cancel')}</button>
    </div>
  );

  // --- Collections et cartes ------------------------------------------------------------------
  const colIssues = (d: ColDraft) => {
    const p: AdminMessageKey[] = [];
    if (!KEY_RE.test(d.key)) p.push('extras.check.key');
    if (!d.titleFr.trim() || !d.titleEn.trim()) p.push('missions.check.titles');
    if (!rewardOk(d.reward)) p.push('missions.check.amounts');
    if (!isInt(d.sortOrder, 0, 100000)) p.push('extras.check.sort');
    return p;
  };
  const cardIssues = (d: CardDraft) => {
    const p: AdminMessageKey[] = [];
    if (!KEY_RE.test(d.key)) p.push('extras.check.key');
    if (!d.nameFr.trim() || !d.nameEn.trim()) p.push('extras.check.names');
    if (!isInt(d.unlockCount, 1, 100000)) p.push('extras.check.count');
    if ((d.unlockKind === 'destination_completed' || d.unlockKind === 'category_correct') && !d.unlockRef) p.push('extras.check.ref');
    if (d.imagePath && !/^collections\/[a-z0-9_-]{1,40}\/[a-z0-9_-]{1,64}\.(webp|jpg|png)$/.test(d.imagePath)) p.push('extras.check.image');
    if (!isInt(d.sortOrder, 0, 100000)) p.push('extras.check.sort');
    return p;
  };
  async function submitCol(e: FormEvent) {
    e.preventDefault();
    const d = colDraft;
    if (!d || colIssues(d).length) return;
    const input: CollectionInput = {
      key: d.key, titleFr: d.titleFr.trim(), titleEn: d.titleEn.trim(), descriptionFr: opt(d.descriptionFr), descriptionEn: opt(d.descriptionEn),
      reward: toReward(d.reward), isPublished: d.isPublished, sortOrder: Number(d.sortOrder),
    };
    if (await run(() => api.saveCollection(input, d.isNew), 'extras.saved')) setColDraft(null);
  }
  async function submitCard(e: FormEvent) {
    e.preventDefault();
    const d = cardDraft;
    if (!d || cardIssues(d).length) return;
    const input: CardInput = {
      key: d.key, collectionKey: d.collectionKey, nameFr: d.nameFr.trim(), nameEn: d.nameEn.trim(), descriptionFr: opt(d.descriptionFr), descriptionEn: opt(d.descriptionEn),
      cardType: d.cardType || null, rarity: d.rarity, categoryKey: d.categoryKey || null, regionCode: d.regionCode || null, unlockKind: d.unlockKind,
      unlockRef: d.unlockRef || null, unlockCount: Number(d.unlockCount), imagePath: opt(d.imagePath), imageRightsVerified: d.imageRightsVerified && !!opt(d.imagePath),
      sortOrder: Number(d.sortOrder),
    };
    if (await run(() => api.saveCard(input, d.isNew), 'extras.saved')) setCardDraft(null);
  }
  async function upload(file: File | undefined) {
    if (!file || !cardDraft) return;
    setBusy(true);
    setError(null);
    try {
      const path = await api.uploadImage(cardDraft.collectionKey, file);
      // Nouveau visuel : droits à vérifier par une personne avant affichage aux joueurs.
      setCardDraft((d) => (d ? { ...d, imagePath: path, imageRightsVerified: false } : d));
    } catch (e) {
      setError(extrasAdminErrorCode(e));
    } finally {
      setBusy(false);
    }
  }
  const newCard = (collectionKey: string): CardDraft => ({
    isNew: true, key: '', collectionKey, nameFr: '', nameEn: '', descriptionFr: '', descriptionEn: '', cardType: '', rarity: 'common', categoryKey: '',
    regionCode: '', unlockKind: 'level_reached', unlockRef: '', unlockCount: '1', imagePath: '', imageRightsVerified: false, sortOrder: '0',
  });
  const editCard = (c: CardInput): CardDraft => ({
    isNew: false, key: c.key, collectionKey: c.collectionKey, nameFr: c.nameFr, nameEn: c.nameEn, descriptionFr: c.descriptionFr ?? '', descriptionEn: c.descriptionEn ?? '',
    cardType: c.cardType ?? '', rarity: c.rarity, categoryKey: c.categoryKey ?? '', regionCode: c.regionCode ?? '', unlockKind: c.unlockKind, unlockRef: c.unlockRef ?? '',
    unlockCount: String(c.unlockCount), imagePath: c.imagePath ?? '', imageRightsVerified: c.imageRightsVerified, sortOrder: String(c.sortOrder),
  });
  const unlockText = (c: CardInput) => {
    const ref = c.unlockKind === 'destination_completed' ? label(options.destinations, c.unlockRef) : c.unlockKind === 'category_correct' ? label(options.categories, c.unlockRef) : '';
    return tf(`extras.unlock.${c.unlockKind}` as AdminMessageKey, { n: c.unlockCount, name: ref });
  };

  const collectionsTab = (
    <>
      <p className="muted">{t('extras.collections.intro')}</p>
      {canEdit && (
        <button type="button" onClick={() => { setError(null); setNotice(null); setCardDraft(null); setColDraft({ isNew: true, key: '', titleFr: '', titleEn: '', descriptionFr: '', descriptionEn: '', sortOrder: '0', isPublished: false, reward: rewardDraft() }); }}>
          {t('extras.collections.add')}
        </button>
      )}
      {!cols.length && <p className="muted">{t('extras.collections.empty')}</p>}
      {cols.map((c) => {
        const list = cards.filter((x) => x.collectionKey === c.key);
        return (
          <section key={c.key} className="card" aria-labelledby={`col-${c.key}`}>
            <div className="title-row">
              <h2 id={`col-${c.key}`}>{locale === 'fr' ? c.titleFr : c.titleEn} <span className="muted">({c.key})</span></h2>
              {canEdit && (
                <span>
                  <button type="button" className="link" onClick={() => { setCardDraft(null); setColDraft({ isNew: false, key: c.key, titleFr: c.titleFr, titleEn: c.titleEn, descriptionFr: c.descriptionFr ?? '', descriptionEn: c.descriptionEn ?? '', sortOrder: String(c.sortOrder), isPublished: c.isPublished, reward: rewardDraft(c.reward) }); }}>
                    {t('missions.edit')}
                  </button>{' '}
                  <button type="button" className="link" onClick={() => { setColDraft(null); setCardDraft(newCard(c.key)); }}>{t('extras.cards.add')}</button>
                </span>
              )}
            </div>
            <p className="muted">
              {t(c.isPublished ? 'extras.published' : 'extras.unpublished')} · {tf('extras.collections.reward', { reward: rewardText(c.reward) })}
            </p>
            <div className="table-scroll"><table className="table">
              <thead>
                <tr>
                  <th>{t('extras.cards.col.name')}</th>
                  <th>{t('extras.cards.col.type')}</th>
                  <th>{t('extras.cards.col.rarity')}</th>
                  <th>{t('extras.cards.col.unlock')}</th>
                  <th>{t('extras.cards.col.image')}</th>
                  <th>{t('missions.col.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((x) => (
                  <tr key={x.key}>
                    <td>{locale === 'fr' ? x.nameFr : x.nameEn}</td>
                    <td>{t(x.cardType ? (`extras.type.${x.cardType}` as AdminMessageKey) : 'extras.type.none')}</td>
                    <td>{t(`extras.rarity.${x.rarity}`)}</td>
                    <td>{unlockText(x)}</td>
                    <td>{x.imagePath ? t(x.imageRightsVerified ? 'extras.image.verified' : 'extras.image.pending') : '—'}</td>
                    <td>{canEdit && <button type="button" className="link" onClick={() => { setColDraft(null); setCardDraft(editCard(x)); }}>{t('missions.edit')}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            {!list.length && <p className="muted">{t('extras.cards.empty')}</p>}
          </section>
        );
      })}
      {colDraft && (
        <form onSubmit={submitCol} className="card form-grid" aria-label={t(colDraft.isNew ? 'extras.collections.create' : 'extras.collections.edit')}>
          <h2>{t(colDraft.isNew ? 'extras.collections.create' : 'extras.collections.edit')}</h2>
          {field(t('extras.field.key'), <input value={colDraft.key} disabled={!colDraft.isNew} onChange={(e) => setColDraft({ ...colDraft, key: e.target.value })} />)}
          {field(t('missions.field.titleFr'), <input value={colDraft.titleFr} maxLength={120} onChange={(e) => setColDraft({ ...colDraft, titleFr: e.target.value })} />)}
          {field(t('missions.field.titleEn'), <input value={colDraft.titleEn} maxLength={120} onChange={(e) => setColDraft({ ...colDraft, titleEn: e.target.value })} />)}
          {field(t('extras.field.descriptionFr'), <textarea value={colDraft.descriptionFr} maxLength={500} onChange={(e) => setColDraft({ ...colDraft, descriptionFr: e.target.value })} />)}
          {field(t('extras.field.descriptionEn'), <textarea value={colDraft.descriptionEn} maxLength={500} onChange={(e) => setColDraft({ ...colDraft, descriptionEn: e.target.value })} />)}
          {rewardFields(colDraft.reward, (reward) => setColDraft({ ...colDraft, reward }))}
          {field(t('extras.field.sort'), <input inputMode="numeric" value={colDraft.sortOrder} onChange={(e) => setColDraft({ ...colDraft, sortOrder: e.target.value })} />)}
          <label className="checkbox">
            <input type="checkbox" checked={colDraft.isPublished} onChange={(e) => setColDraft({ ...colDraft, isPublished: e.target.checked })} />
            {t('extras.field.published')}
          </label>
          {colIssues(colDraft).length > 0 && <ul className="checklist">{colIssues(colDraft).map((i) => <li key={i}>{t(i)}</li>)}</ul>}
          {errorLine}
          {actions(() => setColDraft(null), colIssues(colDraft).length > 0)}
        </form>
      )}
      {cardDraft && (
        <form onSubmit={submitCard} className="card form-grid" aria-label={t(cardDraft.isNew ? 'extras.cards.create' : 'extras.cards.edit')}>
          <h2>{t(cardDraft.isNew ? 'extras.cards.create' : 'extras.cards.edit')}</h2>
          {field(t('extras.field.key'), <input value={cardDraft.key} disabled={!cardDraft.isNew} onChange={(e) => setCardDraft({ ...cardDraft, key: e.target.value })} />)}
          {field(t('extras.field.nameFr'), <input value={cardDraft.nameFr} maxLength={80} onChange={(e) => setCardDraft({ ...cardDraft, nameFr: e.target.value })} />)}
          {field(t('extras.field.nameEn'), <input value={cardDraft.nameEn} maxLength={80} onChange={(e) => setCardDraft({ ...cardDraft, nameEn: e.target.value })} />)}
          {field(t('extras.field.infoFr'), <textarea value={cardDraft.descriptionFr} maxLength={500} onChange={(e) => setCardDraft({ ...cardDraft, descriptionFr: e.target.value })} />)}
          {field(t('extras.field.infoEn'), <textarea value={cardDraft.descriptionEn} maxLength={500} onChange={(e) => setCardDraft({ ...cardDraft, descriptionEn: e.target.value })} />)}
          {field(
            t('extras.cards.col.type'),
            <select value={cardDraft.cardType} onChange={(e) => setCardDraft({ ...cardDraft, cardType: e.target.value as CardType | '' })}>
              <option value="">{t('extras.type.none')}</option>
              {CARD_TYPES.map((k) => <option key={k} value={k}>{t(`extras.type.${k}`)}</option>)}
            </select>,
          )}
          {field(
            t('extras.cards.col.rarity'),
            <select value={cardDraft.rarity} onChange={(e) => setCardDraft({ ...cardDraft, rarity: e.target.value as CardRarity })}>
              {CARD_RARITIES.map((k) => <option key={k} value={k}>{t(`extras.rarity.${k}`)}</option>)}
            </select>,
          )}
          {field(
            t('extras.field.category'),
            <select value={cardDraft.categoryKey} onChange={(e) => setCardDraft({ ...cardDraft, categoryKey: e.target.value })}>
              <option value="">—</option>
              {options.categories.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>,
          )}
          {field(
            t('extras.field.region'),
            <select value={cardDraft.regionCode} onChange={(e) => setCardDraft({ ...cardDraft, regionCode: e.target.value })}>
              <option value="">—</option>
              {options.regions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>,
          )}
          {field(
            t('extras.field.unlockKind'),
            <select value={cardDraft.unlockKind} onChange={(e) => setCardDraft({ ...cardDraft, unlockKind: e.target.value as CardUnlockKind, unlockRef: '' })}>
              {UNLOCK_KINDS.map((k) => <option key={k} value={k}>{t(`extras.unlockKind.${k}`)}</option>)}
            </select>,
          )}
          {(cardDraft.unlockKind === 'destination_completed' || cardDraft.unlockKind === 'category_correct') &&
            field(
              t('extras.field.unlockRef'),
              <select value={cardDraft.unlockRef} onChange={(e) => setCardDraft({ ...cardDraft, unlockRef: e.target.value })}>
                <option value="">—</option>
                {(cardDraft.unlockKind === 'destination_completed' ? options.destinations : options.categories).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>,
            )}
          {field(t('extras.field.unlockCount'), <input inputMode="numeric" value={cardDraft.unlockCount} onChange={(e) => setCardDraft({ ...cardDraft, unlockCount: e.target.value })} />)}
          {field(t('extras.field.image'), <input type="file" accept="image/webp,image/jpeg,image/png" onChange={(e) => void upload(e.target.files?.[0])} />)}
          {cardDraft.imagePath && <p className="muted">{tf('extras.image.path', { path: cardDraft.imagePath })}</p>}
          {cardImage && <img src={cardImage} alt="" className="photo-thumb" />}
          <label className="checkbox">
            <input type="checkbox" disabled={!cardDraft.imagePath} checked={cardDraft.imageRightsVerified} onChange={(e) => setCardDraft({ ...cardDraft, imageRightsVerified: e.target.checked })} />
            {t('extras.field.rights')}
          </label>
          {field(t('extras.field.sort'), <input inputMode="numeric" value={cardDraft.sortOrder} onChange={(e) => setCardDraft({ ...cardDraft, sortOrder: e.target.value })} />)}
          <p className="muted">{t('extras.cards.note')}</p>
          {cardIssues(cardDraft).length > 0 && <ul className="checklist">{cardIssues(cardDraft).map((i) => <li key={i}>{t(i)}</li>)}</ul>}
          {errorLine}
          {actions(() => setCardDraft(null), cardIssues(cardDraft).length > 0)}
        </form>
      )}
    </>
  );

  // --- Défis collectifs -----------------------------------------------------------------------
  const chIssues = (d: ChDraft) => {
    const p: AdminMessageKey[] = [];
    if (!d.titleFr.trim() || !d.titleEn.trim()) p.push('missions.check.titles');
    if (!isInt(d.target, 1, 1000000000)) p.push('missions.check.target');
    if (!isInt(d.minContribution, 1, 100000)) p.push('extras.check.min');
    if (!rewardOk(d.reward)) p.push('missions.check.amounts');
    if (!d.startsAt || !d.endsAt || new Date(d.endsAt) <= new Date(d.startsAt)) p.push('missions.check.window');
    return p;
  };
  async function submitCh(e: FormEvent) {
    e.preventDefault();
    const d = chDraft;
    if (!d || chIssues(d).length) return;
    const input = {
      titleFr: d.titleFr.trim(), titleEn: d.titleEn.trim(), descriptionFr: opt(d.descriptionFr), descriptionEn: opt(d.descriptionEn), metric: d.metric,
      target: Number(d.target), regionCode: d.regionCode || null, minContribution: Number(d.minContribution), reward: toReward(d.reward),
      startsAt: new Date(d.startsAt).toISOString(), endsAt: new Date(d.endsAt).toISOString(), isPublished: d.isPublished,
    };
    if (await run(() => api.saveChallenge(input, d.id), 'extras.saved')) setChDraft(null);
  }
  const challengesTab = (
    <>
      <p className="muted">{t('extras.challenges.intro')}</p>
      {canEdit && (
        <button type="button" onClick={() => { setError(null); setNotice(null); setChDraft({ id: null, titleFr: '', titleEn: '', descriptionFr: '', descriptionEn: '', metric: 'correct_answers', target: '', regionCode: '', minContribution: '1', startsAt: '', endsAt: '', isPublished: false, reward: rewardDraft() }); }}>
          {t('extras.challenges.add')}
        </button>
      )}
      <div className="table-scroll"><table className="table">
        <thead>
          <tr>
            <th>{t('missions.col.title')}</th>
            <th>{t('missions.col.goal')}</th>
            <th>{t('extras.field.region')}</th>
            <th>{t('missions.col.reward')}</th>
            <th>{t('missions.col.window')}</th>
            <th>{t('extras.challenges.col.progress')}</th>
            <th>{t('missions.col.state')}</th>
            <th>{t('missions.col.actions')}</th>
          </tr>
        </thead>
        <tbody>
          {challenges.map((c) => {
            const s = status?.collective[c.id];
            return (
              <tr key={c.id} className={c.isPublished ? '' : 'muted'}>
                <td>{locale === 'fr' ? c.titleFr : c.titleEn}</td>
                <td>{c.target} × {t(`extras.metric.${c.metric}`)}</td>
                <td>{c.regionCode ? label(options.regions, c.regionCode) : t('extras.challenges.national')}</td>
                <td>{rewardText(c.reward)}</td>
                <td>{when(c.startsAt)} → {when(c.endsAt)}</td>
                <td>{s ? tf('extras.challenges.progress', { total: s.total, target: c.target, claims: s.claims }) : '—'}</td>
                <td>{t(c.isPublished ? 'extras.published' : 'extras.unpublished')}</td>
                <td>
                  {canEdit && (
                    <button type="button" className="link" onClick={() => setChDraft({ id: c.id, titleFr: c.titleFr, titleEn: c.titleEn, descriptionFr: c.descriptionFr ?? '', descriptionEn: c.descriptionEn ?? '', metric: c.metric, target: String(c.target), regionCode: c.regionCode ?? '', minContribution: String(c.minContribution), startsAt: toLocalInput(c.startsAt), endsAt: toLocalInput(c.endsAt), isPublished: c.isPublished, reward: rewardDraft(c.reward) })}>
                      {t('missions.edit')}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
      {!challenges.length && <p className="muted">{t('extras.challenges.empty')}</p>}
      {chDraft && (
        <form onSubmit={submitCh} className="card form-grid" aria-label={t(chDraft.id ? 'extras.challenges.edit' : 'extras.challenges.create')}>
          <h2>{t(chDraft.id ? 'extras.challenges.edit' : 'extras.challenges.create')}</h2>
          {field(t('missions.field.titleFr'), <input value={chDraft.titleFr} maxLength={120} onChange={(e) => setChDraft({ ...chDraft, titleFr: e.target.value })} />)}
          {field(t('missions.field.titleEn'), <input value={chDraft.titleEn} maxLength={120} onChange={(e) => setChDraft({ ...chDraft, titleEn: e.target.value })} />)}
          {field(t('extras.field.descriptionFr'), <textarea value={chDraft.descriptionFr} maxLength={500} onChange={(e) => setChDraft({ ...chDraft, descriptionFr: e.target.value })} />)}
          {field(t('extras.field.descriptionEn'), <textarea value={chDraft.descriptionEn} maxLength={500} onChange={(e) => setChDraft({ ...chDraft, descriptionEn: e.target.value })} />)}
          {field(
            t('missions.field.metric'),
            <select value={chDraft.metric} onChange={(e) => setChDraft({ ...chDraft, metric: e.target.value as CollectiveMetric })}>
              {COLLECTIVE_METRICS.map((m) => <option key={m} value={m}>{t(`extras.metric.${m}`)}</option>)}
            </select>,
          )}
          {field(t('missions.field.target'), <input inputMode="numeric" value={chDraft.target} onChange={(e) => setChDraft({ ...chDraft, target: e.target.value })} />)}
          {field(
            t('extras.field.region'),
            <select value={chDraft.regionCode} onChange={(e) => setChDraft({ ...chDraft, regionCode: e.target.value })}>
              <option value="">{t('extras.challenges.national')}</option>
              {options.regions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>,
          )}
          {field(t('extras.field.minContribution'), <input inputMode="numeric" value={chDraft.minContribution} onChange={(e) => setChDraft({ ...chDraft, minContribution: e.target.value })} />)}
          {rewardFields(chDraft.reward, (reward) => setChDraft({ ...chDraft, reward }))}
          {field(t('missions.field.startsAt'), <input type="datetime-local" value={chDraft.startsAt} onChange={(e) => setChDraft({ ...chDraft, startsAt: e.target.value })} />)}
          {field(t('missions.field.endsAt'), <input type="datetime-local" value={chDraft.endsAt} onChange={(e) => setChDraft({ ...chDraft, endsAt: e.target.value })} />)}
          <label className="checkbox">
            <input type="checkbox" checked={chDraft.isPublished} onChange={(e) => setChDraft({ ...chDraft, isPublished: e.target.checked })} />
            {t('extras.field.published')}
          </label>
          <p className="muted">{t('extras.challenges.note')}</p>
          {chIssues(chDraft).length > 0 && <ul className="checklist">{chIssues(chDraft).map((i) => <li key={i}>{t(i)}</li>)}</ul>}
          {errorLine}
          {actions(() => setChDraft(null), chIssues(chDraft).length > 0)}
        </form>
      )}
    </>
  );

  // --- Mini-jeux --------------------------------------------------------------------------------
  const minigamesTab = (
    <>
      <p className="muted">{t('extras.minigames.intro')}</p>
      <div className="table-scroll"><table className="table">
        <thead>
          <tr>
            <th>{t('extras.minigames.col.name')}</th>
            <th>{t('extras.minigames.col.count')}</th>
            <th>{t('extras.minigames.col.available')}</th>
            <th>{t('missions.col.reward')}</th>
          </tr>
        </thead>
        <tbody>
          {MINIGAME_KEYS.map((k) => {
            const s = status?.minigames[k];
            return (
              <tr key={k}>
                <td>{t(`extras.mg.${k}`)}</td>
                <td>{s?.questionCount ?? t('extras.minigames.undefined')}</td>
                <td>{s ? s.available : '—'}</td>
                <td>{s ? rewardText({ ...s.reward, items: {} }) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
      <p className="muted">{t('extras.minigames.settingsNote')}</p>
      <section className="card" aria-labelledby="mg-tags">
        <h2 id="mg-tags">{t('extras.minigames.tags')}</h2>
        <label>
          {t('extras.minigames.col.name')}
          <select value={mg} onChange={(e) => { setMg(e.target.value as TaggedMinigame); setFound(null); }}>
            {TAGGED_MINIGAMES.map((k) => <option key={k} value={k}>{t(`extras.mg.${k}`)}</option>)}
          </select>
        </label>
        <p className="muted">{t(`extras.minigames.rule.${mg}`)}</p>
        <ul>
          {tagged.map((q) => (
            <li key={q.id}>
              {q.promptFr} <span className="muted">({t(`extras.qstatus.${q.status === 'published' ? 'published' : 'other'}`)})</span>{' '}
              {canEdit && (
                <button type="button" className="link" onClick={() => void run(() => api.untag(mg, q.id), 'extras.untagged').then(() => api.tagged(mg).then(setTagged))}>
                  {t('extras.minigames.untag')}
                </button>
              )}
            </li>
          ))}
        </ul>
        {!tagged.length && <p className="muted">{t('extras.minigames.none')}</p>}
        {canEdit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (search.trim().length >= 2) api.searchQuestions(search.trim()).then(setFound, (er) => setError(extrasAdminErrorCode(er)));
            }}
          >
            <label>
              {t('extras.minigames.search')}
              <input value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>{' '}
            <button type="submit">{t('extras.minigames.find')}</button>
          </form>
        )}
        {found && (
          <ul>
            {found.filter((q) => !tagged.some((x) => x.id === q.id)).map((q) => (
              <li key={q.id}>
                {q.promptFr} <span className="muted">({t(`extras.qstatus.${q.status === 'published' ? 'published' : 'other'}`)})</span>{' '}
                <button type="button" className="link" disabled={busy} onClick={() => void run(() => api.tag(mg, q.id), 'extras.tagged').then(() => api.tagged(mg).then(setTagged))}>
                  {t('extras.minigames.tag')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );

  // --- État : retour et publicité ----------------------------------------------------------------
  // --- Badges et trophées ---------------------------------------------------------------------
  const badgeIssues = (d: BadgeDraft) => {
    const p: AdminMessageKey[] = [];
    if (!KEY_RE.test(d.key)) p.push('extras.check.key');
    if (!d.nameFr.trim() || !d.nameEn.trim()) p.push('extras.check.names');
    if (!isInt(d.sortOrder, 0, 100000)) p.push('extras.check.sort');
    return p;
  };
  async function submitBadge(e: FormEvent) {
    e.preventDefault();
    const d = badgeDraft;
    if (!d || badgeIssues(d).length) return;
    const input: BadgeInput = {
      key: d.key, kind: d.kind, rarity: d.rarity, nameFr: d.nameFr.trim(), nameEn: d.nameEn.trim(),
      descriptionFr: opt(d.descriptionFr), descriptionEn: opt(d.descriptionEn), isActive: d.isActive, sortOrder: Number(d.sortOrder),
    };
    if (await run(() => api.saveBadge(input, d.isNew), 'extras.saved')) setBadgeDraft(null);
  }
  const badgesTab = (
    <>
      <p className="muted">{t('extras.badges.intro')}</p>
      {canEdit && (
        <button type="button" onClick={() => { setError(null); setNotice(null); setBadgeDraft({ isNew: true, key: '', kind: 'badge', rarity: 'common', nameFr: '', nameEn: '', descriptionFr: '', descriptionEn: '', sortOrder: '0', isActive: false }); }}>
          {t('extras.badges.add')}
        </button>
      )}
      <div className="table-scroll"><table className="table">
        <thead>
          <tr>
            <th>{t('extras.badges.col.name')}</th>
            <th>{t('extras.badges.col.kind')}</th>
            <th>{t('extras.cards.col.rarity')}</th>
            <th>{t('missions.col.state')}</th>
            <th>{t('missions.col.actions')}</th>
          </tr>
        </thead>
        <tbody>
          {badges.map((b) => (
            <tr key={b.key} data-badge={b.key}>
              <td>{locale === 'fr' ? b.nameFr : b.nameEn} <span className="muted">({b.key})</span></td>
              <td>{t(`extras.badges.kind.${b.kind}`)}</td>
              <td>{t(`extras.rarity.${b.rarity}`)}</td>
              <td>{t(b.isActive ? 'extras.badges.active' : 'extras.badges.inactive')}</td>
              <td>
                {canEdit && (
                  <button type="button" className="link" onClick={() => setBadgeDraft({ isNew: false, key: b.key, kind: b.kind, rarity: b.rarity, nameFr: b.nameFr, nameEn: b.nameEn, descriptionFr: b.descriptionFr ?? '', descriptionEn: b.descriptionEn ?? '', sortOrder: String(b.sortOrder), isActive: b.isActive })}>
                    {t('missions.edit')}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {!badges.length && <p className="muted">{t('extras.badges.empty')}</p>}
      {badgeDraft && (
        <form onSubmit={submitBadge} className="card form-grid" aria-label={t(badgeDraft.isNew ? 'extras.badges.create' : 'extras.badges.edit')}>
          <h2>{t(badgeDraft.isNew ? 'extras.badges.create' : 'extras.badges.edit')}</h2>
          {field(t('extras.field.key'), <input value={badgeDraft.key} disabled={!badgeDraft.isNew} onChange={(e) => setBadgeDraft({ ...badgeDraft, key: e.target.value })} />)}
          {field(
            t('extras.badges.col.kind'),
            <select value={badgeDraft.kind} onChange={(e) => setBadgeDraft({ ...badgeDraft, kind: e.target.value as BadgeInput['kind'] })}>
              <option value="badge">{t('extras.badges.kind.badge')}</option>
              <option value="trophy">{t('extras.badges.kind.trophy')}</option>
            </select>,
          )}
          {field(
            t('extras.cards.col.rarity'),
            <select value={badgeDraft.rarity} onChange={(e) => setBadgeDraft({ ...badgeDraft, rarity: e.target.value as BadgeInput['rarity'] })}>
              {BADGE_RARITIES.map((k) => <option key={k} value={k}>{t(`extras.rarity.${k}`)}</option>)}
            </select>,
          )}
          {field(t('extras.field.nameFr'), <input value={badgeDraft.nameFr} maxLength={80} onChange={(e) => setBadgeDraft({ ...badgeDraft, nameFr: e.target.value })} />)}
          {field(t('extras.field.nameEn'), <input value={badgeDraft.nameEn} maxLength={80} onChange={(e) => setBadgeDraft({ ...badgeDraft, nameEn: e.target.value })} />)}
          {field(t('extras.field.descriptionFr'), <textarea value={badgeDraft.descriptionFr} maxLength={300} onChange={(e) => setBadgeDraft({ ...badgeDraft, descriptionFr: e.target.value })} />)}
          {field(t('extras.field.descriptionEn'), <textarea value={badgeDraft.descriptionEn} maxLength={300} onChange={(e) => setBadgeDraft({ ...badgeDraft, descriptionEn: e.target.value })} />)}
          {field(t('extras.field.sort'), <input inputMode="numeric" value={badgeDraft.sortOrder} onChange={(e) => setBadgeDraft({ ...badgeDraft, sortOrder: e.target.value })} />)}
          <label className="checkbox">
            <input type="checkbox" checked={badgeDraft.isActive} onChange={(e) => setBadgeDraft({ ...badgeDraft, isActive: e.target.checked })} />
            {t('extras.badges.activeField')}
          </label>
          <p className="muted">{t('extras.badges.note')}</p>
          {badgeIssues(badgeDraft).length > 0 && <ul className="checklist">{badgeIssues(badgeDraft).map((i) => <li key={i}>{t(i)}</li>)}</ul>}
          {errorLine}
          {actions(() => setBadgeDraft(null), badgeIssues(badgeDraft).length > 0)}
        </form>
      )}
    </>
  );

  const statusTab = !status ? (
    <p className="muted">{t('missions.status.unavailable')}</p>
  ) : (
    <ul className="checklist">
      <li>
        {status.comebackEnabled
          ? tf('extras.status.comeback', { days: String(status.comeback?.inactive_days ?? '—'), reward: rewardText({ xp: Number(status.comeback?.xp ?? 0), coins: Number(status.comeback?.coins ?? 0), items: (status.comeback?.items ?? {}) as Record<string, number> }), claims: status.comebackClaims })
          : t('extras.status.comebackOff')}
      </li>
      <li>{status.adsEnabled ? tf('extras.status.ads', { provider: String(status.ads?.provider ?? ''), cap: String(status.ads?.daily_cap ?? '') }) : t('extras.status.adsOff')}</li>
      <li>{tf('extras.status.collections', { n: status.collectionsClaimed })}</li>
    </ul>
  );

  const tabs: [Tab, AdminMessageKey][] = [
    ['collections', 'extras.tab.collections'],
    ['challenges', 'extras.tab.challenges'],
    ['minigames', 'extras.tab.minigames'],
    ['badges', 'extras.tab.badges'],
    ['status', 'extras.tab.status'],
  ];
  return (
    <main className="card wide">
      <h1>{t('extras.title')}</h1>
      <p className="muted">{t('extras.intro')}</p>
      {!canEdit && <p className="notice">{t('extras.readOnly')}</p>}
      <div className="tabs" role="tablist">
        {tabs.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? '' : 'secondary'} onClick={() => { setTab(k); setError(null); setNotice(null); }}>
            {t(l)}
          </button>
        ))}
      </div>
      {notice && <p className="notice" role="status">{t(notice)}</p>}
      {error && !colDraft && !cardDraft && !chDraft && !badgeDraft && errorLine}
      {tab === 'collections' ? collectionsTab : tab === 'challenges' ? challengesTab : tab === 'minigames' ? minigamesTab : tab === 'badges' ? badgesTab : statusTab}
    </main>
  );
}
