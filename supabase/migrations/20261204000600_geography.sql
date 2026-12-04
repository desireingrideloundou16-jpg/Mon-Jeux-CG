-- =============================================================================
-- Migration 0006 — Modèle géographique du Cameroun (bloc S6)
-- Cahier des charges : §5, §6, §19 ; voir docs/decisions/2026-12-04-modele-geographique.md.
--
-- Hiérarchie administrative : régions (10, existantes) → départements → arrondissements,
-- et localités rattachées à ce niveau. Destinations (villes, sites naturels, monuments,
-- lieux historiques, culturels, patrimoniaux) rattachées à une région et, si possible, à une
-- localité. Photographies et sources documentaires liées. Progression du joueur.
--
-- AUCUNE donnée géographique n'est insérée : ni département, ni localité, ni destination,
-- ni coordonnée. Le contenu sera saisi depuis le back-office à partir de sources vérifiées.
--
-- Sécurité :
--   - lecture publique : régions et unités administratives ; destinations, photos et sources
--     uniquement quand elles sont PUBLIÉES ;
--   - membres du back-office (modérateur +) : lecture de tout, brouillons compris ;
--   - écriture : rôle « admin » minimum, par RLS ; contraintes et déclencheurs valident tout
--     côté serveur ; chaque écriture est inscrite dans audit_logs (déclencheur).
--   - progression du joueur : lecture de la sienne ; écriture uniquement par fonction serveur.
-- Les migrations 0001 à 0005 ne sont pas modifiées.
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Utilitaires
-- ---------------------------------------------------------------------------

-- Texte acceptable : pas de caractère de contrôle (hors retour à la ligne et tabulation).
create function public._text_ok(p text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p is null or regexp_replace(p, '[\n\r\t]', '', 'g') !~ '[[:cntrl:]]'
$$;

-- Texte facultatif : null, ou non vide après suppression des espaces, borné et propre.
create function public._opt_text_ok(p text, p_max integer) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p is null or (btrim(p) <> '' and char_length(p) <= p_max and public._text_ok(p))
$$;

-- Garde-fou géographique : point dans le rectangle englobant du Cameroun (avec marge).
-- Ce n'est PAS un contrôle de frontière : il évite seulement les erreurs grossières
-- (latitude et longitude inversées, signe oublié…).
create function public._in_cameroon_bbox(p_lat numeric, p_lng numeric) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p_lat between 1.5 and 13.2 and p_lng between 8.3 and 16.3
$$;

-- Auteur et date des modifications (les valeurs fournies par le client sont ignorées).
create function public._stamp_content() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;

-- Journal d'audit de toute écriture sur le contenu géographique.
create function public._audit_content_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_id  text  := coalesce(v_row ->> 'id', v_row ->> 'code',
                          concat_ws(':', v_row ->> 'destination_id', v_row ->> 'source_id', v_row ->> 'topic'));
  v_details jsonb := '{}'::jsonb;
begin
  if tg_op = 'UPDATE' then
    v_details := jsonb_build_object('fields', coalesce((
      select jsonb_agg(k order by k) from jsonb_object_keys(v_new) k
      where k not in ('updated_at', 'updated_by') and v_new -> k is distinct from v_old -> k), '[]'::jsonb));
    if v_new ? 'status' and v_new -> 'status' is distinct from v_old -> 'status' then
      v_details := v_details || jsonb_build_object('from', v_old ->> 'status', 'to', v_new ->> 'status');
    end if;
  end if;
  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), tg_table_name || '.' || lower(tg_op), tg_table_name, v_id, v_details);
  return null;
end $$;

