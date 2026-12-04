-- =============================================================================
-- Migration 0005 — Catalogue des personnages de départ (back-office + choix du joueur)
-- Cahier des charges : §19.3, §19.4. Voir docs/decisions/2026-12-04-personnages-de-depart.md.
--
-- La table `avatar_catalog` (migration 0001) est ENRICHIE, pas remplacée : `profiles.avatar_key`
-- la référence déjà. Une ligne = un personnage de base (corps). Les futurs éléments de
-- personnalisation (coiffures, tenues, accessoires, cosmétiques régionaux ou d'événement)
-- iront dans des tables séparées, liées à ce personnage ; rien n'est créé ici pour eux.
--
-- Règles :
--   - statut : brouillon (draft) → actif (active) ↔ inactif (inactive). Seuls les actifs sont
--     proposés aux joueurs. `is_active` (colonne d'origine) reste synchronisé par déclencheur ;
--   - écriture UNIQUEMENT par les fonctions admin_* (rôle « admin » minimum), journalisées ;
--   - lecture : joueurs = personnages actifs ; membres du back-office = tout le catalogue ;
--   - aucun personnage n'est supprimé (les profils le référencent) : on le désactive ;
--   - un joueur dont le personnage est désactivé GARDE son profil et sa progression.
-- Les migrations 0001 à 0004 ne sont pas modifiées.
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Colonnes
-- ---------------------------------------------------------------------------
alter table public.avatar_catalog
  add column status         text,
  add column name_fr        text,
  add column name_en        text,
  add column description_fr text,
  add column description_en text,
  -- Présentation du personnage (sert aussi à la compatibilité des futures tenues). Facultative.
  add column presentation   text check (presentation in ('feminine', 'masculine', 'neutral')),
  -- Chemins dans le compartiment Storage « avatars » (jamais d'URL externe arbitraire).
  add column image_path     text check (image_path ~ '^starters/[a-z0-9_-]{1,40}/[a-z0-9_-]{1,64}\.(webp|png|jpg)$'),
  add column model_path     text check (model_path ~ '^starters/[a-z0-9_-]{1,40}/[a-z0-9_-]{1,64}\.glb$'),
  add column sort_order     integer not null default 0 check (sort_order between 0 and 9999),
  add column updated_at     timestamptz not null default now(),
  add column created_by     uuid references auth.users (id) on delete set null,
  add column updated_by     uuid references auth.users (id) on delete set null,
  add constraint avatar_catalog_name_fr_len check (name_fr is null or char_length(name_fr) between 1 and 40),
  add constraint avatar_catalog_name_en_len check (name_en is null or char_length(name_en) between 1 and 40),
  add constraint avatar_catalog_desc_fr_len check (description_fr is null or char_length(description_fr) <= 280),
  add constraint avatar_catalog_desc_en_len check (description_en is null or char_length(description_en) <= 280);

-- Lignes existantes : le statut reprend l'ancien indicateur.
update public.avatar_catalog set status = case when is_active then 'active' else 'inactive' end;
alter table public.avatar_catalog
  alter column status set not null,
  add constraint avatar_catalog_status check (status in ('draft', 'active', 'inactive'));

create index avatar_catalog_starters_idx on public.avatar_catalog (sort_order, key) where is_starter and is_active;

-- `status` fait foi ; `is_active` (utilisé par create_my_profile et la RLS d'origine) le suit.
-- Une écriture qui ne fournit que `is_active` (données de développement, anciens tests) reste comprise.
create function public._avatar_catalog_sync_status() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status is null then
      new.status := case when new.is_active then 'active' else 'inactive' end;
    end if;
  elsif new.status is not distinct from old.status and new.is_active is distinct from old.is_active then
    new.status := case when new.is_active then 'active' else 'inactive' end;
  end if;
  new.is_active := new.status = 'active';
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public._avatar_catalog_sync_status() from public, anon, authenticated;
create trigger avatar_catalog_sync_status before insert or update on public.avatar_catalog
  for each row execute function public._avatar_catalog_sync_status();

-- La clé est la référence des profils : elle ne change jamais.
create function public._avatar_catalog_key_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'avatar_key_immutable' using errcode = '42501';
end $$;
revoke execute on function public._avatar_catalog_key_immutable() from public, anon, authenticated;
create trigger avatar_catalog_key_immutable before update of key on public.avatar_catalog
  for each row when (new.key is distinct from old.key) execute function public._avatar_catalog_key_immutable();

-- ---------------------------------------------------------------------------
-- Accès : lecture seule pour les clients, colonnes de traçabilité exclues.
-- ---------------------------------------------------------------------------
revoke all on table public.avatar_catalog from anon, authenticated;
grant select (key, is_starter, is_active, status, name_fr, name_en, description_fr, description_en,
              presentation, image_path, model_path, sort_order, created_at, updated_at)
  on table public.avatar_catalog to anon, authenticated;
drop policy avatar_catalog_public_read on public.avatar_catalog;
-- Visiteurs et joueurs : personnages actifs seulement. Back-office : tout, brouillons compris.
-- Deux politiques : `has_admin_role` n'est pas exécutable par le rôle anon.
create policy avatar_catalog_read_public on public.avatar_catalog for select to anon
  using (is_active);
create policy avatar_catalog_read_signed_in on public.avatar_catalog for select to authenticated
  using (is_active or (select public.has_admin_role('moderator')));

-- ---------------------------------------------------------------------------
-- Validation commune (mêmes règles que packages/shared/src/characters.ts)
-- ---------------------------------------------------------------------------
create function public._avatar_clean(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(btrim(p), '')
$$;
revoke execute on function public._avatar_clean(text) from public, anon, authenticated;

create function public._avatar_validate(
  p_name_fr text, p_name_en text, p_desc_fr text, p_desc_en text,
  p_presentation text, p_image_path text, p_model_path text, p_sort_order integer
) returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_name_fr is null or p_name_en is null
     or char_length(p_name_fr) > 40 or char_length(p_name_en) > 40
     or p_name_fr ~ '[[:cntrl:]<>]' or p_name_en ~ '[[:cntrl:]<>]' then
    raise exception 'avatar_invalid_name' using errcode = '22023';
  end if;
  if char_length(coalesce(p_desc_fr, '')) > 280 or char_length(coalesce(p_desc_en, '')) > 280
     or coalesce(p_desc_fr, '') ~ '[<>]' or coalesce(p_desc_en, '') ~ '[<>]'
     or regexp_replace(coalesce(p_desc_fr, '') || coalesce(p_desc_en, ''), '[\n\t]', '', 'g') ~ '[[:cntrl:]]' then
    raise exception 'avatar_invalid_description' using errcode = '22023';
  end if;
  if p_presentation is not null and p_presentation not in ('feminine', 'masculine', 'neutral') then
    raise exception 'avatar_invalid_presentation' using errcode = '22023';
  end if;
  if p_image_path is not null and p_image_path !~ '^starters/[a-z0-9_-]{1,40}/[a-z0-9_-]{1,64}\.(webp|png|jpg)$' then
    raise exception 'avatar_invalid_image' using errcode = '22023';
  end if;
  if p_model_path is not null and p_model_path !~ '^starters/[a-z0-9_-]{1,40}/[a-z0-9_-]{1,64}\.glb$' then
    raise exception 'avatar_invalid_model' using errcode = '22023';
  end if;
  if p_sort_order is null or p_sort_order < 0 or p_sort_order > 9999 then
    raise exception 'avatar_invalid_sort_order' using errcode = '22023';
  end if;
end $$;
revoke execute on function public._avatar_validate(text, text, text, text, text, text, text, integer) from public, anon, authenticated;

-- Garde-fou : les nouveaux joueurs doivent toujours pouvoir créer leur profil.
create function public._assert_active_starter_remains() returns void
language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from public.avatar_catalog where is_starter and is_active) then
    raise exception 'avatar_last_active_starter' using errcode = '22023';
  end if;
end $$;
revoke execute on function public._assert_active_starter_remains() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Fonctions du back-office (rôle « admin » minimum)
-- ---------------------------------------------------------------------------
create function public.admin_create_avatar(
  p_key text, p_name_fr text, p_name_en text, p_description_fr text, p_description_en text,
  p_presentation text, p_image_path text, p_model_path text, p_is_starter boolean, p_sort_order integer
) returns public.avatar_catalog
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.avatar_catalog;
  v_key text := lower(btrim(p_key));
begin
  if not public.has_admin_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_key is null or v_key !~ '^[a-z0-9_-]{1,40}$' then
    raise exception 'avatar_invalid_key' using errcode = '22023';
  end if;
  perform public._avatar_validate(public._avatar_clean(p_name_fr), public._avatar_clean(p_name_en),
    public._avatar_clean(p_description_fr), public._avatar_clean(p_description_en),
    public._avatar_clean(p_presentation), public._avatar_clean(p_image_path), public._avatar_clean(p_model_path), p_sort_order);
  begin
    insert into public.avatar_catalog (key, status, is_starter, name_fr, name_en, description_fr, description_en,
      presentation, image_path, model_path, sort_order, created_by, updated_by)
    values (v_key, 'draft', coalesce(p_is_starter, true), public._avatar_clean(p_name_fr), public._avatar_clean(p_name_en),
      public._avatar_clean(p_description_fr), public._avatar_clean(p_description_en), public._avatar_clean(p_presentation),
      public._avatar_clean(p_image_path), public._avatar_clean(p_model_path), p_sort_order, auth.uid(), auth.uid())
    returning * into v_row;
  exception when unique_violation then
    raise exception 'avatar_key_taken' using errcode = '23505';
  end;
  perform public._audit('avatar.created', 'avatar', v_key,
    jsonb_build_object('status', 'draft', 'is_starter', v_row.is_starter));
  return v_row;
end $$;

create function public.admin_update_avatar(
  p_key text, p_name_fr text, p_name_en text, p_description_fr text, p_description_en text,
  p_presentation text, p_image_path text, p_model_path text, p_is_starter boolean, p_sort_order integer
) returns public.avatar_catalog
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.avatar_catalog;
  v_new public.avatar_catalog;
  v_changed text[];
begin
  if not public.has_admin_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_old from public.avatar_catalog where key = p_key for update;
  if not found then
    raise exception 'avatar_not_found' using errcode = 'P0002';
  end if;
  perform public._avatar_validate(public._avatar_clean(p_name_fr), public._avatar_clean(p_name_en),
    public._avatar_clean(p_description_fr), public._avatar_clean(p_description_en),
    public._avatar_clean(p_presentation), public._avatar_clean(p_image_path), public._avatar_clean(p_model_path), p_sort_order);
  -- Un personnage actif doit garder son visuel (il est montré aux joueurs).
  if v_old.status = 'active' and public._avatar_clean(p_image_path) is null then
    raise exception 'avatar_incomplete' using errcode = '22023';
  end if;

  update public.avatar_catalog set
    name_fr = public._avatar_clean(p_name_fr), name_en = public._avatar_clean(p_name_en),
    description_fr = public._avatar_clean(p_description_fr), description_en = public._avatar_clean(p_description_en),
    presentation = public._avatar_clean(p_presentation), image_path = public._avatar_clean(p_image_path),
    model_path = public._avatar_clean(p_model_path), is_starter = coalesce(p_is_starter, v_old.is_starter),
    sort_order = p_sort_order, updated_by = auth.uid()
  where key = p_key returning * into v_new;

  if v_old.is_starter and v_old.is_active and not v_new.is_starter then
    perform public._assert_active_starter_remains();
  end if;

  select array_agg(f) into v_changed from unnest(array['name_fr', 'name_en', 'description_fr', 'description_en',
    'presentation', 'image_path', 'model_path', 'is_starter', 'sort_order']) f
  where to_jsonb(v_old) -> f is distinct from to_jsonb(v_new) -> f;
  perform public._audit('avatar.updated', 'avatar', p_key, jsonb_build_object('fields', coalesce(to_jsonb(v_changed), '[]'::jsonb)));
  return v_new;
end $$;

create function public.admin_set_avatar_status(p_key text, p_status text) returns public.avatar_catalog
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.avatar_catalog;
  v_new public.avatar_catalog;
begin
  if not public.has_admin_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Retour au brouillon interdit : un personnage déjà proposé peut avoir été choisi.
  if p_status is null or p_status not in ('active', 'inactive') then
    raise exception 'avatar_invalid_status' using errcode = '22023';
  end if;
  select * into v_old from public.avatar_catalog where key = p_key for update;
  if not found then
    raise exception 'avatar_not_found' using errcode = 'P0002';
  end if;
  if v_old.status = p_status then
    return v_old;
  end if;
  if p_status = 'active' and (v_old.name_fr is null or v_old.name_en is null or v_old.image_path is null) then
    raise exception 'avatar_incomplete' using errcode = '22023';
  end if;

  update public.avatar_catalog set status = p_status, updated_by = auth.uid() where key = p_key returning * into v_new;
  if v_old.is_starter and v_old.is_active then
    perform public._assert_active_starter_remains();
  end if;
  perform public._audit('avatar.status_changed', 'avatar', p_key,
    jsonb_build_object('from', v_old.status, 'to', p_status));
  return v_new;
end $$;

revoke execute on function public.admin_create_avatar(text, text, text, text, text, text, text, text, boolean, integer) from public, anon;
revoke execute on function public.admin_update_avatar(text, text, text, text, text, text, text, text, boolean, integer) from public, anon;
revoke execute on function public.admin_set_avatar_status(text, text) from public, anon;
grant execute on function public.admin_create_avatar(text, text, text, text, text, text, text, text, boolean, integer) to authenticated;
grant execute on function public.admin_update_avatar(text, text, text, text, text, text, text, text, boolean, integer) to authenticated;
grant execute on function public.admin_set_avatar_status(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Joueur : changer SON personnage parmi les personnages de départ actifs.
-- Aucune écriture directe sur profiles.avatar_key n'est accordée aux clients.
-- ---------------------------------------------------------------------------
create function public.change_my_avatar(p_avatar_key text) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := auth.uid();
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  if p_avatar_key is null or not exists (select 1 from public.avatar_catalog a
               where a.key = p_avatar_key and a.is_starter and a.is_active) then
    raise exception 'invalid_avatar' using errcode = '22023';
  end if;
  if v_profile.avatar_key <> p_avatar_key then
    update public.profiles set avatar_key = p_avatar_key where id = v_uid returning * into v_profile;
  end if;
  return v_profile;
end $$;
revoke execute on function public.change_my_avatar(text) from public, anon;
grant execute on function public.change_my_avatar(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Stockage des visuels (Supabase Storage). Bloc ignoré si le schéma `storage` est absent
-- (tests locaux PGlite) : il n'est donc PAS couvert par les tests automatiques.
-- Compartiment public en lecture ; écriture réservée aux administrateurs, sous « starters/ ».
-- Limite de 1 Mo par fichier (portraits : 300 Ko conseillés, contrôlés par le back-office).
-- ---------------------------------------------------------------------------
do $storage$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'Schéma storage absent : compartiment « avatars » non créé (environnement de test).';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', true, 1048576, array['image/webp', 'image/png', 'image/jpeg', 'model/gltf-binary'])
  on conflict (id) do nothing;
  execute $p$
    create policy avatars_admin_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and name like 'starters/%' and (select public.has_admin_role('admin')))
  $p$;
  execute $p$
    create policy avatars_admin_update on storage.objects for update to authenticated
      using (bucket_id = 'avatars' and (select public.has_admin_role('admin')))
      with check (bucket_id = 'avatars' and name like 'starters/%' and (select public.has_admin_role('admin')))
  $p$;
  execute $p$
    create policy avatars_admin_delete on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and (select public.has_admin_role('admin')))
  $p$;
end
$storage$;
