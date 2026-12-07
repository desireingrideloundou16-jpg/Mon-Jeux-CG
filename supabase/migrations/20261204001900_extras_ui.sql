-- =============================================================================
-- Migration 0019 — Compléments nécessaires aux écrans (collections, défis collectifs,
-- mini-jeux). Complète 0018 sans la modifier.
--
-- - Cartes : type (personnalité, monument et site, faune et flore, culture et région),
--   niveau de rareté, catégorie de quiz et région facultatives. Les cartes se débloquent
--   par les actions du jeu (une seule fois par joueur) : il n'existe pas de doublon, donc
--   ni vente ni échange.
-- - Défis collectifs : classement des contributeurs (pseudonymes publics, blocages
--   respectés) et répartition par région.
-- - Mini-jeux : Carte mystère, Qui suis-je ?, Chronologie, Drapeaux et symboles,
--   Photo mystère (et Vrai ou faux express, déjà présent). Les questions des quatre
--   premiers sont des questions PUBLIÉES (validées par un humain) que l'équipe rattache
--   au mini-jeu dans le back-office ; Photo mystère utilise les questions photo publiées.
-- - Récompense de mini-jeu : NON DÉFINIE (§21) → 0 ; une seule fois par jour et par
--   mini-jeu, pour une partie menée à son terme.
--
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Cartes : type, rareté, catégorie, région
-- ---------------------------------------------------------------------------
alter table public.collection_cards
  add column card_type    text check (card_type in ('personality', 'monument_site', 'fauna_flora', 'culture_region')),
  add column rarity       text not null default 'common' check (rarity in ('common', 'rare', 'epic', 'legendary')),
  add column category_key text references public.quiz_categories (key) on delete restrict,
  add column region_code  text references public.regions (code);