-- Fonctions pures utilisées par les contraintes CHECK : elles s'exécutent avec les droits de la
-- personne qui écrit (administrateur connecté), d'où le droit d'exécution pour `authenticated`.
revoke execute on function public._text_ok(text) from public, anon;
revoke execute on function public._opt_text_ok(text, integer) from public, anon;
revoke execute on function public._in_cameroon_bbox(numeric, numeric) from public, anon;
grant execute on function public._text_ok(text) to authenticated;
grant execute on function public._opt_text_ok(text, integer) to authenticated;
grant execute on function public._in_cameroon_bbox(numeric, numeric) to authenticated;
revoke execute on function public._stamp_content() from public, anon, authenticated;
revoke execute on function public._audit_content_change() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Sources documentaires (citées par les destinations, photos et coordonnées)
-- ---------------------------------------------------------------------------
create table public.content_sources (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('official', 'book', 'article', 'website', 'archive', 'interview', 'other')),
  title        text not null check (btrim(title) <> '' and char_length(title) <= 300 and public._text_ok(title)),
  author       text check (public._opt_text_ok(author, 200)),
  publisher    text check (public._opt_text_ok(publisher, 200)),
  -- Adresse web publique uniquement (https), jamais de javascript: ou data:.
  url          text check (url is null or (url ~ '^https://[^[:space:]<>"]+$' and char_length(url) <= 500)),
  published_on text check (public._opt_text_ok(published_on, 40)),
  accessed_on  date,
  -- Notes internes du back-office : jamais exposées aux joueurs (voir droits de colonnes).
  notes        text check (public._opt_text_ok(notes, 2000)),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid references auth.users (id) on delete set null,
  updated_by   uuid references auth.users (id) on delete set null
);

-- ---------------------------------------------------------------------------
-- Régions (existantes) : présentation bilingue, ordre, tracé pour la future carte
-- ---------------------------------------------------------------------------
alter table public.regions
  add column summary_fr         text check (public._opt_text_ok(summary_fr, 600)),
  add column summary_en         text check (public._opt_text_ok(summary_en, 600)),
  add column sort_order         integer not null default 0 check (sort_order between 0 and 999),
  -- Contour GeoJSON (Polygon / MultiPolygon) pour la carte interactive ; source obligatoire.
  add column boundary_geojson   jsonb check (boundary_geojson is null or (jsonb_typeof(boundary_geojson) = 'object'
                                   and boundary_geojson ->> 'type' in ('Polygon', 'MultiPolygon'))),
  add column boundary_source_id uuid references public.content_sources (id) on delete restrict,
  add column updated_at         timestamptz not null default now(),
  add constraint regions_boundary_sourced check (boundary_geojson is null or boundary_source_id is not null);
create trigger regions_updated_at before update on public.regions
  for each row execute function public.set_updated_at();
-- Les 10 régions sont des données de référence : ni ajout, ni suppression, code immuable.
create function public._regions_code_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.code is distinct from old.code then
    raise exception 'region_code_immutable' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public._regions_code_immutable() from public, anon, authenticated;
create trigger regions_code_immutable before update on public.regions
  for each row execute function public._regions_code_immutable();

-- ---------------------------------------------------------------------------
-- Départements et arrondissements
-- ---------------------------------------------------------------------------
create table public.departments (
  id          uuid primary key default gen_random_uuid(),
  region_code text not null references public.regions (code) on delete restrict,
  name_fr     text not null check (btrim(name_fr) <> '' and char_length(name_fr) <= 80 and public._text_ok(name_fr)),
  name_en     text not null check (btrim(name_en) <> '' and char_length(name_en) <= 80 and public._text_ok(name_en)),
  -- Chef-lieu (localité), facultatif.
  seat_locality_id uuid,
  source_id   uuid references public.content_sources (id) on delete restrict,
  sort_order  integer not null default 0 check (sort_order between 0 and 9999),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references auth.users (id) on delete set null,
  updated_by  uuid references auth.users (id) on delete set null
);
create unique index departments_region_name_key on public.departments (region_code, lower(name_fr));

