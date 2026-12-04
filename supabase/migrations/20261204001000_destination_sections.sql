-- =============================================================================
-- Migration 0010 — Rubriques complètes des destinations, coordonnées des destinations
-- cartographiées ou jouables, protection serveur des photographies publiées.
-- Voir docs/decisions/2026-12-04-rubriques-destinations.md.
--
-- 1. Douze rubriques, chacune en français ET en anglais (colonnes indépendantes) :
--      overview (présentation générale), history, geography, relief, climate,
--      environment (nature et environnement), wildlife (faune et flore), culture,
--      languages (langues et traditions), heritage (patrimoine), tourism,
--      places (lieux et sites remarquables).
--    Les quatre colonnes de S6 (history, culture, tourism, environment) SONT quatre de ces
--    rubriques : elles ne sont ni renommées, ni déplacées, ni supprimées. Aucune donnée n'est
--    copiée ni effacée ; huit paires de colonnes facultatives sont ajoutées.
--    Le résumé (summary_fr/en, obligatoire pour publier) fait partie de la présentation générale.
-- 2. Sources : les sources peuvent appuyer chacune des douze rubriques (sujets ajoutés).
-- 3. Coordonnées :
--      - destination ordinaire : coordonnées facultatives ; si présentes : source, vérification
--        humaine, emprise du Cameroun (règles S6 inchangées) ;
--      - destination CARTOGRAPHIÉE (on_map) ou du PARCOURS JOUABLE (main_path_stage) et publiée :
--        coordonnées obligatoires, sourcées, vérifiées, et situées dans le contour (sourcé)
--        de sa région. Contrôlé par la base, quel que soit le client.
--      - le moteur de quiz ne propose plus une destination qui ne remplit pas ces conditions.
-- 4. Photographies : une photo publiée ne peut pas être supprimée (déclencheur), ni son fichier
--    remplacé ou effacé dans Storage (politiques ; non testées localement : schéma absent).
--
-- Les migrations 0001 à 0009 ne sont pas modifiées. Exécutée une seule fois, dans l'ordre,
-- comme les précédentes. NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Rubriques
-- ---------------------------------------------------------------------------
alter table public.destinations
  add column overview_fr  text check (public._opt_text_ok(overview_fr, 5000)),
  add column overview_en  text check (public._opt_text_ok(overview_en, 5000)),
  add column geography_fr text check (public._opt_text_ok(geography_fr, 5000)),
  add column geography_en text check (public._opt_text_ok(geography_en, 5000)),
  add column relief_fr    text check (public._opt_text_ok(relief_fr, 5000)),
  add column relief_en    text check (public._opt_text_ok(relief_en, 5000)),
  add column climate_fr   text check (public._opt_text_ok(climate_fr, 5000)),
  add column climate_en   text check (public._opt_text_ok(climate_en, 5000)),
  add column wildlife_fr  text check (public._opt_text_ok(wildlife_fr, 5000)),
  add column wildlife_en  text check (public._opt_text_ok(wildlife_en, 5000)),
  add column languages_fr text check (public._opt_text_ok(languages_fr, 5000)),
  add column languages_en text check (public._opt_text_ok(languages_en, 5000)),
  add column heritage_fr  text check (public._opt_text_ok(heritage_fr, 5000)),
  add column heritage_en  text check (public._opt_text_ok(heritage_en, 5000)),
  add column places_fr    text check (public._opt_text_ok(places_fr, 5000)),
  add column places_en    text check (public._opt_text_ok(places_en, 5000)),
  -- Affichée sur la carte interactive (et donc jouable en découverte libre).
  add column on_map       boolean not null default false;

comment on column public.destinations.culture_fr is 'Rubrique « Culture » (coutumes, modes de vie, expressions culturelles).';
comment on column public.destinations.environment_fr is 'Rubrique « Nature et environnement » (écosystèmes, paysages, aires protégées, enjeux).';
comment on column public.destinations.on_map is 'Cartographiée : coordonnées obligatoires, sourcées, vérifiées et dans le contour de la région pour publier.';

