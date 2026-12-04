-- =============================================================================
-- Migration 0003 — Durcissement des pseudonymes et de la création de profil
-- Revue technique du 4/12/2026. Défauts corrigés :
--   1. Noms réservés contournables par accents (« Ádmin »), lettres d'autres alphabets
--      (« аdmin » en cyrillique) ou caractères pleine chasse (« ｓｕｐｐｏｒｔ »).
--   2. Noms réservés contrôlés seulement dans les fonctions, pas par la base elle-même.
--   3. Conflits simultanés (même compte, même pseudonyme) renvoyés comme erreurs brutes
--      au lieu des codes métier ; paramètre de langue NULL mal signalé.
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Alphabet autorisé : lettres latines (avec accents et lettres de l'alphabet général
-- des langues camerounaises : ɓ ɗ ə ɛ ɔ ŋ …) et chiffres ASCII.
-- Exclut les alphabets permettant des sosies visuels (cyrillique, grec, pleine chasse)
-- et les chiffres non ASCII. Doit rester aligné avec packages/shared/src/pseudonym.ts.
--   A-Z a-z, U+00C0–U+00D6, U+00D8–U+00F6, U+00F8–U+024F (Latin-1, Latin étendu A et B),
--   U+0250–U+02AF (API), U+1E00–U+1EFF (Latin étendu additionnel).
-- ---------------------------------------------------------------------------
alter table public.profiles drop constraint profiles_pseudonym_format;
alter table public.profiles add constraint profiles_pseudonym_format check (
  pseudonym ~ '^[A-Za-z0-9À-ÖØ-öø-ʯḀ-ỿ][A-Za-z0-9À-ÖØ-öø-ʯḀ-ỿ_.-]{2,19}$'
);

-- Forme de comparaison : minuscules et sans accents (« Ádmin » → « admin »).
create function public.pseudonym_fold(p text) returns text
language sql immutable strict parallel safe set search_path = '' as $$
  select lower(regexp_replace(normalize(p, NFD), '[̀-ͯ]', '', 'g'))
$$;
revoke execute on function public.pseudonym_fold(text) from public, anon, authenticated;

-- Vrai si le pseudonyme correspond à un nom réservé, accents et casse ignorés.
create function public._is_reserved_pseudonym(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.reserved_pseudonyms r
    where public.pseudonym_fold(r.pseudonym_lower) = public.pseudonym_fold(p)
  )
$$;
revoke execute on function public._is_reserved_pseudonym(text) from public, anon, authenticated;

-- Garantie au niveau de la BASE : aucune écriture (fonction, back-office futur, accès
-- privilégié) ne peut enregistrer un nom réservé.
create function public._profiles_reject_reserved() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public._is_reserved_pseudonym(new.pseudonym) then
    raise exception 'pseudonym_reserved' using errcode = '22023';
  end if;
  return new;
end $$;
revoke execute on function public._profiles_reject_reserved() from public, anon, authenticated;
create trigger profiles_reject_reserved
  before insert or update of pseudonym on public.profiles
  for each row execute function public._profiles_reject_reserved();

-- ---------------------------------------------------------------------------
-- Contrôle commun (retour immédiat avec un code métier précis)
-- ---------------------------------------------------------------------------
create or replace function public._assert_pseudonym_allowed(p_pseudonym text, p_self uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_pseudonym is null
     or p_pseudonym !~ '^[A-Za-z0-9À-ÖØ-öø-ʯḀ-ỿ][A-Za-z0-9À-ÖØ-öø-ʯḀ-ỿ_.-]{2,19}$' then
    raise exception 'pseudonym_invalid' using errcode = '22023';
  end if;
  if public._is_reserved_pseudonym(p_pseudonym) then
    raise exception 'pseudonym_reserved' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p
             where lower(p.pseudonym) = lower(p_pseudonym) and p.id is distinct from p_self) then
    raise exception 'pseudonym_taken' using errcode = '23505';
  end if;
end $$;
revoke execute on function public._assert_pseudonym_allowed(text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Création du profil : mêmes règles, plus la traduction des conflits simultanés.
-- Deux requêtes concurrentes passent toutes deux les vérifications préalables ;
-- la clé primaire (un profil par compte, donc un seul pack de bienvenue) et l'index
-- unique du pseudonyme tranchent, et l'échec est renvoyé avec le bon code métier.
-- ---------------------------------------------------------------------------
create or replace function public.create_my_profile(
  p_pseudonym text, p_region_code text, p_locale text, p_avatar_key text
) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid        uuid := auth.uid();
  v_pseudo     text := btrim(p_pseudonym);
  v_profile    public.profiles;
  v_constraint text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'profile_already_exists' using errcode = '23505';
  end if;
  perform public._assert_pseudonym_allowed(v_pseudo, v_uid);
  if p_region_code is null or not exists (select 1 from public.regions where code = p_region_code) then
    raise exception 'invalid_region' using errcode = '22023';
  end if;
  if p_locale is null or p_locale not in ('fr', 'en') then
    raise exception 'invalid_locale' using errcode = '22023';
  end if;
  if p_avatar_key is null or not exists (select 1 from public.avatar_catalog a
                 where a.key = p_avatar_key and a.is_starter and a.is_active) then
    raise exception 'invalid_avatar' using errcode = '22023';
  end if;

  begin
    insert into public.profiles (id, pseudonym, region_code, locale, avatar_key, welcome_pack_granted_at)
    values (v_uid, v_pseudo, p_region_code, p_locale, p_avatar_key, now())
    returning * into v_profile;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'profiles_pkey' then
      raise exception 'profile_already_exists' using errcode = '23505';
    end if;
    raise exception 'pseudonym_taken' using errcode = '23505';
  end;
  return v_profile;
end $$;
revoke execute on function public.create_my_profile(text, text, text, text) from public, anon;
grant execute on function public.create_my_profile(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Changement de pseudonyme : traduction du conflit simultané (même nouveau pseudonyme).
-- ---------------------------------------------------------------------------
create or replace function public.change_my_pseudonym(p_new text)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid      uuid := auth.uid();
  v_new      text := btrim(p_new);
  v_profile  public.profiles;
  v_cooldown integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  if v_new = v_profile.pseudonym then
    raise exception 'pseudonym_unchanged' using errcode = '22023';
  end if;

  select coalesce((value #>> '{}')::integer, 30) into v_cooldown
  from public.app_settings where key = 'pseudonym_change_cooldown_days';
  v_cooldown := coalesce(v_cooldown, 30);
  if v_profile.pseudonym_changed_at is not null
     and now() < v_profile.pseudonym_changed_at + make_interval(days => v_cooldown) then
    raise exception 'pseudonym_cooldown' using errcode = '22023';
  end if;

  perform public._assert_pseudonym_allowed(v_new, v_uid);

  begin
    insert into public.pseudonym_history (profile_id, old_pseudonym, new_pseudonym)
    values (v_uid, v_profile.pseudonym, v_new);
    update public.profiles set pseudonym = v_new, pseudonym_changed_at = now()
    where id = v_uid returning * into v_profile;
  exception when unique_violation then
    raise exception 'pseudonym_taken' using errcode = '23505';
  end;
  return v_profile;
end $$;
revoke execute on function public.change_my_pseudonym(text) from public, anon;
grant execute on function public.change_my_pseudonym(text) to authenticated;