create table public.arrondissements (
  id            uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments (id) on delete restrict,
  name_fr       text not null check (btrim(name_fr) <> '' and char_length(name_fr) <= 80 and public._text_ok(name_fr)),
  name_en       text not null check (btrim(name_en) <> '' and char_length(name_en) <= 80 and public._text_ok(name_en)),
  source_id     uuid references public.content_sources (id) on delete restrict,
  sort_order    integer not null default 0 check (sort_order between 0 and 9999),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid references auth.users (id) on delete set null,
  updated_by    uuid references auth.users (id) on delete set null
);
create unique index arrondissements_department_name_key on public.arrondissements (department_id, lower(name_fr));

-- ---------------------------------------------------------------------------
-- Localités (villes, villages…) rattachées à la hiérarchie administrative
-- ---------------------------------------------------------------------------
create table public.localities (
  id                    uuid primary key default gen_random_uuid(),
  kind                  text not null check (kind in ('city', 'town', 'village', 'neighbourhood', 'other')),
  region_code           text not null references public.regions (code) on delete restrict,
  department_id         uuid references public.departments (id) on delete restrict,
  arrondissement_id     uuid references public.arrondissements (id) on delete restrict,
  name_fr               text not null check (btrim(name_fr) <> '' and char_length(name_fr) <= 80 and public._text_ok(name_fr)),
  name_en               text not null check (btrim(name_en) <> '' and char_length(name_en) <= 80 and public._text_ok(name_en)),
  latitude              numeric(8, 5),
  longitude             numeric(8, 5),
  coordinates_source_id uuid references public.content_sources (id) on delete restrict,
  source_id             uuid references public.content_sources (id) on delete restrict,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references auth.users (id) on delete set null,
  updated_by            uuid references auth.users (id) on delete set null,
  -- Coordonnées : les deux ou aucune, dans le Cameroun, et toujours sourcées.
  constraint localities_coordinates_pair check ((latitude is null) = (longitude is null)),
  constraint localities_coordinates_bbox check (latitude is null or public._in_cameroon_bbox(latitude, longitude)),
  constraint localities_coordinates_sourced check (latitude is null or coordinates_source_id is not null)
);
create index localities_region_idx on public.localities (region_code);
create unique index localities_unique_name on public.localities
  (region_code, coalesce(arrondissement_id, department_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name_fr));

alter table public.departments add constraint departments_seat_fk
  foreign key (seat_locality_id) references public.localities (id) on delete set null;

-- Cohérence : arrondissement ⊂ département ⊂ région. Le département est déduit de
-- l'arrondissement s'il n'est pas fourni ; toute contradiction est refusée.
create function public._localities_check_hierarchy() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_dept   uuid;
  v_region text;
begin
  if new.arrondissement_id is not null then
    select a.department_id into v_dept from public.arrondissements a where a.id = new.arrondissement_id;
    if new.department_id is null then
      new.department_id := v_dept;
    elsif new.department_id <> v_dept then
      raise exception 'geo_hierarchy_mismatch' using errcode = '23514';
    end if;
  end if;
  if new.department_id is not null then
    select d.region_code into v_region from public.departments d where d.id = new.department_id;
    if v_region is distinct from new.region_code then
      raise exception 'geo_hierarchy_mismatch' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public._localities_check_hierarchy() from public, anon, authenticated;
create trigger localities_check_hierarchy before insert or update on public.localities
  for each row execute function public._localities_check_hierarchy();

-- Le chef-lieu d'un département doit appartenir à ce département.
create function public._departments_check_seat() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.seat_locality_id is not null and not exists (
       select 1 from public.localities l where l.id = new.seat_locality_id and l.department_id = new.id) then
    raise exception 'geo_hierarchy_mismatch' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public._departments_check_seat() from public, anon, authenticated;
create trigger departments_check_seat before insert or update on public.departments
  for each row execute function public._departments_check_seat();

