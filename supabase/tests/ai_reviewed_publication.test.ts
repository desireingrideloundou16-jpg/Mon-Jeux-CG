import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Migration 0032 : publication de questions rédigées par IA après contrôle humain
 * (décision du 10/12/2026, option B : mode solo pendant la bêta fermée).
 * Toutes les questions et tous les comptes sont des données de TEST.
 */
let t: TestDb;
let owner: string; // super-administrateur (porteur du projet)
let admin2: string; // second administrateur
let moderator: string;
let sourceId: string;
let seq = 0;

type Json = Record<string, any>;
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await t.as(uid, () => t.db.query<{ r: Json }>(`select public.${fn}(${ph}) as r`, args))).rows[0]!.r;
};
const exec = (uid: string | null, sql: string, params: unknown[] = []) => t.as(uid, () => t.db.query<Json>(sql, params));
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);
const solo = (enabled: boolean, hours = 24) =>
  priv(`update public.app_settings set value = $1 where key = 'editorial_rules'`, [JSON.stringify({ ai_solo_mode: enabled, solo_min_delay_hours: hours })]);

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}

const complete = (o: Json = {}): Json => ({
  format: 'mcq',
  difficulty: 'easy',
  category_key: 'geography',
  origin: 'ai_generated',
  prompt_fr: `Question IA de test ${++seq} ?`,
  prompt_en: `AI test question ${seq}?`,
  explanation_fr: 'Explication de test.',
  explanation_en: 'Test explanation.',
  fact_fr: 'Fait de test.',
  fact_en: 'Test fact.',
  options: [1, 2, 3, 4].map((p) => ({ position: p, label_fr: `Proposition ${p}`, label_en: `Option ${p}`, is_correct: p === 1 })),
  sources: [{ source_id: sourceId, locator: 'p. 1' }],
  ...o,
});
const setStatus = (uid: string, id: string, status: string, version: number) => rpc(uid, 'admin_set_question_status', [id, status, version]);
const review = (uid: string, id: string, version: number, kind: string) => rpc(uid, 'admin_add_editorial_review', [id, version, kind, 'approved', null]);
const cur = async (id: string) =>
  (await priv<{ status: string; version: number; author_id: string | null; solo_validated_at: string | null }>(
    'select status, version, author_id, solo_validated_at from public.questions where id = $1',
    [id],
  ))[0]!;

/** Question IA complète, soumise à vérification par le porteur du projet. */
async function submitted(o: Json = {}) {
  const d = await rpc(owner, 'admin_save_question', [JSON.stringify(complete(o)), null]);
  const r = await setStatus(owner, d.question.id, 'in_review', d.question.version);
  return { id: r.question.id as string, version: r.question.version as number };
}
async function approveBoth(uid: string, id: string, version: number) {
  await review(uid, id, version, 'factual');
  await review(uid, id, version, 'bilingual');
}
/** Avis antidatés (écriture du propriétaire de la base) : simule la relecture à froid. */
async function approveBothHoursAgo(uid: string, id: string, version: number, hours: number) {
  for (const kind of ['factual', 'bilingual']) {
    await priv(
      `insert into public.question_reviews (question_id, version, reviewer_id, verdict, kind, created_at)
       values ($1, $2, $3, 'approve', $4, now() - make_interval(hours => $5))`,
      [id, version, uid, kind, hours],
    );
  }
}
/** Validée puis publiée en solo par le porteur du projet. */
async function publishedSolo() {
  const { id, version } = await submitted();
  await approveBothHoursAgo(owner, id, version, 25);
  await setStatus(owner, id, 'validated', version);
  await setStatus(owner, id, 'published', version);
  return { id, version };
}