create or replace function public._collection_json(k text, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with cards as (
    select c.*, least(public._card_progress(p_me, c), c.unlock_count) as progress
    from public.collection_cards c where c.collection_key = k)
  select jsonb_build_object(
    'key', col.key, 'title', jsonb_build_object('fr', col.title_fr, 'en', col.title_en),
    'description', jsonb_build_object('fr', col.description_fr, 'en', col.description_en),
    'reward', jsonb_build_object('xp', col.reward_xp, 'coins', col.reward_coins, 'items', col.reward_items),
    'cards', coalesce((select jsonb_agg(jsonb_build_object(
                         'key', c.key, 'unlocked', c.progress >= c.unlock_count, 'progress', c.progress,
                         'unlock_kind', c.unlock_kind, 'unlock_ref', c.unlock_ref, 'unlock_count', c.unlock_count,
                         'unlock_label', case c.unlock_kind
                            when 'destination_completed' then (select jsonb_build_object('fr', d.name_fr, 'en', d.name_en) from public.destinations d where d.id::text = c.unlock_ref)
                            when 'category_correct' then (select jsonb_build_object('fr', q.name_fr, 'en', q.name_en) from public.quiz_categories q where q.key = c.unlock_ref) end,
                         'card_type', c.card_type, 'rarity', c.rarity, 'region_code', c.region_code,
                         'category', case when c.category_key is not null then (select jsonb_build_object('key', q.key, 'fr', q.name_fr, 'en', q.name_en)
                                                                                 from public.quiz_categories q where q.key = c.category_key) end,
                         -- Carte verrouillée : nom visible, informations et image seulement une fois débloquée (image : droits vérifiés).
                         'name', jsonb_build_object('fr', c.name_fr, 'en', c.name_en),
                         'description', case when c.progress >= c.unlock_count then jsonb_build_object('fr', c.description_fr, 'en', c.description_en) end,
                         'image_path', case when c.progress >= c.unlock_count and c.image_rights_verified then c.image_path end)
                       order by c.sort_order, c.key) from cards c), '[]'),
    'unlocked', (select count(*) from cards c where c.progress >= c.unlock_count),
    'total', (select count(*) from cards),
    'claimed', exists (select 1 from public.collection_claims where collection_key = col.key and player_id = p_me))
  from public.collections col where col.key = k
$$;

-- ---------------------------------------------------------------------------
-- Défis collectifs : classement
-- ---------------------------------------------------------------------------
create function public._collective_contributions(c public.collective_challenges)
returns table (player_id uuid, contribution bigint)
language sql stable security definer set search_path = '' as $$
  select x.player_id, count(*)::bigint from (
    select a.player_id from public.quiz_attempt_questions aq join public.quiz_attempts a on a.id = aq.attempt_id
    where c.metric = 'correct_answers' and aq.is_correct and aq.answered_at >= c.starts_at and aq.answered_at < c.ends_at
    union all
    select a.player_id from public.quiz_attempts a
    where c.metric = 'attempts_played' and a.status in ('passed', 'failed') and a.finished_at >= c.starts_at and a.finished_at < c.ends_at
    union all
    select d.player_id from public.player_destination_progress d
    where c.metric = 'destinations_completed' and d.completed_at >= c.starts_at and d.completed_at < c.ends_at) x
  join public.profiles p on p.id = x.player_id
  where c.region_code is null or p.region_code = c.region_code
  group by x.player_id
$$;

create function public.collective_challenge_ranking(p_id uuid, p_limit integer default 20) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  v_c  public.collective_challenges;
  v_entries jsonb;
  v_mine    jsonb;
begin
  select * into v_c from public.collective_challenges where id = p_id and is_published;
  if v_c.id is null then raise exception 'challenge_not_found' using errcode = 'P0002'; end if;
  with ranked as (
    select pr.id, pr.pseudonym, pr.region_code, k.contribution, rank() over (order by k.contribution desc) as r
    from public._collective_contributions(v_c) k join public.profiles pr on pr.id = k.player_id
    where not public._blocked_between(pr.id, v_me))
  select coalesce((select jsonb_agg(jsonb_build_object('rank', r, 'pseudonym', pseudonym, 'region_code', region_code,
                                                       'contribution', contribution, 'me', id = v_me) order by r, pseudonym)
                   from (select * from ranked order by r, pseudonym limit least(greatest(coalesce(p_limit, 20), 1), 100)) t), '[]'),
         (select jsonb_build_object('rank', r, 'contribution', contribution) from ranked where id = v_me)
    into v_entries, v_mine;
  return jsonb_build_object(
    'challenge', public._collective_json(v_c, v_me),
    'entries', v_entries, 'me', v_mine,
    'participants', (select count(*) from public._collective_contributions(v_c)),
    -- Défi national : part de chaque région dans le total.
    'regions', case when v_c.region_code is null then coalesce((
                 select jsonb_agg(jsonb_build_object('region_code', region_code, 'contribution', s) order by s desc, region_code)
                 from (select p.region_code, sum(k.contribution) as s
                       from public._collective_contributions(v_c) k join public.profiles p on p.id = k.player_id
                       group by p.region_code) g), '[]') end);
end $$;

-- ---------------------------------------------------------------------------
-- Mini-jeux
-- ---------------------------------------------------------------------------
alter table public.quiz_attempts drop constraint quiz_attempts_minigame_key_check;
alter table public.quiz_attempts add constraint quiz_attempts_minigame_key_check
  check (minigame_key in ('mystery_map', 'who_am_i', 'chronology', 'flags_symbols', 'photo', 'true_false'));

-- Questions rattachées à un mini-jeu par l'équipe (la question reste soumise à sa propre validation).
create table public.minigame_questions (
  minigame_key text not null check (minigame_key in ('mystery_map', 'who_am_i', 'chronology', 'flags_symbols')),
  question_id  uuid not null references public.questions (id) on delete cascade,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  primary key (minigame_key, question_id)
);
alter table public.minigame_questions enable row level security;
revoke all on table public.minigame_questions from anon;
grant select, insert, delete on public.minigame_questions to authenticated;
create policy minigame_questions_staff_read on public.minigame_questions for select to authenticated
  using ((select public.has_admin_role('moderator')));
create policy minigame_questions_admin_insert on public.minigame_questions for insert to authenticated
  with check ((select public.has_admin_role('admin')));
create policy minigame_questions_admin_delete on public.minigame_questions for delete to authenticated
  using ((select public.has_admin_role('admin')));

-- Réglages : nouvelles entrées ajoutées, valeurs existantes conservées.
update public.app_settings s set
  value = (select jsonb_object_agg(k, '{"question_count": null, "reward_xp": 0, "reward_coins": 0}'::jsonb || coalesce(s.value -> k, '{}'))
           from unnest(array['mystery_map', 'who_am_i', 'chronology', 'flags_symbols', 'photo', 'true_false']) k),
  description = 'Mini-jeux : nombre de questions NON DÉFINI (§21) ; null = fermé. reward_xp / reward_coins : récompense d''une partie menée à son terme, une fois par jour et par mini-jeu (0 = aucune).'
where key = 'minigame_rules';

create or replace function public._minigame_format(p_key text) returns text
language sql immutable set search_path = '' as $$
  select case p_key when 'true_false' then 'true_false' when 'photo' then 'photo_id' end
$$;

-- Questions jouables d'un mini-jeu.
create function public._minigame_pool(p_key text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select q.id from public.questions q
  where q.status = 'published'
    and case
      when p_key in ('true_false', 'photo') then q.format = public._minigame_format(p_key)
      when p_key = 'mystery_map' then exists (select 1 from public.minigame_questions m where m.minigame_key = p_key and m.question_id = q.id)
                                     and exists (select 1 from public.destinations d where d.id = q.destination_id and d.status = 'published'
                                                   and d.latitude is not null and d.coordinates_verified)
      when p_key in ('who_am_i', 'chronology', 'flags_symbols') then exists (select 1 from public.minigame_questions m where m.minigame_key = p_key and m.question_id = q.id)
      else false end
$$;

-- Récompense d'un mini-jeu (valeurs de minigame_rules ; 0 = aucune).
create function public._minigame_reward(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'xp', case when jsonb_typeof(value -> p_key -> 'reward_xp') = 'number' then greatest(least((value -> p_key ->> 'reward_xp')::integer, 100000), 0) else 0 end,
    'coins', case when jsonb_typeof(value -> p_key -> 'reward_coins') = 'number' then greatest(least((value -> p_key ->> 'reward_coins')::integer, 100000), 0) else 0 end)
  from public.app_settings where key = 'minigame_rules'
$$;

create or replace function public.minigames_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me  uuid := public._me();
  v_day text := case when public._calendar_tz() is not null then (select period_key from public._period('daily')) end;
begin
  return (select jsonb_agg(jsonb_build_object(
            'key', k, 'question_count', public._minigame_count(k),
            'available', (select count(*) from public._minigame_pool(k)),
            'enabled', public._minigame_count(k) is not null and (select count(*) from public._minigame_pool(k)) >= public._minigame_count(k),
            'reward', case when v_day is not null then public._minigame_reward(k) else '{"xp": 0, "coins": 0}'::jsonb end,
            'rewarded_today', v_day is not null and exists (
                 select 1 from public.reward_ledger r where r.player_id = v_me and r.reason = 'minigame_reward'
                   and r.idempotency_key like 'minigame:' || k || ':' || v_me || ':' || v_day || ':%'))
          order by n)
          from unnest(array['mystery_map', 'who_am_i', 'chronology', 'flags_symbols', 'photo', 'true_false']) with ordinality u(k, n));
end $$;

create or replace function public.quiz_start_minigame(p_key text, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_id    uuid := public._quiz_begin(v_uid, p_request_id);
  v_count integer;
  v_ids   uuid[];
  v_att   public.quiz_attempts;
begin
  if v_id is not null then
    return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', true, 'lives', public._lives_json(public._lives_settle(v_uid)));
  end if;
  if p_key is null or p_key not in ('mystery_map', 'who_am_i', 'chronology', 'flags_symbols', 'photo', 'true_false') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  v_count := public._minigame_count(p_key);
  if v_count is null then raise exception 'minigame_disabled' using errcode = '55000'; end if;
  select * into v_att from public.quiz_attempts where player_id = v_uid and status = 'in_progress';
  if found then
    if v_att.mode = 'minigame' and v_att.minigame_key = p_key then
      return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'resumed', true, 'lives', public._lives_json(public._lives_settle(v_uid)));
    end if;
    raise exception 'attempt_in_progress' using errcode = '55000';
  end if;
  with seen as (
    select aq.question_id, count(*) as n, max(a.started_at) as last_seen
    from public.quiz_attempt_questions aq join public.quiz_attempts a on a.id = aq.attempt_id
    where a.player_id = v_uid group by aq.question_id)
  select array_agg(id) into v_ids from (
    select p.id from public._minigame_pool(p_key) p(id) left join seen s on s.question_id = p.id
    order by coalesce(s.n, 0), s.last_seen nulls first, random() limit v_count) x;
  if coalesce(cardinality(v_ids), 0) < v_count then raise exception 'not_enough_questions' using errcode = 'P0002'; end if;
  perform set_config('jcc.minigame_key', p_key, true);
  v_id := public._quiz_create_attempt(v_uid, 'minigame', p_request_id, v_ids, 0, null, null, null);
  perform set_config('jcc.minigame_key', '', true);
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', false, 'lives', public._lives_json(public._lives_settle(v_uid)));
end $$;

-- Carte mystère : point de la destination de la question servie (coordonnées vérifiées uniquement).
create function public.minigame_map_point(p_attempt_id uuid, p_position integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  v_pt jsonb;
begin
  select jsonb_build_object('latitude', d.latitude, 'longitude', d.longitude) into v_pt
  from public.quiz_attempts a
  join public.quiz_attempt_questions aq on aq.attempt_id = a.id and aq.position = p_position and aq.served_at is not null
  join public.questions q on q.id = aq.question_id
  join public.destinations d on d.id = q.destination_id and d.latitude is not null and d.coordinates_verified
  where a.id = p_attempt_id and a.player_id = v_me and a.mode = 'minigame' and a.minigame_key = 'mystery_map';
  if v_pt is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  return v_pt;
end $$;

-- Récompense : une fois par jour et par mini-jeu, pour une partie menée à son terme.
create function public._minigame_finished() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_r   jsonb;
  v_day text;
begin
  if new.mode <> 'minigame' or old.status <> 'in_progress' or new.status not in ('passed', 'failed')
     or new.answered_count < new.question_count or public._calendar_tz() is null then
    return new;
  end if;
  v_r := public._minigame_reward(new.minigame_key);
  if coalesce((v_r ->> 'xp')::integer, 0) = 0 and coalesce((v_r ->> 'coins')::integer, 0) = 0 then return new; end if;
  v_day := (select period_key from public._period('daily'));
  perform public._grant(new.player_id, (v_r ->> 'xp')::integer, (v_r ->> 'coins')::integer, null, 'minigame_reward', 'minigame',
                        new.id::text, 'minigame:' || new.minigame_key || ':' || new.player_id || ':' || v_day);
  return new;
end $$;
create trigger quiz_attempts_minigame_reward after update of status on public.quiz_attempts
  for each row execute function public._minigame_finished();

-- Résultat d'une partie de mini-jeu : récompense obtenue (ou déjà obtenue aujourd'hui).
create function public.minigame_result(p_attempt_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me  uuid := public._me();
  v_att public.quiz_attempts;
begin
  select * into v_att from public.quiz_attempts where id = p_attempt_id and player_id = v_me and mode = 'minigame';
  if v_att.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'attempt', public._quiz_attempt_json(v_att.id),
    'reward', (select jsonb_build_object('xp', coalesce(sum(amount) filter (where kind = 'xp'), 0),
                                         'coins', coalesce(sum(amount) filter (where kind = 'coins'), 0))
               from public.reward_ledger r
               where r.player_id = v_me and r.reason = 'minigame_reward' and r.source_type = 'minigame' and r.source_id = v_att.id::text),
    'rewarded_today', public._calendar_tz() is not null and exists (
        select 1 from public.reward_ledger r where r.player_id = v_me and r.reason = 'minigame_reward'
          and r.idempotency_key like 'minigame:' || v_att.minigame_key || ':' || v_me || ':' || (select period_key from public._period('daily')) || ':%'));
end $$;

create or replace function public.admin_extras_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'comeback', (select value from public.app_settings where key = 'comeback_rules'),
    'comeback_enabled', public._comeback_days() is not null,
    'comeback_claims', (select count(*) from public.comeback_offers where claimed_at is not null),
    'ads', (select value from public.app_settings where key = 'ad_rules'),
    'ads_enabled', public._ad_provider() is not null and coalesce(public._rule_int('ad_rules', 'daily_cap'), 0) > 0,
    'minigames', (select jsonb_object_agg(k, jsonb_build_object(
                    'question_count', public._minigame_count(k),
                    'available', (select count(*) from public._minigame_pool(k)),
                    'tagged', (select count(*) from public.minigame_questions m where m.minigame_key = k),
                    'reward', public._minigame_reward(k)))
                  from unnest(array['mystery_map', 'who_am_i', 'chronology', 'flags_symbols', 'photo', 'true_false']) k),
    'collections_claimed', (select count(*) from public.collection_claims),
    'collective', (select coalesce(jsonb_object_agg(c.id, jsonb_build_object('total', public._collective_total(c),
                                    'claims', (select count(*) from public.collective_claims x where x.challenge_id = c.id))), '{}')
                   from public.collective_challenges c));
end $$;

do $$
declare f text;
begin
  foreach f in array array['_collective_contributions(public.collective_challenges)', '_minigame_pool(text)',
                           '_minigame_reward(text)', '_minigame_finished()'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['collective_challenge_ranking(uuid, integer)', 'minigame_map_point(uuid, integer)',
                           'minigame_result(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