-- Un département ou un arrondissement ne change pas de parent s'il a déjà des localités :
-- cela casserait la cohérence des rattachements existants.
create function public._geo_parent_locked() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Blocs IF imbriqués : PL/pgSQL n'évalue pas les AND en court-circuit, et chaque table
  -- n'a que sa propre colonne de rattachement.
  if tg_table_name = 'departments' then
    if new.region_code is distinct from old.region_code
       and exists (select 1 from public.localities l where l.department_id = old.id) then
      raise exception 'geo_hierarchy_locked' using errcode = '23514';
    end if;
  elsif tg_table_name = 'arrondissements' then
    if new.department_id is distinct from old.department_id
       and exists (select 1 from public.localities l where l.arrondissement_id = old.id) then
      raise exception 'geo_hierarchy_locked' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public._geo_parent_locked() from public, anon, authenticated;
create trigger departments_parent_locked before update on public.departments
  for each row execute function public._geo_parent_locked();
create trigger arrondissements_parent_locked before update on public.arrondissements
  for each row execute function public._geo_parent_locked();

-- ---------------------------------------------------------------------------
-- Destinations
-- ---------------------------------------------------------------------------
create table public.destinations (
  id              uuid primary key default gen_random_uuid(),
  -- Identifiant lisible et stable (adresses de la landing, liens de partage).
  slug            text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 60),
  region_code     text not null references public.regions (code) on delete restrict,
  locality_id     uuid references public.localities (id) on delete restrict,
  categories      text[] not null check (cardinality(categories) between 1 and 4
                    and categories <@ array['city', 'tourist_site', 'natural_site', 'monument',
                                            'historical_site', 'cultural_site', 'heritage_site']),
  name_fr         text check (public._opt_text_ok(name_fr, 80)),
  name_en         text check (public._opt_text_ok(name_en, 80)),
  summary_fr      text check (public._opt_text_ok(summary_fr, 600)),
  summary_en      text check (public._opt_text_ok(summary_en, 600)),
  history_fr      text check (public._opt_text_ok(history_fr, 5000)),
  history_en      text check (public._opt_text_ok(history_en, 5000)),
  culture_fr      text check (public._opt_text_ok(culture_fr, 5000)),
  culture_en      text check (public._opt_text_ok(culture_en, 5000)),
  tourism_fr      text check (public._opt_text_ok(tourism_fr, 5000)),
  tourism_en      text check (public._opt_text_ok(tourism_en, 5000)),
  environment_fr  text check (public._opt_text_ok(environment_fr, 5000)),
  environment_en  text check (public._opt_text_ok(environment_en, 5000)),
  latitude        numeric(8, 5),
  longitude       numeric(8, 5),
  coordinates_source_id uuid references public.content_sources (id) on delete restrict,
  -- Coordonnées vérifiées par une personne (et non seulement saisies).
  coordinates_verified  boolean not null default false,
  status          text not null default 'draft' check (status in ('draft', 'published', 'unpublished')),
  published_at    timestamptz,
  -- Parcours principal : étape (1, 2, 3…). Plusieurs destinations par étape = choix libre
  -- du joueur parmi elles. null = hors parcours principal (découverte libre).
  main_path_stage integer check (main_path_stage between 1 and 999),
  sort_order      integer not null default 0 check (sort_order between 0 and 9999),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references auth.users (id) on delete set null,
  updated_by      uuid references auth.users (id) on delete set null,
  constraint destinations_named check (name_fr is not null or name_en is not null),
  constraint destinations_coordinates_pair check ((latitude is null) = (longitude is null)),
  constraint destinations_coordinates_bbox check (latitude is null or public._in_cameroon_bbox(latitude, longitude)),
  constraint destinations_coordinates_sourced check (latitude is null or coordinates_source_id is not null),
  constraint destinations_verified_needs_coordinates check (not coordinates_verified or latitude is not null)
);
create index destinations_region_idx on public.destinations (region_code, main_path_stage, sort_order) where status = 'published';
create index destinations_locality_idx on public.destinations (locality_id);

create table public.destination_sources (
  destination_id uuid not null references public.destinations (id) on delete cascade,
  source_id      uuid not null references public.content_sources (id) on delete restrict,
  -- Partie de la fiche appuyée par la source.
  topic          text not null default 'general'
                   check (topic in ('general', 'history', 'culture', 'tourism', 'environment', 'coordinates')),
  created_at     timestamptz not null default now(),
  primary key (destination_id, source_id, topic)
);
create index destination_sources_source_idx on public.destination_sources (source_id);

