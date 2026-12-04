import { beforeAll, describe, expect, it } from 'vitest';
import { foldPseudonym, validatePseudonym } from '@jcc/shared';
import { createTestDb, type TestDb } from './support/db';

/**
 * Règles de pseudonyme DÉFINITIVES V1.0 (décision du 4/12/2026) :
 * alphabet latin + lettres camerounaises, chiffres ASCII, aucun sosie visuel,
 * unicité insensible à la casse / aux accents / aux barres, noms réservés exacts après normalisation.
 */
let t: TestDb;
let seq = 0;

const newUser = () => t.createUser(`regles-${++seq}@example.test`);
const create = (uid: string, pseudo: string) =>
  t.as(uid, () => t.db.query(`select * from public.create_my_profile($1, 'CE', 'fr', 'dev_starter_a')`, [pseudo]));
const available = (uid: string, p: string) =>
  t.as(uid, () => t.db.query<{ a: boolean }>('select public.is_pseudonym_available($1) a', [p])).then((r) => r.rows[0]!.a);

beforeAll(async () => {
  t = await createTestDb();
});

describe('parité interface ↔ base de données', () => {
  /** Tous les caractères de U+0000 à U+2FFF, plus des blocs à risque (pleine chasse, petites capitales…). */
  const codePoints = [
    ...Array.from({ length: 0x3000 }, (_, i) => i),
    ...Array.from({ length: 0x80 }, (_, i) => 0x1d00 + i),
    ...Array.from({ length: 0x60 }, (_, i) => 0xff00 + i),
    0x1d5ba, 0x1f600,
  ].filter((cp) => cp > 0x1f && !(cp >= 0xd800 && cp <= 0xdfff));

  it('l’alphabet accepté est EXACTEMENT le même côté client et côté serveur', async () => {
    const samples = codePoints.map((cp) => `ab${String.fromCodePoint(cp)}`);
    const res = await t.db.query<{ s: string; ok: boolean }>(
      `select s, (select pg_get_constraintdef(oid) from pg_constraint where conname = 'profiles_pseudonym_format') is not null as present,
              s ~ substring((select pg_get_constraintdef(oid) from pg_constraint where conname = 'profiles_pseudonym_format') from '''(.*)''') as ok
       from unnest($1::text[]) as s`,
      [samples],
    );
    const mismatches = res.rows
      .filter((r) => r.ok !== (validatePseudonym(r.s) === null))
      .map((r) => `U+${r.s.codePointAt(2)!.toString(16).toUpperCase().padStart(4, '0')} serveur=${r.ok}`);
    expect(mismatches).toEqual([]);
    // garde-fou : le test compare bien quelque chose
    expect(res.rows.filter((r) => r.ok).length).toBeGreaterThan(500);
  });

  it('la normalisation est identique côté client et côté serveur pour tout caractère autorisé', async () => {
    const allowed = codePoints.map((cp) => String.fromCodePoint(cp)).filter((ch) => validatePseudonym(`ab${ch}`) === null);
    const words = allowed.map((ch) => `Xy${ch}Z`);
    const res = await t.db.query<{ s: string; f: string }>('select s, public.pseudonym_fold(s) f from unnest($1::text[]) s', [words]);
    const mismatches = res.rows.filter((r) => r.f !== foldPseudonym(r.s)).map((r) => `${r.s}: serveur=${r.f} client=${foldPseudonym(r.s)}`);
    expect(mismatches).toEqual([]);
  });
});

