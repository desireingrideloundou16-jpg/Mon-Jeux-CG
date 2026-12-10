import type { TestDb } from './db';

/**
 * Données de TEST — séparation des responsabilités éditoriales (migration 0031).
 *
 * Un relecteur (modérateur) et un validateur (administrateur), DISTINCTS de l'auteur de la
 * question, la font passer par le circuit réel : aucune règle serveur n'est contournée (avis
 * par admin_add_editorial_review sur la version courante, validation par un autre membre).
 */
const teams = new WeakMap<TestDb, { reviewer: string; validator: string }>();

export async function editorialTeam(t: TestDb) {
  let team = teams.get(t);
  if (!team) {
    const add = async (email: string, role: string) => {
      const id = await t.createUser(email);
      await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
      return id;
    };
    team = {
      reviewer: await add('relecteur.editorial@example.test', 'moderator'),
      validator: await add('validateur.editorial@example.test', 'admin'),
    };
    teams.set(t, team);
  }
  return team;
}

async function current(t: TestDb, id: string) {
  const row = (await t.db.query<{ status: string; version: number }>('select status, version from public.questions where id = $1', [id])).rows[0];
  if (!row) throw new Error(`question de test introuvable : ${id}`);
  return row;
}

/** Avis factuel ET bilingue favorables sur la version courante (question en vérification). */
export async function approveCurrentVersion(t: TestDb, id: string, reviewer?: string) {
  const who = reviewer ?? (await editorialTeam(t)).reviewer;
  const { version } = await current(t, id);
  for (const kind of ['factual', 'bilingual']) {
    await t.as(who, () => t.db.query(`select public.admin_add_editorial_review($1, $2, $3, 'approved', null)`, [id, version, kind]));
  }
}

/** (brouillon →) vérification → deux avis favorables → validée par un autre administrateur (→ publiée). */
export async function validateIndependently(t: TestDb, id: string, opts: { publish?: boolean } = {}) {
  const { validator } = await editorialTeam(t);
  const set = async (status: string) => {
    const r = await t.as(validator, () => t.db.query('update public.questions set status = $2 where id = $1', [id, status]));
    if (r.affectedRows !== 1) throw new Error(`changement de statut non appliqué (${status})`);
  };
  if ((await current(t, id)).status === 'draft') await set('in_review');
  await approveCurrentVersion(t, id);
  await set('validated');
  if (opts.publish ?? true) await set('published');
}