create table public.destination_photos (
  id             uuid primary key default gen_random_uuid(),
  destination_id uuid not null references public.destinations (id) on delete cascade,
  -- Fichier du compartiment Storage « destinations » (jamais d'URL externe).
  storage_path   text not null unique check (storage_path ~ '^destinations/[a-z0-9-]{3,60}/[a-z0-9_-]{1,64}\.(webp|jpg|png)$'),
  alt_fr         text check (public._opt_text_ok(alt_fr, 200)),
  alt_en         text check (public._opt_text_ok(alt_en, 200)),
  caption_fr     text check (public._opt_text_ok(caption_fr, 300)),
  caption_en     text check (public._opt_text_ok(caption_en, 300)),
  credit         text check (public._opt_text_ok(credit, 200)),
  license        text check (public._opt_text_ok(license, 100)),
  source_id      uuid references public.content_sources (id) on delete restrict,
  -- Droits d'utilisation vérifiés par une personne (obligatoire pour publier).
  rights_verified boolean not null default false,
  is_cover       boolean not null default false,
  status         text not null default 'draft' check (status in ('draft', 'published', 'unpublished')),
  sort_order     integer not null default 0 check (sort_order between 0 and 9999),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  created_by     uuid references auth.users (id) on delete set null,
  updated_by     uuid references auth.users (id) on delete set null,
  -- Une photo publiée a des textes alternatifs bilingues, un crédit, une licence et des droits vérifiés.
  constraint destination_photos_publishable check (status <> 'published' or (
    rights_verified and alt_fr is not null and alt_en is not null and credit is not null and license is not null))
);
create unique index destination_photos_one_cover on public.destination_photos (destination_id) where is_cover;

-- Règles de publication d'une destination (vérifiées par la base, quel que soit le client).
create function public._destinations_publication() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'draft' and old.status is not null and old.status <> 'draft' then
    -- Une destination déjà publiée a pu être découverte : on la dépublie, on ne la remet pas en brouillon.
    raise exception 'destination_invalid_status' using errcode = '22023';
  end if;
  if new.status = 'published' then
    if new.name_fr is null or new.name_en is null or new.summary_fr is null or new.summary_en is null then
      raise exception 'destination_incomplete' using errcode = '23514';
    end if;
    if new.latitude is not null and not new.coordinates_verified then
      raise exception 'destination_coordinates_unverified' using errcode = '23514';
    end if;
    if not exists (select 1 from public.destination_sources s where s.destination_id = new.id) then
      raise exception 'destination_unsourced' using errcode = '23514';
    end if;
    if new.locality_id is not null and not exists (
         select 1 from public.localities l where l.id = new.locality_id and l.region_code = new.region_code) then
      raise exception 'geo_hierarchy_mismatch' using errcode = '23514';
    end if;
    if old.status is distinct from 'published' then
      new.published_at := now();
    end if;
  end if;
  return new;
end $$;
revoke execute on function public._destinations_publication() from public, anon, authenticated;
create trigger destinations_publication before insert or update on public.destinations
  for each row execute function public._destinations_publication();

-- La localité d'une destination est dans la même région (même en brouillon).
create function public._destinations_check_locality() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.locality_id is not null and not exists (
       select 1 from public.localities l where l.id = new.locality_id and l.region_code = new.region_code) then
    raise exception 'geo_hierarchy_mismatch' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public._destinations_check_locality() from public, anon, authenticated;
create trigger destinations_check_locality before insert or update of locality_id, region_code on public.destinations
  for each row execute function public._destinations_check_locality();

-- Une destination publiée garde au moins une source.
create function public._destination_sources_keep_one() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.destinations d where d.id = old.destination_id and d.status = 'published')
     and not exists (select 1 from public.destination_sources s
                     where s.destination_id = old.destination_id
                       and (s.source_id, s.topic) is distinct from (old.source_id, old.topic)) then
    raise exception 'destination_unsourced' using errcode = '23514';
  end if;
  return old;