describe('alphabet', () => {
  it.each([
    ['ɑdmin', 'alpha latin'],
    ['ɡuest', 'g phonétique'],
    ['admın', 'i sans point'],
    ['ʀoot', 'petite capitale R'],
    ['ɪnfo', 'petite capitale I'],
    ['ʙobo', 'petite capitale B'],
    ['ſupport', 's long'],
    ['ǀvan', 'lettre-clic'],
    ['aǆmin', 'digramme'],
    ['ĳsel', 'ligature ij'],
    ['ŀucas', 'l à point médian'],
    ['ǝric', 'e culbuté (sosie de ə)'],
    ['аdmin', 'cyrillique'],
    ['ｓｕｐｐｏｒｔ', 'pleine chasse'],
    ['١٢٣abc', 'chiffres non ASCII'],
    ['ᴀdmin', 'petite capitale (bloc phonétique)'],
  ])('refuse « %s » (%s), à la saisie et en base', async (pseudo) => {
    expect(validatePseudonym(pseudo)).toBe('invalid_characters');
    const u = await newUser();
    expect(await available(u, pseudo)).toBe(false);
    await expect(create(u, pseudo)).rejects.toThrow(/pseudonym_invalid/);
    await expect(
      t.db.query(`insert into public.profiles (id, pseudonym, region_code, avatar_key) values ($1, $2, 'CE', 'dev_starter_a')`, [u, pseudo]),
    ).rejects.toThrow(/profiles_pseudonym_format/);
  });

  it.each(['Ɓɔŋgɛ_ɗə', 'ƁƆŊGƐ', 'Ngə̀', 'Mbappé_237', 'Éloïse.K', 'Ŋgaoundéré', 'ʉɨƴa', 'Bjørn', 'Łukasz-2', 'Şükrü', 'Nguyễn'])(
    'accepte « %s »',
    async (pseudo) => {
      const expected = pseudo === 'Ngə̀' ? 'invalid_characters' : null; // accent combinant isolé : refusé
      expect(validatePseudonym(pseudo)).toBe(expected);
      if (expected) return;
      const u = await newUser();
      await create(u, pseudo);
    },
  );
});

describe('unicité insensible à la casse, aux accents et aux barres', () => {
  it.each([
    // (« Mbappé_237 » est déjà créé par le bloc « alphabet » : on part d'un nom neuf)
    ['Kaptué_77', ['KAPTUE_77', 'kaptue_77', 'Kaptuè_77', 'KÄPTÜÉ_77']],
    ['Bjørn_9', ['Bjorn_9', 'BJØRN_9', 'bjǿrn_9']],
    ['Łukasz', ['Lukasz', 'ŁUKASZ']],
    ['Đorđe', ['Dorde', 'Ðorde']],
    ['Ɨsa_1', ['Isa_1', 'ɨsa_1']],
  ])('« %s » bloque ses variantes', async (first, variants) => {
    await create(await newUser(), first);
    for (const v of variants) {
      const u = await newUser();
      expect(await available(u, v), v).toBe(false);
      await expect(create(u, v), v).rejects.toThrow(/pseudonym_taken/);
    }
  });

  it('les lettres camerounaises ne sont PAS ramenées aux lettres ordinaires (ɓ ≠ b, ŋ ≠ n)', async () => {
    await create(await newUser(), 'Ɓɔŋa_1');
    expect(await available(await newUser(), 'Bona_1')).toBe(true);
    expect(await available(await newUser(), 'ɓɔŋa_1')).toBe(false); // seule la casse diffère
  });

  it('la base refuse un doublon normalisé même hors des fonctions (écriture privilégiée)', async () => {
    const u = await newUser();
    await expect(
      t.db.query(`insert into public.profiles (id, pseudonym, region_code, avatar_key) values ($1, 'MBAPPE_237', 'CE', 'dev_starter_a')`, [u]),
    ).rejects.toThrow(/profiles_pseudonym_fold_key/);
  });

  it('un renommage vers une variante d’un pseudonyme pris est refusé', async () => {
    const u = await newUser();
    await create(u, 'Renom_V1');
    await expect(t.as(u, () => t.db.query(`select public.change_my_pseudonym('Bjorn_9')`))).rejects.toThrow(/pseudonym_taken/);
  });
});

describe('noms réservés : correspondance exacte après normalisation', () => {
  it.each(['admin', 'ADMIN', 'Ádmin', 'Ádmín', 'Modérateur', 'MODERATEUR', 'Suppört', 'Støff'.replace('ø', 'a')])(
    'refuse « %s »',
    async (pseudo) => {
      const u = await newUser();
      expect(await available(u, pseudo)).toBe(false);
      await expect(create(u, pseudo)).rejects.toThrow(/pseudonym_reserved/);
    },
  );

  it.each(['admin_237', 'Admin.Cmr', 'support-237', 'Adm1n', 'superadmin', 'staffeur'])('accepte « %s » (pas une correspondance exacte)', async (pseudo) => {
    const u = await newUser();
    expect(await available(u, pseudo)).toBe(true);
    await create(u, pseudo);
  });
});
