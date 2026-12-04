-- =============================================================================
-- Migration 0004 — Règles de pseudonyme DÉFINITIVES V1.0 (décision produit du 4/12/2026)
-- Voir docs/decisions/2026-12-04-regles-pseudonymes.md.
--   1. Alphabet : lettres latines (accents compris) et lettres camerounaises
--      (ɓ ɗ ə ɛ ɔ ŋ, ɨ ʉ ƴ et majuscules), chiffres ASCII. Les sosies visuels restés
--      autorisés par la migration 0003 (ɑ ɡ ɪ ʀ ʙ…, ı, ĸ, ſ, ŀ, ŉ, ĳ, ǆ, ǀ ǁ ǂ ǃ, ǝ…) sont refusés.
--   2. Unicité insensible à la casse, aux accents ET aux lettres barrées
--      (« Mbappé » = « MBAPPE », « Bjørn » = « Bjorn »).
--   3. Noms réservés interdits seulement en correspondance EXACTE après normalisation.
-- Doit rester identique à packages/shared/src/pseudonym.ts (PSEUDONYM_CHARSET, foldPseudonym).
-- Les migrations 0001 à 0003 ne sont pas modifiées.
-- Si des profils existants violent ces règles (doublon normalisé, sosie), la migration
-- ÉCHOUE volontairement : aucun pseudonyme n'est modifié silencieusement.
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- L'ancien index d'unicité (casse seule) disparaît avant de redéfinir la normalisation.
drop index public.profiles_pseudonym_lower_key;

-- Normalisation : accents retirés (NFD), lettres barrées ramenées à leur base, minuscules.
create or replace function public.pseudonym_fold(p text) returns text
language sql immutable strict parallel safe set search_path = '' as $$
  select lower(translate(
    regexp_replace(normalize(p, NFD), '[̀-ͯ]', '', 'g'),
    'øØłŁđĐħĦƀɃŧŦðÐɨƗʉɄ',
    'oollddhhbbttddiiuu'
  ))
$$;
revoke execute on function public.pseudonym_fold(text) from public, anon, authenticated;

-- Unicité garantie par la base sur la forme normalisée.
create unique index profiles_pseudonym_fold_key on public.profiles (public.pseudonym_fold(pseudonym));

-- Alphabet définitif (mêmes plages que PSEUDONYM_CHARSET).
alter table public.profiles drop constraint profiles_pseudonym_format;
alter table public.profiles add constraint profiles_pseudonym_format check (
  pseudonym ~ '^[A-Za-z0-9À-ÖØ-öø-ÿĀ-İĴ-ķĹ-ľŁ-ňŊ-žƀƁƆƊƏƐƗƳƴǍ-ǜǞ-ǣǦ-ǭǰǴǵǸ-țȞȟȦ-ȳɃɄɓɔɗəɛɨʉḀ-ẙẠ-ỹ][A-Za-z0-9À-ÖØ-öø-ÿĀ-İĴ-ķĹ-ľŁ-ňŊ-žƀƁƆƊƏƐƗƳƴǍ-ǜǞ-ǣǦ-ǭǰǴǵǸ-țȞȟȦ-ȳɃɄɓɔɗəɛɨʉḀ-ẙẠ-ỹ_.-]{2,19}$'
);

-- Contrôle commun : même alphabet, noms réservés exacts après normalisation,
-- disponibilité sur la forme normalisée.
create or replace function public._assert_pseudonym_allowed(p_pseudonym text, p_self uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_pseudonym is null
     or p_pseudonym !~ '^[A-Za-z0-9À-ÖØ-öø-ÿĀ-İĴ-ķĹ-ľŁ-ňŊ-žƀƁƆƊƏƐƗƳƴǍ-ǜǞ-ǣǦ-ǭǰǴǵǸ-țȞȟȦ-ȳɃɄɓɔɗəɛɨʉḀ-ẙẠ-ỹ][A-Za-z0-9À-ÖØ-öø-ÿĀ-İĴ-ķĹ-ľŁ-ňŊ-žƀƁƆƊƏƐƗƳƴǍ-ǜǞ-ǣǦ-ǭǰǴǵǸ-țȞȟȦ-ȳɃɄɓɔɗəɛɨʉḀ-ẙẠ-ỹ_.-]{2,19}$' then
    raise exception 'pseudonym_invalid' using errcode = '22023';
  end if;
  if public._is_reserved_pseudonym(p_pseudonym) then
    raise exception 'pseudonym_reserved' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p
             where public.pseudonym_fold(p.pseudonym) = public.pseudonym_fold(p_pseudonym)
               and p.id is distinct from p_self) then
    raise exception 'pseudonym_taken' using errcode = '23505';
  end if;
end $$;
revoke execute on function public._assert_pseudonym_allowed(text, uuid) from public, anon, authenticated;

-- Note : `create_my_profile` et `change_my_pseudonym` (migration 0003) traduisent déjà toute
-- violation d'unicité autre que la clé primaire en `pseudonym_taken` ; elles couvrent donc
-- le nouvel index sans modification.