end $$;
revoke execute on function public._destination_sources_keep_one() from public, anon, authenticated;
create trigger destination_sources_keep_one before delete on public.destination_sources
  for each row execute function public._destination_sources_keep_one();

-- Une localité ne change pas de région si une destination y est rattachée.
create function public._localities_region_locked() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.region_code is distinct from old.region_code
     and exists (select 1 from public.destinations d where d.locality_id = old.id) then
    raise exception 'geo_hierarchy_locked' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public._localities_region_locked() from public, anon, authenticated;
create trigger localities_region_locked before update on public.localities
  for each row execute function public._localities_region_locked();

-- ---------------------------------------------------------------------------
-- Progression du joueur (découvertes). L'achèvement (quiz réussi) sera écrit par le
-- futur moteur de quiz serveur (bloc S8) : aucune écriture client.
-- ---------------------------------------------------------------------------
create table public.player_destination_progress (
  player_id      uuid not null references public.profiles (id) on delete cascade,
  destination_id uuid not null references public.destinations (id) on delete restrict,
  discovered_at  timestamptz not null default now(),
  completed_at   timestamptz,
  best_score     integer check (best_score >= 0),
  primary key (player_id, destination_id)
);
create index player_destination_progress_destination_idx on public.player_destination_progress (destination_id);

-- Enregistre la découverte d'une destination PUBLIÉE par le joueur connecté (idempotent).
create function public.record_destination_discovery(p_destination_id uuid)
returns public.player_destination_progress
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.player_destination_progress;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.destinations where id = p_destination_id and status = 'published') then
    raise exception 'destination_not_available' using errcode = 'P0002';
  end if;
  insert into public.player_destination_progress (player_id, destination_id)
  values (v_uid, p_destination_id)
  on conflict (player_id, destination_id) do nothing;
  select * into v_row from public.player_destination_progress
  where player_id = v_uid and destination_id = p_destination_id;
  return v_row;