grant select (overview_fr, overview_en, geography_fr, geography_en, relief_fr, relief_en, climate_fr, climate_en,
              wildlife_fr, wildlife_en, languages_fr, languages_en, heritage_fr, heritage_en, places_fr, places_en, on_map)
  on public.destinations to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Sujets des sources : une rubrique peut être appuyée par sa propre source
-- ---------------------------------------------------------------------------
alter table public.destination_sources drop constraint destination_sources_topic_check;
alter table public.destination_sources add constraint destination_sources_topic_check check (topic in (
  'general', 'overview', 'history', 'geography', 'relief', 'climate', 'environment', 'wildlife',
  'culture', 'languages', 'heritage', 'tourism', 'places', 'coordinates'));

-- ---------------------------------------------------------------------------
-- 3. Coordonnées des destinations cartographiées ou jouables
-- ---------------------------------------------------------------------------

-- Point (latitude, longitude) dans un Polygon / MultiPolygon GeoJSON (coordonnées [lng, lat]).
-- Règle pair-impair sur tous les anneaux d'un polygone (les trous sont exclus).
create function public._geojson_contains(p_geo jsonb, p_lat numeric, p_lng numeric) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v_polys  jsonb;
  v_poly   jsonb;
  v_ring   jsonb;
  v_inside boolean;
  v_n      integer;
  v_j      integer;
  xi numeric; yi numeric; xj numeric; yj numeric;
begin
  if p_geo is null or p_lat is null or p_lng is null then
    return false;
  end if;
  if p_geo ->> 'type' = 'Polygon' then
    v_polys := jsonb_build_array(p_geo -> 'coordinates');
  elsif p_geo ->> 'type' = 'MultiPolygon' then
    v_polys := p_geo -> 'coordinates';
  else
    return false;
  end if;
  for v_poly in select value from jsonb_array_elements(v_polys) loop
    v_inside := false;
    for v_ring in select value from jsonb_array_elements(v_poly) loop
      v_n := jsonb_array_length(v_ring);
      v_j := v_n - 1;
      for i in 0 .. v_n - 1 loop
        xi := (v_ring -> i ->> 0)::numeric;  yi := (v_ring -> i ->> 1)::numeric;
        xj := (v_ring -> v_j ->> 0)::numeric; yj := (v_ring -> v_j ->> 1)::numeric;
        if (yi > p_lat) <> (yj > p_lat) then
          if p_lng < (xj - xi) * (p_lat - yi) / (yj - yi) + xi then
            v_inside := not v_inside;
          end if;
        end if;
        v_j := i;
      end loop;
    end loop;
    if v_inside then
      return true;
    end if;
  end loop;
  return false;
end $$;
revoke execute on function public._geojson_contains(jsonb, numeric, numeric) from public, anon;
grant execute on function public._geojson_contains(jsonb, numeric, numeric) to authenticated;

