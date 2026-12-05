-- =============================================================================
-- Migration 0011 — Progression du joueur (niveau, XP, Quiz Coins) et isolation
-- des données de démonstration.
--
-- 1. Progression : calculée UNIQUEMENT côté serveur à partir du journal des récompenses
--    (reward_ledger, écrit par les fonctions du moteur de quiz, migration 0007). Le client
--    ne transmet jamais de montant. Les barèmes NON DÉFINIS restent désactivés :
--      - quiz_reward_rules (0007) : XP / coins de première réussite = 0 ;
--      - progression_rules (ci-dessous) : seuils de niveaux vides = niveau non calculé.
--    Les valeurs sont configurables sans redéploiement (app_settings).
-- 2. Données de démonstration : tout contenu marqué « démonstration » (préfixes réservés)
--    est REFUSÉ par la base, sauf dans le backend local de développement (schéma `devlocal`,
--    qui n'existe dans aucun projet Supabase). Une insertion accidentelle en production échoue.
--
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

insert into public.app_settings (key, value, description) values
  ('progression_rules', '{"level_xp_thresholds": []}',
   'Seuils d''XP des niveaux : NON DÉFINIS (§21). Tableau croissant commençant par 0 : '
   'le niveau est le nombre de seuils atteints (seuil[0] = 0 → niveau 1). Vide = niveaux désactivés.')
on conflict (key) do nothing;

-- Seuils de niveaux valides (entiers ≥ 0, strictement croissants, premier = 0) ou vides.
create function public._level_thresholds() returns integer[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_raw jsonb := (select value -> 'level_xp_thresholds' from public.app_settings where key = 'progression_rules');
  v_arr integer[];
begin
  if v_raw is null or jsonb_typeof(v_raw) <> 'array' or jsonb_array_length(v_raw) = 0 then
    return '{}';
  end if;
  select array_agg(x::integer order by n) into v_arr from jsonb_array_elements_text(v_raw) with ordinality as e(x, n);
  if v_arr[1] <> 0 or exists (select 1 from generate_series(2, array_length(v_arr, 1)) i where v_arr[i] <= v_arr[i - 1]) then
    return '{}'; -- configuration incohérente : niveaux désactivés plutôt qu'un niveau faux
  end if;
  return v_arr;
exception when others then
  return '{}';
end $$;

-- Progression du joueur connecté (lecture seule ; aucune écriture possible par le client).
create function public.get_my_progress() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid    uuid := auth.uid();
  v_xp     bigint;
  v_coins  bigint;
  v_levels integer[] := public._level_thresholds();
  v_level  integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  select coalesce(sum(amount) filter (where kind = 'xp'), 0), coalesce(sum(amount) filter (where kind = 'coins'), 0)
    into v_xp, v_coins
  from public.reward_ledger where player_id = v_uid;
  if cardinality(v_levels) > 0 then
    v_level := (select count(*) from unnest(v_levels) t where t <= v_xp);
  end if;
  return jsonb_build_object(
    'xp', v_xp,
    'coins', v_coins,
    'level', v_level,
    'levels_defined', cardinality(v_levels) > 0,
    'level_xp_start', case when v_level is not null then v_levels[v_level] end,
    'next_level_xp', case when v_level is not null and v_level < cardinality(v_levels) then v_levels[v_level + 1] end,
    'completed_destinations', (select count(*) from public.player_destination_progress where player_id = v_uid and completed_at is not null),
    'server_now', now());
end $$;

revoke execute on function public._level_thresholds() from public, anon, authenticated;
revoke execute on function public.get_my_progress() from public, anon;
grant execute on function public.get_my_progress() to authenticated;

-- ---------------------------------------------------------------------------
-- Isolation des données de démonstration
-- Préfixes RÉSERVÉS au backend local : slug « demo-locale- », source « DÉMONSTRATION »,
-- question « [DÉMO] » / « [DEMO] » ou notes « DÉMO LOCALE ».
-- ---------------------------------------------------------------------------
create function public._demo_content_allowed() returns boolean
language sql stable set search_path = '' as $$
  select to_regnamespace('devlocal') is not null
$$;

create function public._reject_demo_content() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r      jsonb := to_jsonb(new);
  v_demo boolean;
begin
  v_demo := case tg_table_name
    when 'destinations' then coalesce(r ->> 'slug', '') like 'demo-locale-%'
    when 'content_sources' then upper(coalesce(r ->> 'title', '')) like 'DÉMONSTRATION%' or upper(coalesce(r ->> 'title', '')) like 'DEMONSTRATION%'
    when 'questions' then coalesce(r ->> 'prompt_fr', '') like '[DÉMO]%' or coalesce(r ->> 'prompt_en', '') like '[DEMO]%'
                          or coalesce(r ->> 'editor_notes', '') like 'DÉMO LOCALE%'
    else false end;
  if v_demo and not public._demo_content_allowed() then
    raise exception 'demo_content_forbidden' using errcode = '42501',
      hint = 'Contenu de démonstration réservé au backend local de développement.';
  end if;
  return new;
end $$;
revoke execute on function public._reject_demo_content() from public, anon, authenticated;
revoke execute on function public._demo_content_allowed() from public, anon, authenticated;

create trigger destinations_reject_demo before insert or update on public.destinations
  for each row execute function public._reject_demo_content();
create trigger content_sources_reject_demo before insert or update on public.content_sources
  for each row execute function public._reject_demo_content();
create trigger questions_reject_demo before insert or update on public.questions
  for each row execute function public._reject_demo_content();