beforeAll(async () => {
  t = await createTestDb();
  owner = await member('porteur.ia@example.test', 'super_admin');
  admin2 = await member('admin2.ia@example.test', 'admin');
  moderator = await member('modo.ia@example.test', 'moderator');
  sourceId = (await exec(owner, `insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).rows[0]!.id;
}, 60_000);
beforeEach(() => solo(true, 24));

// =========================================================================================
describe('règle adoptée : une question IA peut être publiée après contrôle humain', () => {
  it('réglage par défaut : mode solo actif, délai de 24 heures', async () => {
    expect(await rpc(moderator, 'admin_editorial_solo_status')).toMatchObject({ enabled: true, min_delay_hours: 24 });
  });

  it('circuit à deux personnes : avis du modérateur, validation et publication par un administrateur ; aucun marquage', async () => {
    const { id, version } = await submitted();
    expect((await cur(id)).author_id).toBeNull();
    await approveBoth(moderator, id, version);
    await setStatus(admin2, id, 'validated', version);
    const p = await setStatus(admin2, id, 'published', version);
    expect(p.question).toMatchObject({ status: 'published', origin: 'ai_generated', solo_validated_at: null });
    expect(p.editorial.solo).toMatchObject({ mode: true, pending: false });
  });

  it('l’origine reste définitive', async () => {
    const { id } = await submitted();
    expect(await err(priv(`update public.questions set origin = 'human' where id = $1`, [id]))).toContain('question_origin_immutable');
  });

  it('sans avis obligatoires → REFUS', async () => {
    const { id, version } = await submitted();
    expect(await err(setStatus(admin2, id, 'validated', version))).toContain('question_factual_review_missing');
  });

  it('un modérateur ne valide pas', async () => {
    const { id, version } = await submitted();
    await approveBoth(moderator, id, version);
    expect(await err(setStatus(moderator, id, 'validated', version))).toContain('forbidden');
  });
});

// =========================================================================================
describe('mode solo (bêta fermée)', () => {
  it('même personne : refus avant 24 heures, puis validation marquée « solo »', async () => {
    const { id, version } = await submitted();
    await approveBoth(owner, id, version);
    const before = await rpc(owner, 'admin_get_question', [id]);
    expect(before.editorial.blockers).toEqual(['question_solo_delay_not_elapsed']);
    expect(await err(setStatus(owner, id, 'validated', version))).toContain('question_solo_delay_not_elapsed');

    const other = await submitted();
    await approveBothHoursAgo(owner, other.id, other.version, 25);
    const v = await setStatus(owner, other.id, 'validated', other.version);
    expect(v.question.solo_validated_at).not.toBeNull();
    expect(v.editorial.solo).toMatchObject({ mode: true, pending: true, confirmed_by_email: null });
    const p = await setStatus(owner, other.id, 'published', other.version);
    expect(p.editorial.solo.pending).toBe(true);
    expect((await rpc(moderator, 'admin_editorial_solo_status')).pending).toBeGreaterThanOrEqual(1);
  });

  it('le délai compte depuis le DERNIER avis du validateur sur la version courante', async () => {
    const { id, version } = await submitted();
    await priv(
      `insert into public.question_reviews (question_id, version, reviewer_id, verdict, kind, created_at)
       values ($1, $2, $3, 'approve', 'factual', now() - interval '30 hours')`,
      [id, version, owner],
    );
    await review(owner, id, version, 'bilingual');
    expect(await err(setStatus(owner, id, 'validated', version))).toContain('question_solo_delay_not_elapsed');
  });

  it('délai configurable (0 heure) : validation immédiate, toujours marquée', async () => {
    await solo(true, 0);
    const { id, version } = await submitted();
    await approveBoth(owner, id, version);
    expect((await setStatus(owner, id, 'validated', version)).question.solo_validated_at).not.toBeNull();
  });

  it('une question HUMAINE n’est jamais concernée : validateur ≠ auteur des avis', async () => {
    const d = await rpc(admin2, 'admin_save_question', [JSON.stringify(complete({ origin: 'human' })), null]);
    const r = await setStatus(admin2, d.question.id, 'in_review', d.question.version);
    await approveBothHoursAgo(owner, d.question.id, r.question.version, 48);
    expect((await rpc(owner, 'admin_get_question', [d.question.id])).editorial.solo.mode).toBe(false);
    expect(await err(setStatus(owner, d.question.id, 'validated', r.question.version))).toContain('question_validator_is_reviewer');
  });

  it('mode solo désactivé : la règle des deux personnes s’applique aussi aux questions IA', async () => {
    await solo(false);
    const { id, version } = await submitted();
    await approveBothHoursAgo(owner, id, version, 48);
    expect(await err(setStatus(owner, id, 'validated', version))).toContain('question_validator_is_reviewer');
  });

  it('le marquage ne se modifie pas directement', async () => {
    const { id } = await publishedSolo();
    const before = (await cur(id)).solo_validated_at;
    await exec(owner, 'update public.questions set solo_validated_at = null where id = $1', [id]);
    expect((await cur(id)).solo_validated_at).toEqual(before);
    const draft = await submitted();
    await exec(owner, 'update public.questions set solo_validated_at = now() where id = $1', [draft.id]);
    expect((await cur(draft.id)).solo_validated_at).toBeNull();
  });

  it('correction après publication solo : nouvelle version en vérification, marquage effacé', async () => {
    const { id, version } = await publishedSolo();
    const e = await rpc(owner, 'admin_save_question', [JSON.stringify({ ...complete(), id, explanation_fr: 'Explication corrigée.' }), version]);
    expect(e.question).toMatchObject({ status: 'in_review', version: version + 1, solo_validated_at: null });
  });
});

// =========================================================================================
describe('seconde relecture', () => {
  it('par le validateur ou l’auteur d’un avis → REFUS ; par un autre administrateur → confirmée', async () => {
    const { id, version } = await publishedSolo();
    expect(await err(rpc(owner, 'admin_confirm_solo_question', [id, version]))).toContain('solo_confirm_same_person');
    expect(await err(rpc(moderator, 'admin_confirm_solo_question', [id, version]))).toContain('forbidden');
    expect(await err(rpc(admin2, 'admin_confirm_solo_question', [id, version + 1]))).toContain('question_version_conflict');
    const c = await rpc(admin2, 'admin_confirm_solo_question', [id, version]);
    expect(c.editorial.solo).toMatchObject({ pending: false, confirmed_by_email: 'admin2.ia@example.test' });
    expect(await err(rpc(admin2, 'admin_confirm_solo_question', [id, version]))).toContain('question_not_solo_pending');
  });

  it('question non marquée → REFUS', async () => {
    const { id, version } = await submitted();
    expect(await err(rpc(admin2, 'admin_confirm_solo_question', [id, version]))).toContain('question_not_solo_pending');
  });
});

// =========================================================================================
describe('signalement d’erreur par un joueur', () => {
  let player: string;
  beforeAll(async () => {
    player = await t.createUser('joueur.ia@example.test');
    await t.as(player, () => t.db.query(`select public.create_my_profile('Joueur_IA', 'CE', 'fr')`));
    // Le moteur de quiz est testé ailleurs : ici, le joueur est réputé avoir répondu.
    await priv(`create or replace function public._has_answered(p_player uuid, p_question uuid) returns boolean
                language sql stable as $$ select true $$`);
  });

  it('question solo non confirmée : retirée du jeu (retour en vérification)', async () => {
    const { id } = await publishedSolo();
    const s = await rpc(player, 'suggestion_create', ['correction', id, null, 'La date indiquée me semble fausse.']);
    expect(s).toMatchObject({ status: 'open', question_withdrawn: true });
    expect(await cur(id)).toMatchObject({ status: 'in_review', solo_validated_at: null });
  });

  it('question confirmée ou validée à deux : reste publiée, suggestion enregistrée', async () => {
    const { id, version } = await publishedSolo();
    await rpc(admin2, 'admin_confirm_solo_question', [id, version]);
    const s = await rpc(player, 'suggestion_create', ['correction', id, null, 'Je pense que la réponse est fausse.']);
    expect(s.question_withdrawn).toBe(false);
    expect((await cur(id)).status).toBe('published');
  });
});

// =========================================================================================
describe('fin du mode solo (ouverture publique)', () => {
  it('réservée au super-administrateur ; les questions solo non confirmées repassent en vérification', async () => {
    const pending = await publishedSolo();
    const confirmed = await publishedSolo();
    await rpc(admin2, 'admin_confirm_solo_question', [confirmed.id, confirmed.version]);
    expect(await err(rpc(admin2, 'admin_set_ai_solo_mode', [false]))).toContain('forbidden');
    const r = await rpc(owner, 'admin_set_ai_solo_mode', [false]);
    expect(r.enabled).toBe(false);
    expect(r.withdrawn).toBeGreaterThanOrEqual(1);
    expect((await cur(pending.id)).status).toBe('in_review');
    expect((await cur(confirmed.id)).status).toBe('published');
    expect(await rpc(moderator, 'admin_editorial_solo_status')).toMatchObject({ enabled: false, pending: 0 });
    expect((await rpc(owner, 'admin_set_ai_solo_mode', [true])).enabled).toBe(true);
  });
});