end $$;
revoke execute on function public.record_destination_discovery(uuid) from public, anon;
grant execute on function public.record_destination_discovery(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Horodatage, auteur et journal
-- ---------------------------------------------------------------------------
create trigger content_sources_stamp before insert or update on public.content_sources for each row execute function public._stamp_content();
create trigger departments_stamp before insert or update on public.departments for each row execute function public._stamp_content();
create trigger arrondissements_stamp before insert or update on public.arrondissements for each row execute function public._stamp_content();
create trigger localities_stamp before insert or update on public.localities for each row execute function public._stamp_content();
create trigger destinations_stamp before insert or update on public.destinations for each row execute function public._stamp_content();
create trigger destination_photos_stamp before insert or update on public.destination_photos for each row execute function public._stamp_content();

create trigger regions_audit after update on public.regions for each row execute function public._audit_content_change();
create trigger content_sources_audit after insert or update or delete on public.content_sources for each row execute function public._audit_content_change();
create trigger departments_audit after insert or update or delete on public.departments for each row execute function public._audit_content_change();
create trigger arrondissements_audit after insert or update or delete on public.arrondissements for each row execute function public._audit_content_change();
create trigger localities_audit after insert or update or delete on public.localities for each row execute function public._audit_content_change();
create trigger destinations_audit after insert or update or delete on public.destinations for each row execute function public._audit_content_change();
create trigger destination_sources_audit after insert or delete on public.destination_sources for each row execute function public._audit_content_change();
create trigger destination_photos_audit after insert or update or delete on public.destination_photos for each row execute function public._audit_content_change();

-- ---------------------------------------------------------------------------
-- Droits et politiques RLS
-- ---------------------------------------------------------------------------
alter table public.content_sources enable row level security;
alter table public.departments enable row level security;
alter table public.arrondissements enable row level security;
alter table public.localities enable row level security;
alter table public.destinations enable row level security;
alter table public.destination_sources enable row level security;
alter table public.destination_photos enable row level security;
alter table public.player_destination_progress enable row level security;

revoke all on table public.content_sources, public.departments, public.arrondissements, public.localities,
  public.destinations, public.destination_sources, public.destination_photos, public.player_destination_progress
  from anon, authenticated;

-- Colonnes de traçabilité et notes internes : jamais lisibles par les clients.
grant select (id, kind, title, author, publisher, url, published_on, accessed_on) on public.content_sources to anon, authenticated;
grant select (id, region_code, name_fr, name_en, seat_locality_id, source_id, sort_order) on public.departments to anon, authenticated;
grant select (id, department_id, name_fr, name_en, source_id, sort_order) on public.arrondissements to anon, authenticated;
grant select (id, kind, region_code, department_id, arrondissement_id, name_fr, name_en, latitude, longitude,
              coordinates_source_id, source_id) on public.localities to anon, authenticated;
grant select (id, slug, region_code, locality_id, categories, name_fr, name_en, summary_fr, summary_en, history_fr, history_en,
              culture_fr, culture_en, tourism_fr, tourism_en, environment_fr, environment_en, latitude, longitude,
              coordinates_source_id, coordinates_verified, status, published_at, main_path_stage, sort_order, updated_at)
  on public.destinations to anon, authenticated;
grant select on public.destination_sources to anon, authenticated;
grant select (id, destination_id, storage_path, alt_fr, alt_en, caption_fr, caption_en, credit, license, source_id,
              rights_verified, is_cover, status, sort_order) on public.destination_photos to anon, authenticated;
grant select on public.player_destination_progress to authenticated;

-- Écriture (RLS : rôle « admin » minimum). Les régions restent non modifiables directement
-- (comportement validé de la migration 0001) : fonction admin_update_region ci-dessous.
grant insert, update, delete on public.content_sources, public.departments, public.arrondissements, public.localities,
  public.destinations, public.destination_photos to authenticated;
grant insert, delete on public.destination_sources to authenticated;
-- Lecture des notes internes des sources : réservée au back-office, par une fonction dédiée plus tard.

-- Lecture publique (visiteurs) : publié uniquement.
create policy content_sources_read_public on public.content_sources for select to anon using (
  exists (select 1 from public.destination_sources ds join public.destinations d on d.id = ds.destination_id
          where ds.source_id = content_sources.id and d.status = 'published')
  or exists (select 1 from public.destination_photos p join public.destinations d on d.id = p.destination_id
             where p.source_id = content_sources.id and p.status = 'published' and d.status = 'published'));
create policy departments_read_public on public.departments for select to anon using (true);
create policy arrondissements_read_public on public.arrondissements for select to anon using (true);
create policy localities_read_public on public.localities for select to anon using (true);
create policy destinations_read_public on public.destinations for select to anon using (status = 'published');
create policy destination_sources_read_public on public.destination_sources for select to anon using (
  exists (select 1 from public.destinations d where d.id = destination_id and d.status = 'published'));
create policy destination_photos_read_public on public.destination_photos for select to anon using (
  status = 'published' and exists (select 1 from public.destinations d where d.id = destination_id and d.status = 'published'));

-- Comptes connectés : comme les visiteurs, plus tout le contenu pour le back-office (modérateur +).
create policy content_sources_read on public.content_sources for select to authenticated using (
  (select public.has_admin_role('moderator'))
  or exists (select 1 from public.destination_sources ds join public.destinations d on d.id = ds.destination_id
             where ds.source_id = content_sources.id and d.status = 'published')
  or exists (select 1 from public.destination_photos p join public.destinations d on d.id = p.destination_id
             where p.source_id = content_sources.id and p.status = 'published' and d.status = 'published'));
create policy departments_read on public.departments for select to authenticated using (true);
create policy arrondissements_read on public.arrondissements for select to authenticated using (true);
create policy localities_read on public.localities for select to authenticated using (true);
create policy destinations_read on public.destinations for select to authenticated using (
  status = 'published' or (select public.has_admin_role('moderator')));
create policy destination_sources_read on public.destination_sources for select to authenticated using (
  (select public.has_admin_role('moderator'))
  or exists (select 1 from public.destinations d where d.id = destination_id and d.status = 'published'));
create policy destination_photos_read on public.destination_photos for select to authenticated using (
  (select public.has_admin_role('moderator'))
  or (status = 'published' and exists (select 1 from public.destinations d where d.id = destination_id and d.status = 'published')));
create policy player_destination_progress_owner_read on public.player_destination_progress for select to authenticated
  using (player_id = (select auth.uid()));

-- Écriture : administrateurs uniquement.
create policy content_sources_admin_write on public.content_sources for all to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
create policy departments_admin_write on public.departments for all to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
create policy arrondissements_admin_write on public.arrondissements for all to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
create policy localities_admin_write on public.localities for all to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
create policy destinations_admin_insert on public.destinations for insert to authenticated
  with check ((select public.has_admin_role('admin')));
create policy destinations_admin_update on public.destinations for update to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
-- Seul un brouillon peut être supprimé : une destination publiée se dépublie.
create policy destinations_admin_delete on public.destinations for delete to authenticated
  using ((select public.has_admin_role('admin')) and status = 'draft');
create policy destination_sources_admin_write on public.destination_sources for all to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
create policy destination_photos_admin_write on public.destination_photos for all to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));

