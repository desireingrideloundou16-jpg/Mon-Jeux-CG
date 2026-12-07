-- =============================================================================
-- Migration 0014 — 50 niveaux : titres et récompenses de niveau.
--
-- - Les seuils d'XP restent dans progression_rules (0011), NON DÉFINIS par défaut ;
--   la V1.0 prévoit 50 niveaux : une configuration de plus de 50 seuils est refusée
--   (niveaux désactivés plutôt qu'un niveau faux).
-- - level_rewards : titres (FR/EN) et récompenses (Quiz Coins, objets) par niveau,
--   NON DÉFINIS par défaut (tableau vide). Aucun XP en récompense de niveau.
-- - Les récompenses sont versées par la BASE dès qu'un gain d'XP fait atteindre le niveau
--   (déclencheur sur reward_ledger), une seule fois par niveau (clé d'idempotence).
--   Un barème défini plus tard est rattrapé au prochain gain d'XP.
--
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

insert into public.app_settings (key, value, description) values
  ('level_rewards', '{"levels": []}',
   'Titres et récompenses des niveaux : NON DÉFINIS (§21). [{level 2..50, title_fr, title_en, coins, items{clé: n}}]. Vide = aucun titre, aucune récompense.')
on conflict (key) do nothing;

create or replace function public._level_thresholds() returns integer[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_raw jsonb := (select value -> 'level_xp_thresholds' from public.app_settings where key = 'progression_rules');
  v_arr integer[];
begin
  if v_raw is null or jsonb_typeof(v_raw) <> 'array' or jsonb_array_length(v_raw) = 0 or jsonb_array_length(v_raw) > 50 then
    return '{}';
  end if;
  select array_agg(x::integer order by n) into v_arr from jsonb_array_elements_text(v_raw) with ordinality as e(x, n);
  if v_arr[1] <> 0 or exists (select 1 from generate_series(2, array_length(v_arr, 1)) i where v_arr[i] <= v_arr[i - 1]) then
    return '{}';
  end if;
  return v_arr;
exception when others then
  return '{}';
end $$;

-- Niveau atteint pour une quantité d'XP (null si les niveaux ne sont pas définis).
create function public._level_of(p_xp bigint) returns integer
language sql stable security definer set search_path = '' as $$
  select case when cardinality(t) > 0 then (select count(*)::integer from unnest(t) x where x <= p_xp) end
  from (select public._level_thresholds() as t) s
$$;

-- Barème des niveaux, nettoyé : une entrée invalide est ignorée (jamais une valeur inventée).
create function public._level_rewards() returns table (level integer, title_fr text, title_en text, coins integer, items jsonb)
language sql stable security definer set search_path = '' as $$
  select (e ->> 'level')::integer,
         nullif(btrim(e ->> 'title_fr'), ''), nullif(btrim(e ->> 'title_en'), ''),
         greatest(coalesce((e ->> 'coins')::integer, 0), 0),
         coalesce((select jsonb_object_agg(k, v) from jsonb_each(coalesce(e -> 'items', '{}')) i(k, v)
                    where k in (select key from public.item_catalog) and jsonb_typeof(v) = 'number' and (v::text)::integer > 0), '{}')
  from public.app_settings s, jsonb_array_elements(case when jsonb_typeof(s.value -> 'levels') = 'array' then s.value -> 'levels' else '[]' end) e
  where s.key = 'level_rewards'
    and jsonb_typeof(e -> 'level') = 'number' and (e ->> 'level')::integer between 2 and 50
$$;

-- Titre du niveau : celui du niveau lui-même ou, à défaut, du dernier niveau inférieur titré.
create function public._level_title(p_level integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select jsonb_build_object('fr', r.title_fr, 'en', r.title_en) from public._level_rewards() r
          where r.level <= p_level and (r.title_fr is not null or r.title_en is not null) order by r.level desc limit 1)
$$;

-- Versement des récompenses des niveaux atteints (après chaque gain d'XP).
create function public._level_rewards_on_xp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_level integer;
  r record;
begin
  v_level := public._level_of((select coalesce(sum(amount), 0) from public.reward_ledger where player_id = new.player_id and kind = 'xp'));
  if v_level is null then return null; end if;
  for r in select * from public._level_rewards() where level <= v_level and (coins > 0 or items <> '{}') loop
    perform public._grant(new.player_id, 0, r.coins, r.items, 'level_reward', 'level', r.level::text,
                          'level:' || new.player_id || ':' || r.level);
  end loop;
  return null;
end $$;

create trigger reward_ledger_level_rewards after insert on public.reward_ledger
  for each row when (new.kind = 'xp' and new.amount > 0) execute function public._level_rewards_on_xp();

-- Progression du joueur : ajoute le niveau maximal et le titre.
create or replace function public.get_my_progress() returns jsonb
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
    'max_level', nullif(cardinality(v_levels), 0),
    'title', case when v_level is not null then public._level_title(v_level) end,
    'level_xp_start', case when v_level is not null then v_levels[v_level] end,
    'next_level_xp', case when v_level is not null and v_level < cardinality(v_levels) then v_levels[v_level + 1] end,
    'completed_destinations', (select count(*) from public.player_destination_progress where player_id = v_uid and completed_at is not null),
    'server_now', now());
end $$;

-- Tableau des niveaux pour le joueur connecté.
create function public.levels_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public._me();
  v_t   integer[] := public._level_thresholds();
  v_xp  bigint := (select coalesce(sum(amount), 0) from public.reward_ledger where player_id = v_uid and kind = 'xp');
begin
  if cardinality(v_t) = 0 then
    return jsonb_build_object('defined', false, 'xp', v_xp, 'levels', '[]'::jsonb);
  end if;
  return jsonb_build_object('defined', true, 'xp', v_xp, 'level', public._level_of(v_xp), 'levels', (
    select jsonb_agg(jsonb_build_object(
             'level', i, 'xp', v_t[i],
             'title', case when r.title_fr is not null or r.title_en is not null then jsonb_build_object('fr', r.title_fr, 'en', r.title_en) end,
             'reward', case when coalesce(r.coins, 0) > 0 or coalesce(r.items, '{}') <> '{}' then jsonb_build_object('coins', r.coins, 'items', r.items) end,
             'reached', v_t[i] <= v_xp,
             'granted', exists (select 1 from public.reward_ledger l where l.player_id = v_uid and l.idempotency_key like 'level:' || v_uid || ':' || i || ':%')
                     or exists (select 1 from public.inventory_ledger l where l.player_id = v_uid and l.idempotency_key like 'level:' || v_uid || ':' || i || ':%'))
           order by i)
    from generate_series(1, cardinality(v_t)) i
    left join public._level_rewards() r on r.level = i));
end $$;

-- Back-office : état des barèmes (ajoute les niveaux).
create or replace function public.admin_economy_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'timezone', public._calendar_tz(),
    'calendar', (select value from public.app_settings where key = 'calendar_rules'),
    'daily', (select value from public.app_settings where key = 'daily_rules'),
    'shop', (select value from public.app_settings where key = 'shop_rules'),
    'level_thresholds', to_jsonb(public._level_thresholds()),
    'level_rewards', (select coalesce(jsonb_agg(jsonb_build_object('level', level, 'title_fr', title_fr, 'title_en', title_en, 'coins', coins, 'items', items) order by level), '[]')
                      from public._level_rewards()));
end $$;

do $$
declare f text;
begin
  foreach f in array array['_level_of(bigint)', '_level_rewards()', '_level_title(integer)', '_level_rewards_on_xp()'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
revoke execute on function public.levels_overview() from public, anon;
grant execute on function public.levels_overview() to authenticated;
