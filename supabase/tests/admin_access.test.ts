import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

let t: TestDb;
let owner: string; // futur super administrateur
let invitee: string;
let outsider: string;

const invite = (email: string, role: string, ttl = 72) =>
  t.db.query<{ id: string; token: string; expires_at: Date }>(
    `select * from public.admin_create_invitation($1, $2::public.admin_role, $3)`,
    [email, role, ttl],
  );
const accept = (token: string) =>
  t.db.query<{ role: string }>(`select public.accept_admin_invitation($1) as role`, [token]);

beforeAll(async () => {
  t = await createTestDb();
  owner = await t.createUser('owner@example.test');
  invitee = await t.createUser('Invitee@Example.test');
  outsider = await t.createUser('outsider@example.test');
});

describe('amorçage du premier super administrateur', () => {
  it('n’est pas appelable par un client', async () => {
    await expect(
      t.as(outsider, () => t.db.query(`select public.bootstrap_super_admin('outsider@example.test')`)),
    ).rejects.toThrow(/permission denied/);
  });

  it('fonctionne une seule fois, côté propriétaire du projet', async () => {
    await t.db.query(`select public.bootstrap_super_admin('owner@example.test')`);
    await expect(t.db.query(`select public.bootstrap_super_admin('outsider@example.test')`)).rejects.toThrow(
      /super_admin_already_exists/,
    );
  });
});

describe('invitations', () => {
  it('un compte non membre ne peut pas inviter', async () => {
    await expect(t.as(outsider, () => invite('x@example.test', 'admin'))).rejects.toThrow(/forbidden/);
  });

  it('un client ne peut pas s’ajouter lui-même comme membre', async () => {
    await expect(
      t.as(outsider, () =>
        t.db.query(`insert into public.admin_members (user_id, role) values ($1, 'super_admin')`, [outsider]),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('refuse une durée de validité hors limites', async () => {
    await expect(t.as(owner, () => invite('invitee@example.test', 'admin', 500))).rejects.toThrow(/invalid_ttl/);
  });

  let token = '';
  it('le super administrateur crée une invitation ; seul le hachage est stocké', async () => {
    const res = await t.as(owner, () => invite('  INVITEE@example.test ', 'admin'));
    token = res.rows[0]!.token;
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const stored = await t.db.query<{ email: string; token_hash: Uint8Array }>(
      'select email, token_hash from public.admin_invitations',
    );
    expect(stored.rows[0]!.email).toBe('invitee@example.test');
    expect(Buffer.from(stored.rows[0]!.token_hash).toString('hex')).not.toBe(token);
  });

  it('une autre personne ne peut pas utiliser le lien', async () => {
    await expect(t.as(outsider, () => accept(token))).rejects.toThrow(/invalid_invitation/);
  });

  it('un jeton inventé est refusé', async () => {
    await expect(t.as(invitee, () => accept('f'.repeat(64)))).rejects.toThrow(/invalid_invitation/);
  });

  it('un e-mail non vérifié ne peut pas accepter', async () => {
    const unverified = await t.createUser('unverified@example.test', false);
    const res = await t.as(owner, () => invite('unverified@example.test', 'moderator'));
    await expect(t.as(unverified, () => accept(res.rows[0]!.token))).rejects.toThrow(/email_not_confirmed/);
  });

  it('la personne invitée accepte une seule fois', async () => {
    const res = await t.as(invitee, () => accept(token));
    expect(res.rows[0]!.role).toBe('admin');
    await expect(t.as(invitee, () => accept(token))).rejects.toThrow(/invalid_invitation/);
  });

  it('un administrateur (non super) ne peut pas inviter', async () => {
    await expect(t.as(invitee, () => invite('y@example.test', 'moderator'))).rejects.toThrow(/forbidden/);
  });

  it('une invitation expirée est refusée', async () => {
    const late = await t.createUser('late@example.test');
    const res = await t.as(owner, () => invite('late@example.test', 'moderator'));
    await t.db.query(
      `update public.admin_invitations set created_at = now() - interval '10 days', expires_at = now() - interval '1 second' where id = $1`,
      [res.rows[0]!.id],
    );
    await expect(t.as(late, () => accept(res.rows[0]!.token))).rejects.toThrow(/invalid_invitation/);
  });

  it('une invitation révoquée ou remplacée est refusée', async () => {
    const mod = await t.createUser('mod@example.test');
    const first = await t.as(owner, () => invite('mod@example.test', 'moderator'));
    const second = await t.as(owner, () => invite('mod@example.test', 'moderator'));
    await expect(t.as(mod, () => accept(first.rows[0]!.token))).rejects.toThrow(/invalid_invitation/);
    await t.as(owner, () => t.db.query('select public.admin_revoke_invitation($1)', [second.rows[0]!.id]));
    await expect(t.as(mod, () => accept(second.rows[0]!.token))).rejects.toThrow(/invalid_invitation/);
  });
});

describe('lecture et journal d’audit', () => {
  it('un membre ne voit que sa propre ligne ; le super administrateur voit tout', async () => {
    const own = await t.as(invitee, () => t.db.query('select user_id from public.admin_members'));
    expect(own.rows).toHaveLength(1);
    const all = await t.as(owner, () => t.db.query('select user_id from public.admin_members'));
    expect(all.rows).toHaveLength(2);
  });

  it('les invitations ne sont visibles que du super administrateur', async () => {
    const res = await t.as(invitee, () => t.db.query('select id from public.admin_invitations'));
    expect(res.rows).toHaveLength(0);
  });

  it('les actions sensibles sont journalisées et lisibles par un administrateur', async () => {
    const res = await t.as(invitee, () =>
      t.db.query<{ action: string }>('select action from public.audit_logs order by id'),
    );
    const actions = res.rows.map((r) => r.action);
    // Première action d'administration (les migrations peuvent journaliser des entrées de catalogue avant).
    expect(actions.find((a) => a.startsWith('admin_'))).toBe('admin_member.bootstrap_super_admin');
    expect(actions).toContain('admin_invitation.created');
    expect(actions).toContain('admin_invitation.accepted');
    expect(actions).toContain('admin_invitation.revoked');
  });

  it('un non-membre ne lit pas le journal', async () => {
    const res = await t.as(outsider, () => t.db.query('select id from public.audit_logs'));
    expect(res.rows).toHaveLength(0);
  });

  it('le journal ne peut être ni écrit directement, ni modifié, ni effacé', async () => {
    await expect(
      t.as(owner, () => t.db.query(`insert into public.audit_logs (action) values ('faux')`)),
    ).rejects.toThrow(/permission denied/);
    await expect(t.db.query(`update public.audit_logs set action = 'falsifié'`)).rejects.toThrow(/append_only/);
    await expect(t.db.query('delete from public.audit_logs')).rejects.toThrow(/append_only/);
  });
});

describe('suspension', () => {
  it('le super administrateur ne peut pas se suspendre lui-même', async () => {
    await expect(
      t.as(owner, () => t.db.query(`select public.admin_set_member_status($1, 'suspended')`, [owner])),
    ).rejects.toThrow(/cannot_change_own_status/);
  });

  it('un membre suspendu perd immédiatement ses droits', async () => {
    await t.as(owner, () => t.db.query(`select public.admin_set_member_status($1, 'suspended')`, [invitee]));
    const role = await t.as(invitee, () => t.db.query<{ r: string | null }>('select public.current_admin_role() r'));
    expect(role.rows[0]!.r).toBeNull();
    const logs = await t.as(invitee, () => t.db.query('select id from public.audit_logs'));
    expect(logs.rows).toHaveLength(0);
  });
});
