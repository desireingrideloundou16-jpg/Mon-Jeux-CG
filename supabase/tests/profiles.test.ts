import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

let t: TestDb;
let alice: string;
let bob: string;

const create = (pseudo: string, region = 'LT', avatar = 'dev_starter_a') =>
  t.db.query(`select * from public.create_my_profile($1, $2, 'fr', $3)`, [pseudo, region, avatar]);

beforeAll(async () => {
  t = await createTestDb();
  alice = await t.createUser('alice@example.test');
  bob = await t.createUser('bob@example.test');
});

describe('régions', () => {
  it('sont lisibles par tous, au nombre de 10', async () => {
    const res = await t.as(null, () => t.db.query('select code from public.regions'));
    expect(res.rows).toHaveLength(10);
  });
  it('ne sont pas modifiables par un client', async () => {
    await expect(t.as(alice, () => t.db.query(`update public.regions set name_fr = 'x'`))).rejects.toThrow(/permission denied/);
  });
});

describe('création de profil', () => {
  it('refuse un visiteur anonyme', async () => {
    await expect(t.as(null, () => create('Anonyme1'))).rejects.toThrow(/permission denied/);
  });

  it('crée le profil avec le pack de bienvenue marqué une seule fois', async () => {
    const res = await t.as(alice, () => create('Mbappé_237'));
    const row = res.rows[0] as { pseudonym: string; welcome_pack_granted_at: Date | null };
    expect(row.pseudonym).toBe('Mbappé_237');
    expect(row.welcome_pack_granted_at).not.toBeNull();
    await expect(t.as(alice, () => create('AutreNom'))).rejects.toThrow(/profile_already_exists/);
  });

  it('refuse un pseudonyme déjà pris (sans tenir compte de la casse)', async () => {
    await expect(t.as(bob, () => create('mbappé_237'))).rejects.toThrow(/pseudonym_taken/);
  });

  it.each([
    ['ab', 'pseudonym_invalid'],
    ['_abc', 'pseudonym_invalid'],
    ['avec espace', 'pseudonym_invalid'],
    ['Admin', 'pseudonym_reserved'],
  ])('refuse « %s » (%s)', async (pseudo, error) => {
    await expect(t.as(bob, () => create(pseudo))).rejects.toThrow(new RegExp(error));
  });

  it('refuse une région, un avatar non « de départ » ou inconnu', async () => {
    await expect(t.as(bob, () => create('BobOk', 'XX'))).rejects.toThrow(/invalid_region/);
    await expect(t.as(bob, () => create('BobOk', 'LT', 'dev_cosmetic_hat'))).rejects.toThrow(/invalid_avatar/);
    await expect(t.as(bob, () => create('BobOk', 'LT', 'inconnu'))).rejects.toThrow(/invalid_avatar/);
  });

  it('indique la disponibilité d’un pseudonyme', async () => {
    const r = await t.as(bob, () =>
      t.db.query<{ a: boolean; b: boolean }>(`select public.is_pseudonym_available('MBAPPÉ_237') a, public.is_pseudonym_available('Libre_1') b`),
    );
    expect(r.rows[0]).toEqual({ a: false, b: true });
  });
});

describe('accès aux profils (RLS)', () => {
  beforeAll(async () => {
    await t.as(bob, () => create('Bob_Douala', 'SW', 'dev_starter_b'));
  });

  it('un joueur ne voit que son propre profil', async () => {
    const res = await t.as(bob, () => t.db.query<{ id: string }>('select id from public.profiles'));
    expect(res.rows.map((r) => r.id)).toEqual([bob]);
  });

  it('un visiteur anonyme ne lit aucun profil', async () => {
    await expect(t.as(null, () => t.db.query('select * from public.profiles'))).rejects.toThrow(/permission denied/);
  });

  it('un joueur peut changer sa langue mais pas celle d’un autre', async () => {
    await t.as(bob, () => t.db.query(`update public.profiles set locale = 'en'`));
    const own = await t.db.query<{ locale: string }>('select locale from public.profiles where id = $1', [bob]);
    const other = await t.db.query<{ locale: string }>('select locale from public.profiles where id = $1', [alice]);
    expect(own.rows[0]!.locale).toBe('en');
    expect(other.rows[0]!.locale).toBe('fr');
  });

  it('un joueur ne peut pas modifier directement son pseudonyme ni le pack de bienvenue', async () => {
    await expect(t.as(bob, () => t.db.query(`update public.profiles set pseudonym = 'Pirate'`))).rejects.toThrow(/permission denied/);
    await expect(t.as(bob, () => t.db.query(`update public.profiles set welcome_pack_granted_at = null`))).rejects.toThrow(/permission denied/);
  });

  it('un joueur ne peut pas insérer un profil directement', async () => {
    const carol = await t.createUser('carol@example.test');
    await expect(
      t.as(carol, () =>
        t.db.query(`insert into public.profiles (id, pseudonym, region_code, avatar_key) values ($1, 'Carol', 'CE', 'dev_starter_a')`, [carol]),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('les paramètres et pseudonymes réservés ne sont pas lisibles par les clients', async () => {
    await expect(t.as(bob, () => t.db.query('select * from public.app_settings'))).rejects.toThrow(/permission denied/);
    await expect(t.as(bob, () => t.db.query('select * from public.reserved_pseudonyms'))).rejects.toThrow(/permission denied/);
  });

  it('les fonctions internes ne sont pas appelables', async () => {
    await expect(
      t.as(bob, () => t.db.query(`select public._assert_pseudonym_allowed('x', null)`)),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('changement de pseudonyme', () => {
  const change = (p: string) => t.db.query(`select pseudonym from public.change_my_pseudonym($1)`, [p]);

  it('autorise un premier changement puis applique le délai', async () => {
    await t.as(bob, () => change('Bob_Limbe'));
    await expect(t.as(bob, () => change('Bob_Buea'))).rejects.toThrow(/pseudonym_cooldown/);
  });

  it('autorise un nouveau changement une fois le délai écoulé', async () => {
    await t.db.query(`update public.profiles set pseudonym_changed_at = now() - interval '31 days' where id = $1`, [bob]);
    const res = await t.as(bob, () => change('Bob_Buea'));
    expect(res.rows[0]).toEqual({ pseudonym: 'Bob_Buea' });
  });

  it('suit le paramètre configurable', async () => {
    await t.db.query(`update public.app_settings set value = '0' where key = 'pseudonym_change_cooldown_days'`);
    await t.as(bob, () => change('Bob_Kribi'));
    await t.db.query(`update public.app_settings set value = '30' where key = 'pseudonym_change_cooldown_days'`);
  });

  it('libère l’ancien pseudonyme et conserve l’historique', async () => {
    const hist = await t.as(bob, () =>
      t.db.query<{ old_pseudonym: string }>('select old_pseudonym from public.pseudonym_history order by id'),
    );
    expect(hist.rows.map((r) => r.old_pseudonym)).toEqual(['Bob_Douala', 'Bob_Limbe', 'Bob_Buea']);
  });

  it('refuse un pseudonyme pris par un autre joueur', async () => {
    await t.db.query(`update public.profiles set pseudonym_changed_at = null where id = $1`, [bob]);
    await expect(t.as(bob, () => change('MBAPPÉ_237'))).rejects.toThrow(/pseudonym_taken/);
  });
});
