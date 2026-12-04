-- =============================================================================
-- Migration 0009 — Gestion des destinations dans le back-office (bloc « destinations »)
-- Voir docs/decisions/2026-12-04-destinations-back-office.md.
--
-- Le modèle, les règles de publication, les droits d'écriture (RLS, rôle « admin ») et le
-- journal d'audit des destinations existent depuis la migration 0006 et ne changent pas.
-- Cette migration n'ajoute AUCUNE table ni colonne : seulement des fonctions de LECTURE
-- pour le back-office (modérateur et plus), qui ont besoin de jointures ou de données que
-- les clients ne lisent pas directement :
--   - admin_search_destinations : recherche paginée (total exact) avec filtres par région,
--     département, arrondissement, localité (via la localité), catégorie, statut et étape ;
--   - admin_destination_usage : questions et progression des joueurs liées (effet d'une
--     dépublication ou d'une suppression ; la progression des joueurs n'est pas lisible
--     autrement par le back-office) ;
--   - admin_main_path_overview : toutes les destinations du parcours principal, par étape.
-- Les migrations 0001 à 0008 ne sont pas modifiées.
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- Recherche paginée. p_stage : null (toutes), 'none' (hors parcours), 'any' (dans le parcours)
-- ou un numéro d'étape.
create function public.admin_search_destinations(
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
  if p_stage is not null and p_stage not in ('none', 'any') then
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
            'main_path_stage', f.main_path_stage, 'sort_order', f.sort_order,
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

-- Ce qui dépend d'une destination (modérateur et plus).
create function public.admin_destination_usage(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform public._require_role('moderator');
  if not exists (select 1 from public.destinations where id = p_id) then
    raise exception 'destination_not_found' using errcode = 'P0002';
  end if;
  select jsonb_build_object(
    'questions', (select count(*) from public.questions q where q.destination_id = p_id),
    'published_questions', (select count(*) from public.questions q where q.destination_id = p_id and q.status = 'published'),
    'discoveries', (select count(*) from public.player_destination_progress p where p.destination_id = p_id),
    'completions', (select count(*) from public.player_destination_progress p where p.destination_id = p_id and p.completed_at is not null),
    'attempts', (select count(*) from public.quiz_attempts a where a.destination_id = p_id))
  into v_result;
  return v_result;
end $$;

-- Parcours principal complet (modérateur et plus) : destinations ayant une étape, triées.
create function public.admin_main_path_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_role('moderator');
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'slug', d.slug, 'region_code', d.region_code, 'name_fr', d.name_fr, 'name_en', d.name_en,
      'status', d.status, 'main_path_stage', d.main_path_stage, 'sort_order', d.sort_order)
      order by d.main_path_stage, d.sort_order, d.slug)
    from public.destinations d where d.main_path_stage is not null), '[]'::jsonb);
end $$;

revoke execute on function public.admin_search_destinations(text, text, uuid, uuid, uuid, text, text, text, integer, integer) from public, anon;
revoke execute on function public.admin_destination_usage(uuid) from public, anon;
revoke execute on function public.admin_main_path_overview() from public, anon;
grant execute on function public.admin_search_destinations(text, text, uuid, uuid, uuid, text, text, text, integer, integer) to authenticated;
grant execute on function public.admin_destination_usage(uuid) to authenticated;
grant execute on function public.admin_main_path_overview() to authenticated;