-- Présentation d'une région (les 10 régions ne sont ni ajoutées ni supprimées).
create function public.admin_update_region(
  p_code text, p_name_fr text, p_name_en text, p_summary_fr text, p_summary_en text, p_sort_order integer,
  p_boundary_geojson jsonb, p_boundary_source_id uuid
) returns public.regions
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.regions;
begin
  if not public.has_admin_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_name_fr is null or btrim(p_name_fr) = '' or char_length(p_name_fr) > 80 or not public._text_ok(p_name_fr)
     or p_name_en is null or btrim(p_name_en) = '' or char_length(p_name_en) > 80 or not public._text_ok(p_name_en) then
    raise exception 'geo_invalid_name' using errcode = '22023';
  end if;
  update public.regions set name_fr = btrim(p_name_fr), name_en = btrim(p_name_en),
    summary_fr = nullif(btrim(p_summary_fr), ''), summary_en = nullif(btrim(p_summary_en), ''),
    sort_order = coalesce(p_sort_order, 0), boundary_geojson = p_boundary_geojson, boundary_source_id = p_boundary_source_id
  where code = p_code returning * into v_row;
  if not found then
    raise exception 'region_not_found' using errcode = 'P0002';
  end if;
  return v_row;
end $$;
revoke execute on function public.admin_update_region(text, text, text, text, text, integer, jsonb, uuid) from public, anon;
grant execute on function public.admin_update_region(text, text, text, text, text, integer, jsonb, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Stockage des photographies (Supabase Storage). Ignoré si le schéma `storage` est absent
-- (tests locaux) : non couvert par les tests automatiques.
-- ---------------------------------------------------------------------------
do $storage$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'Schéma storage absent : compartiment « destinations » non créé (environnement de test).';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('destinations', 'destinations', true, 524288, array['image/webp', 'image/jpeg', 'image/png'])
  on conflict (id) do nothing;
  execute $p$
    create policy destinations_admin_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'destinations' and name like 'destinations/%' and (select public.has_admin_role('admin')))
  $p$;
  execute $p$
    create policy destinations_admin_update on storage.objects for update to authenticated
      using (bucket_id = 'destinations' and (select public.has_admin_role('admin')))
      with check (bucket_id = 'destinations' and name like 'destinations/%' and (select public.has_admin_role('admin')))
  $p$;
  execute $p$
    create policy destinations_admin_delete on storage.objects for delete to authenticated
      using (bucket_id = 'destinations' and (select public.has_admin_role('admin')))
  $p$;
end
$storage$;