-- Destination cartographiée ou du parcours jouable, publiée : coordonnées complètes, sourcées,
-- vérifiées, dans le contour sourcé de sa région. Contrôlé à la publication et à chaque
-- changement de coordonnées, de localisation, d'étape ou d'affichage sur la carte ; une
-- modification des seuls textes d'une fiche reste possible.
-- (Nom choisi pour s'exécuter APRÈS destinations_publication : ordre alphabétique.)
create function public._destinations_publication_map() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_boundary jsonb;
begin
  if new.status <> 'published' or not (new.on_map or new.main_path_stage is not null) then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'published'
     and (new.latitude, new.longitude, new.coordinates_source_id, new.coordinates_verified, new.on_map,
          new.main_path_stage, new.region_code, new.locality_id)
         is not distinct from
         (old.latitude, old.longitude, old.coordinates_source_id, old.coordinates_verified, old.on_map,
          old.main_path_stage, old.region_code, old.locality_id) then
    return new;
  end if;
  if new.latitude is null or new.longitude is null or new.coordinates_source_id is null or not new.coordinates_verified then
    raise exception 'destination_map_coordinates_required' using errcode = '23514';
  end if;
  select r.boundary_geojson into v_boundary from public.regions r where r.code = new.region_code;
  if v_boundary is null then
    raise exception 'destination_region_boundary_missing' using errcode = '23514';
  end if;
  if not public._geojson_contains(v_boundary, new.latitude, new.longitude) then
    raise exception 'destination_coordinates_outside_region' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public._destinations_publication_map() from public, anon, authenticated;
create trigger destinations_publication_map before insert or update on public.destinations
  for each row execute function public._destinations_publication_map();

-- Jouable = publiée, cartographiée ou dans le parcours, coordonnées vérifiées.
-- (Une ligne antérieure à cette migration qui ne respecte pas la règle n'est plus proposée.)
create function public._destination_playable(d public.destinations) returns boolean
language sql stable set search_path = '' as $$
  select d.status = 'published' and (d.on_map or d.main_path_stage is not null)
     and d.latitude is not null and d.coordinates_source_id is not null and d.coordinates_verified
$$;
revoke execute on function public._destination_playable(public.destinations) from public, anon, authenticated;

-- Même règle d'accès que S8 (parcours principal + choix libre), limitée aux destinations jouables.
create or replace function public._destination_accessible(p_player uuid, p_destination uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with cur as (
    select min(x.main_path_stage) as stage from public.destinations x
    where public._destination_playable(x) and x.main_path_stage is not null
      and not exists (
        select 1 from public.destinations y
        join public.player_destination_progress p on p.destination_id = y.id
        where p.player_id = p_player and p.completed_at is not null and y.main_path_stage = x.main_path_stage)
  )
  select coalesce((
    select public._destination_playable(d)
       and (d.main_path_stage is null or (select stage from cur) is null or d.main_path_stage <= (select stage from cur))
    from public.destinations d where d.id = p_destination), false)
$$;
revoke execute on function public._destination_accessible(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Photographies publiées : suppression refusée par la base
-- ---------------------------------------------------------------------------
-- Dépublier d'abord (par exemple si les droits sont retirés), puis supprimer.
-- Exception : suppression en cascade d'une destination brouillon (elle n'existe déjà plus).
create function public._destination_photos_keep_published() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'published' and exists (select 1 from public.destinations d where d.id = old.destination_id) then
    raise exception 'photo_published' using errcode = '42501';
  end if;
  return old;
end $$;
revoke execute on function public._destination_photos_keep_published() from public, anon, authenticated;
create trigger destination_photos_keep_published before delete on public.destination_photos
  for each row execute function public._destination_photos_keep_published();

-- Fichiers Storage d'une photo publiée : ni remplacés ni effacés. Ignoré si le schéma
-- `storage` est absent (tests locaux) : NON couvert par les tests automatiques.
do $storage$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'Schéma storage absent : politiques du compartiment « destinations » inchangées (environnement de test).';
    return;
  end if;
  execute 'drop policy if exists destinations_admin_update on storage.objects';
  execute 'drop policy if exists destinations_admin_delete on storage.objects';
  execute $p$
    create policy destinations_admin_update on storage.objects for update to authenticated
      using (bucket_id = 'destinations' and (select public.has_admin_role('admin'))
             and not exists (select 1 from public.destination_photos p where p.storage_path = name and p.status = 'published'))
      with check (bucket_id = 'destinations' and name like 'destinations/%' and (select public.has_admin_role('admin')))
  $p$;
  execute $p$
    create policy destinations_admin_delete on storage.objects for delete to authenticated
      using (bucket_id = 'destinations' and (select public.has_admin_role('admin'))
             and not exists (select 1 from public.destination_photos p where p.storage_path = name and p.status = 'published'))
  $p$;
end
$storage$;

-- ---------------------------------------------------------------------------
-- 5. Back-office : lecture (remplace les fonctions de la migration 0009, même signature)
-- ---------------------------------------------------------------------------
create or replace function public.admin_search_destinations(
  p_query text default null, p_region text default null, p_department uuid default null,
  p_arrondissement uuid default null, p_locality uuid default null, p_category text default null,
  p_status text default null, p_stage text default null, p_limit integer default 25, p_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_q      text := nullif(lower(btrim(coalesce(p_query, ''))), '');
  v_limit  integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_stage  integer;
  v_result jsonb;
begin
  perform public._require_role('moderator');
  if p_stage is not null and p_stage not in ('none', 'any', 'map') then
    if p_stage !~ '^[0-9]{1,3}$' then
      raise exception 'invalid_filter' using errcode = '22023';
    end if;
    v_stage := p_stage::integer;
  end if;
  if p_status is not null and p_status not in ('draft', 'published', 'unpublished') then
    raise exception 'invalid_filter' using errcode = '22023';
  end if;
  with filtered as (
    select d.*, l.name_fr as locality_name_fr, l.name_en as locality_name_en,
           l.department_id, l.arrondissement_id
    from public.destinations d
    left join public.localities l on l.id = d.locality_id
    where (v_q is null or strpos(lower(d.slug), v_q) > 0 or strpos(lower(coalesce(d.name_fr, '')), v_q) > 0
                       or strpos(lower(coalesce(d.name_en, '')), v_q) > 0)
      and (p_region is null or d.region_code = p_region)
      and (p_department is null or l.department_id = p_department)
      and (p_arrondissement is null or l.arrondissement_id = p_arrondissement)
      and (p_locality is null or d.locality_id = p_locality)
      and (p_category is null or p_category = any (d.categories))
      and (p_status is null or d.status = p_status)
      and (p_stage is null
           or (p_stage = 'none' and d.main_path_stage is null)
           or (p_stage = 'any' and d.main_path_stage is not null)
           or (p_stage = 'map' and d.on_map)
           or d.main_path_stage = v_stage)
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'limit', v_limit,
    'offset', v_offset,
    'items', coalesce((select jsonb_agg(x.item order by x.ord) from (
        select row_number() over (order by f.region_code, f.main_path_stage nulls last, f.sort_order, f.slug) as ord,
          jsonb_build_object(
            'id', f.id, 'slug', f.slug, 'region_code', f.region_code, 'locality_id', f.locality_id,
            'locality_name_fr', f.locality_name_fr, 'locality_name_en', f.locality_name_en,
            'department_id', f.department_id, 'arrondissement_id', f.arrondissement_id,
            'categories', to_jsonb(f.categories), 'name_fr', f.name_fr, 'name_en', f.name_en, 'status', f.status,
            'main_path_stage', f.main_path_stage, 'sort_order', f.sort_order, 'on_map', f.on_map,
            'has_coordinates', f.latitude is not null, 'coordinates_verified', f.coordinates_verified,
            'source_count', (select count(*) from public.destination_sources s where s.destination_id = f.id),
            'photo_count', (select count(*) from public.destination_photos p where p.destination_id = f.id),
            'photo_unverified_count', (select count(*) from public.destination_photos p
                                       where p.destination_id = f.id and not p.rights_verified),
            'created_at', f.created_at, 'updated_at', f.updated_at, 'published_at', f.published_at) as item
        from filtered f
        order by f.region_code, f.main_path_stage nulls last, f.sort_order, f.slug
        limit v_limit offset v_offset) x), '[]'::jsonb))
  into v_result;
  return v_result;
end $$;

create or replace function public.admin_main_path_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_role('moderator');
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'slug', d.slug, 'region_code', d.region_code, 'name_fr', d.name_fr, 'name_en', d.name_en,
      'status', d.status, 'main_path_stage', d.main_path_stage, 'sort_order', d.sort_order,
      'coordinates_verified', d.latitude is not null and d.coordinates_source_id is not null and d.coordinates_verified)
      order by d.main_path_stage, d.sort_order, d.slug)
    from public.destinations d where d.main_path_stage is not null), '[]'::jsonb);
end $$;

-- Contour de région chargé ? (pour expliquer, dans la fiche, pourquoi la cartographie est refusée)
create function public.admin_regions_with_boundary() returns text[]
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_role('moderator');
  return coalesce((select array_agg(code order by code) from public.regions where boundary_geojson is not null), '{}');
end $$;
revoke execute on function public.admin_regions_with_boundary() from public, anon;
grant execute on function public.admin_regions_with_boundary() to authenticated;
