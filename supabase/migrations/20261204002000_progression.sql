-- =============================================================================
-- Migration 0020 — Progression : titres des niveaux, notifications de progression,
-- calendrier de 7 jours, séries (paliers, badges et trophées), cartes offertes,
-- historiques (XP, missions) et indice qui ne révèle jamais la réponse.
--
-- Complète les migrations 0011 à 0019 sans les modifier.
-- - Titres : ceux prévus par le cahier des charges (niveaux 1, 5, 10, 20, 30, 50) sont
--   posés dans level_titles, modifiable sans redéploiement. Les seuils et récompenses de
--   niveau restent NON DÉFINIS par défaut (progression_rules, level_rewards).
-- - Calendrier : daily_rules.streak_rewards forme un cycle (7 entrées = 7 jours) ;
--   after_last = 'restart' recommence au jour 1 (cycle) ; 'repeat_last' (défaut, comportement
--   de 0012) répète le dernier jour.
--   Une entrée peut offrir XP, Quiz Coins, objets, cartes de collection (cards) et un
--   badge ou trophée (badge).
-- - Séries : streak_rules.milestones NON DÉFINIS (tableau vide). Paliers de principe
--   (jour 2, 7, 15, 30) : les quantités et badges sont choisis par l'équipe.
-- - Badges et trophées : catalogue rédigé par l'équipe, jamais vendus (la boutique ne
--   vend que des vies et des aides), obtenus uniquement par récompense serveur.
--
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

insert into public.app_settings (key, value, description) values
  ('level_titles', '{"titles": [
      {"level": 1, "fr": "Nouveau voyageur", "en": "New traveller"},
      {"level": 5, "fr": "Explorateur", "en": "Explorer"},
      {"level": 10, "fr": "Aventurier", "en": "Adventurer"},
      {"level": 20, "fr": "Grand connaisseur du Cameroun", "en": "Great connoisseur of Cameroon"},
      {"level": 30, "fr": "Ambassadeur du Cameroun", "en": "Ambassador of Cameroon"},
      {"level": 50, "fr": "Légende du Cameroun", "en": "Legend of Cameroon"}]}',
   'Titres des niveaux (cahier des charges). Un niveau sans titre garde celui du dernier niveau titré inférieur.'),
  ('streak_rules', '{"milestones": []}',
   'Paliers de série quotidienne : NON DÉFINIS (§21). [{day, xp, coins, items{clé: n}, badge, cards[]}]. '
   'Principe retenu : jour 2 Quiz Coins, jour 7 badge et Quiz Coins, jour 15 trophée, jour 30 badge rare et récompense exceptionnelle.')
on conflict (key) do nothing;

update public.app_settings
   set description = 'Calendrier quotidien : NON DÉFINI (§21). streak_rewards = cycle de récompenses (7 entrées = 7 jours) '
                  || '{xp, coins, items{clé: n}, cards[], badge} ; after_last : repeat_last (défaut de 0012, le dernier se répète) ou restart (cycle : recommence au jour 1). Vide = désactivé.'
 where key = 'daily_rules';

-- ---------------------------------------------------------------------------
-- Badges et trophées
-- ---------------------------------------------------------------------------
create table public.badges (
  key            text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  kind           text not null check (kind in ('badge', 'trophy')),
  rarity         text not null default 'common' check (rarity in ('common', 'rare', 'epic', 'legendary')),
  name_fr        text not null check (btrim(name_fr) <> '' and char_length(name_fr) <= 80),
  name_en        text not null check (btrim(name_en) <> '' and char_length(name_en) <= 80),
  description_fr text check (description_fr is null or char_length(description_fr) <= 300),
  description_en text check (description_en is null or char_length(description_en) <= 300),
  is_active      boolean not null default false,
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  created_by     uuid references auth.users (id) on delete set null,
  updated_by     uuid references auth.users (id) on delete set null
);

create table public.player_badges (
  player_id   uuid not null references public.profiles (id) on delete cascade,
  badge_key   text not null references public.badges (key) on delete restrict,
  source_type text not null,
  source_id   text not null,
  granted_at  timestamptz not null default now(),
  primary key (player_id, badge_key)
);

-- Cartes offertes par une récompense (calendrier, série) : nouveau mode de déblocage.
create table public.player_card_grants (
  player_id   uuid not null references public.profiles (id) on delete cascade,
  card_key    text not null references public.collection_cards (key) on delete cascade,
  source_type text not null,
  source_id   text not null,
  granted_at  timestamptz not null default now(),
  primary key (player_id, card_key)
);

alter table public.collection_cards drop constraint collection_cards_unlock_kind_check;
alter table public.collection_cards add constraint collection_cards_unlock_kind_check
  check (unlock_kind in ('destination_completed', 'category_correct', 'level_reached', 'tournament_played', 'duel_won', 'reward_granted'));

create trigger badges_stamp before insert or update on public.badges for each row execute function public._stamp_content();
create trigger badges_audit after insert or update or delete on public.badges for each row execute function public._audit_content_change();

create function public._badges_reject_demo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.name_fr like '[DÉMO]%' or new.name_en like '[DEMO]%') and not public._demo_content_allowed() then
    raise exception 'demo_content_forbidden' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger badges_reject_demo before insert or update on public.badges for each row execute function public._badges_reject_demo();

alter table public.badges enable row level security;
alter table public.player_badges enable row level security;
alter table public.player_card_grants enable row level security;
grant select on public.badges to anon, authenticated;
grant insert, update on public.badges to authenticated;
create policy badges_read on public.badges for select to anon, authenticated
  using (is_active or (select public.has_admin_role('moderator')));
create policy badges_admin_insert on public.badges for insert to authenticated with check ((select public.has_admin_role('admin')));
create policy badges_admin_update on public.badges for update to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
grant select on public.player_badges, public.player_card_grants to authenticated;
create policy player_badges_owner_read on public.player_badges for select to authenticated using (player_id = (select auth.uid()));
create policy player_card_grants_owner_read on public.player_card_grants for select to authenticated using (player_id = (select auth.uid()));

-- Carte « offerte » : débloquée par une ligne de player_card_grants.
create or replace function public._card_progress(p_player uuid, c public.collection_cards) returns integer
language sql stable security definer set search_path = '' as $$
  select (case c.unlock_kind
    when 'destination_completed' then (select count(*) from public.player_destination_progress
                                       where player_id = p_player and completed_at is not null and destination_id::text = c.unlock_ref)
    when 'category_correct' then (select count(*) from public.quiz_attempt_questions aq join public.quiz_attempts a on a.id = aq.attempt_id
                                  join public.questions q on q.id = aq.question_id
                                  where a.player_id = p_player and aq.is_correct and (q.category_key = c.unlock_ref or q.subcategory_key = c.unlock_ref))
    when 'level_reached' then coalesce(public._my_level(p_player), 0)
    when 'tournament_played' then (select count(*) from public.quiz_attempts where player_id = p_player and mode = 'tournament' and status in ('passed', 'failed'))
    when 'duel_won' then (select count(*) from public.duels d where d.status = 'completed'
                          and ((d.result = 'challenger' and d.challenger_id = p_player) or (d.result = 'opponent' and d.opponent_id = p_player)))
    when 'reward_granted' then (select count(*) from public.player_card_grants g where g.player_id = p_player and g.card_key = c.key)
  end)::integer
$$;

-- ---------------------------------------------------------------------------
-- Notifications de progression
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('duel_challenge', 'report_resolved', 'content_hidden', 'social_restricted', 'suggestion_reviewed',
                  'level_up', 'badge_earned', 'streak_milestone'));

-- ---------------------------------------------------------------------------
-- Titres des niveaux
-- ---------------------------------------------------------------------------
-- Titre défini pour un niveau précis : celui réglé par l'équipe dans level_rewards (0014),
-- sinon celui du cahier des charges (level_titles).
create function public._level_exact_title(p_level integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('fr', r.title_fr, 'en', r.title_en) from public._level_rewards() r
      where r.level = p_level and (r.title_fr is not null or r.title_en is not null) limit 1),
    (select jsonb_build_object('fr', nullif(btrim(e ->> 'fr'), ''), 'en', nullif(btrim(e ->> 'en'), ''))
       from public.app_settings s,
            jsonb_array_elements(case when jsonb_typeof(s.value -> 'titles') = 'array' then s.value -> 'titles' else '[]' end) e
      where s.key = 'level_titles' and jsonb_typeof(e -> 'level') = 'number' and (e ->> 'level')::integer = p_level
        and (nullif(btrim(e ->> 'fr'), '') is not null or nullif(btrim(e ->> 'en'), '') is not null)
      limit 1))
$$;

create or replace function public._level_title(p_level integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._level_exact_title(l) from generate_series(least(coalesce(p_level, 0), 50), 1, -1) l
  where public._level_exact_title(l) is not null limit 1
$$;

create or replace function public.levels_overview() returns jsonb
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
             'title', public._level_exact_title(i),
             'reward', case when coalesce(r.coins, 0) > 0 or coalesce(r.items, '{}') <> '{}' then jsonb_build_object('coins', r.coins, 'items', r.items) end,
             'reached', v_t[i] <= v_xp,
             'granted', exists (select 1 from public.reward_ledger l where l.player_id = v_uid and l.idempotency_key like 'level:' || v_uid || ':' || i || ':%')
                     or exists (select 1 from public.inventory_ledger l where l.player_id = v_uid and l.idempotency_key like 'level:' || v_uid || ':' || i || ':%'))
           order by i)
    from generate_series(1, cardinality(v_t)) i
    left join public._level_rewards() r on r.level = i));
end $$;

-- Montée de niveau : une notification par niveau franchi (récompenses comprises).
-- Verrou par joueur : deux gains simultanés ne produisent ni oubli ni doublon.
create function public._level_up_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_total  bigint;
  v_before integer;
  v_after  integer;
  l        integer;
  v_rw     record;
begin
  perform pg_advisory_xact_lock(hashtext('xp:' || new.player_id));
  v_total := (select coalesce(sum(amount), 0) from public.reward_ledger where player_id = new.player_id and kind = 'xp');
  v_after := public._level_of(v_total);
  if v_after is null then return null; end if;
  v_before := public._level_of(v_total - new.amount);
  for l in select generate_series(v_before + 1, v_after) loop
    if not exists (select 1 from public.notifications where player_id = new.player_id and kind = 'level_up' and data ->> 'level' = l::text) then
      select coins, items into v_rw from public._level_rewards() where level = l;
      perform public._notify(new.player_id, 'level_up', jsonb_build_object(
        'level', l, 'title', public._level_title(l),
        'reward', case when coalesce(v_rw.coins, 0) > 0 or coalesce(v_rw.items, '{}') <> '{}'
                       then jsonb_build_object('coins', v_rw.coins, 'items', v_rw.items) end));
    end if;
  end loop;
  return null;
end $$;

create trigger reward_ledger_level_up_notify after insert on public.reward_ledger
  for each row when (new.kind = 'xp' and new.amount > 0) execute function public._level_up_notify();

-- ---------------------------------------------------------------------------
-- Récompense complète : XP, Quiz Coins, objets, cartes et badge (idempotente).
-- ---------------------------------------------------------------------------
create function public._grant_reward(p_player uuid, p_reward jsonb, p_reason text, p_source_type text, p_source_id text, p_key text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_card  text;
  v_badge text := nullif(p_reward ->> 'badge', '');
begin
  perform public._grant(p_player, greatest(coalesce((p_reward ->> 'xp')::integer, 0), 0), greatest(coalesce((p_reward ->> 'coins')::integer, 0), 0),
                        case when jsonb_typeof(p_reward -> 'items') = 'object' then p_reward -> 'items' end,
                        p_reason, p_source_type, p_source_id, p_key);
  if jsonb_typeof(p_reward -> 'cards') = 'array' then
    for v_card in select jsonb_array_elements_text(p_reward -> 'cards') loop
      if exists (select 1 from public.collection_cards where key = v_card and unlock_kind = 'reward_granted') then
        insert into public.player_card_grants (player_id, card_key, source_type, source_id)
        values (p_player, v_card, p_source_type, p_source_id) on conflict do nothing;
      end if;
    end loop;
  end if;
  if v_badge is not null and exists (select 1 from public.badges where key = v_badge and is_active) then
    insert into public.player_badges (player_id, badge_key, source_type, source_id)
    values (p_player, v_badge, p_source_type, p_source_id) on conflict do nothing;
    if found then
      perform public._notify(p_player, 'badge_earned', (select jsonb_build_object('badge', b.key, 'kind', b.kind, 'rarity', b.rarity,
                                                         'name', jsonb_build_object('fr', b.name_fr, 'en', b.name_en)) from public.badges b where b.key = v_badge));
    end if;
  end if;
end $$;

-- Récompense lisible par le client (cartes et badge nommés ; entrées inconnues écartées).
create function public._reward_public(p_reward jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_reward is null or jsonb_typeof(p_reward) <> 'object' then null else jsonb_build_object(
    'xp', greatest(coalesce((p_reward ->> 'xp')::integer, 0), 0),
    'coins', greatest(coalesce((p_reward ->> 'coins')::integer, 0), 0),
    'items', coalesce((select jsonb_object_agg(k, v) from jsonb_each(case when jsonb_typeof(p_reward -> 'items') = 'object' then p_reward -> 'items' else '{}' end) i(k, v)
                       where k in (select key from public.item_catalog where is_active) and jsonb_typeof(v) = 'number' and (v::text)::integer > 0), '{}'),
    'cards', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', jsonb_build_object('fr', c.name_fr, 'en', c.name_en), 'rarity', c.rarity))
                       from public.collection_cards c
                       where c.unlock_kind = 'reward_granted' and jsonb_typeof(p_reward -> 'cards') = 'array'
                         and c.key in (select jsonb_array_elements_text(p_reward -> 'cards'))), '[]'),
    'badge', (select jsonb_build_object('key', b.key, 'kind', b.kind, 'rarity', b.rarity, 'name', jsonb_build_object('fr', b.name_fr, 'en', b.name_en))
              from public.badges b where b.key = p_reward ->> 'badge' and b.is_active)) end
$$;

-- Paliers de série valides, triés.
create function public._streak_milestones() returns table (day integer, reward jsonb)
language sql stable security definer set search_path = '' as $$
  select (e ->> 'day')::integer, e
  from public.app_settings s,
       jsonb_array_elements(case when jsonb_typeof(s.value -> 'milestones') = 'array' then s.value -> 'milestones' else '[]' end) e
  where s.key = 'streak_rules' and jsonb_typeof(e -> 'day') = 'number' and (e ->> 'day')::integer between 1 and 365
  order by 1
$$;

-- ---------------------------------------------------------------------------
-- Calendrier quotidien et séries
-- ---------------------------------------------------------------------------
create or replace function public.daily_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me      uuid := public._me();
  v_rules   jsonb := (select value from public.app_settings where key = 'daily_rules');
  v_rewards jsonb := coalesce(v_rules -> 'streak_rewards', '[]');
  v_restart boolean := coalesce(v_rules ->> 'after_last', 'repeat_last') = 'restart';
  v_len     integer;
  v_day     date;
  v_last    public.daily_claims;
  v_claimed boolean;
  v_streak  integer;
  v_cycle   integer;
begin
  if public._calendar_tz() is null or jsonb_typeof(v_rewards) <> 'array' or jsonb_array_length(v_rewards) = 0 then
    return jsonb_build_object('enabled', false);
  end if;
  v_len := jsonb_array_length(v_rewards);
  v_day := (select period_key from public._period('daily'))::date;
  select * into v_last from public.daily_claims where player_id = v_me order by day desc limit 1;
  -- Un changement de fuseau qui ramène la date en arrière ne rouvre pas une journée déjà réclamée.
  v_claimed := v_last.day is not null and v_last.day >= v_day;
  v_streak := case when v_claimed then v_last.streak
                   when v_last.day = v_day - 1 then v_last.streak + 1 else 1 end;
  v_cycle := case when v_restart then ((v_streak - 1) % v_len) + 1 else least(v_streak, v_len) end;
  return jsonb_build_object(
    'enabled', true, 'day', v_day, 'claimed_today', v_claimed, 'streak', v_streak,
    'reward', v_rewards -> (v_cycle - 1),
    'cycle_day', v_cycle, 'cycle_length', v_len, 'after_last', case when v_restart then 'restart' else 'repeat_last' end,
    'calendar', (select jsonb_agg(jsonb_build_object(
                   'day', i, 'reward', public._reward_public(v_rewards -> (i - 1)),
                   'state', case when i < v_cycle or (i = v_cycle and v_claimed) then 'claimed' when i = v_cycle then 'today' else 'upcoming' end) order by i)
                 from generate_series(1, v_len) i),
    'milestones', coalesce((select jsonb_agg(jsonb_build_object('day', m.day, 'reward', public._reward_public(m.reward),
                                                                 'reached', m.day <= v_streak and (v_claimed or m.day < v_streak)) order by m.day)
                            from public._streak_milestones() m), '[]'),
    'best_streak', coalesce((select max(streak) from public.daily_claims where player_id = v_me), 0),
    'next_reset_at', (select ends_at from public._period('daily')), 'server_now', now());
end $$;

create or replace function public.daily_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me     uuid := public._me();
  v_status jsonb;
  v_day    text;
  v_streak integer;
  m        record;
begin
  perform pg_advisory_xact_lock(hashtext('daily:' || v_me));
  v_status := public.daily_status();
  if not (v_status ->> 'enabled')::boolean then raise exception 'daily_disabled' using errcode = '55000'; end if;
  if (v_status ->> 'claimed_today')::boolean then raise exception 'daily_already_claimed' using errcode = '55000'; end if;
  v_day := v_status ->> 'day';
  v_streak := (v_status ->> 'streak')::integer;
  insert into public.daily_claims (player_id, day, streak) values (v_me, v_day::date, v_streak);
  perform public._grant_reward(v_me, v_status -> 'reward', 'daily_reward', 'daily', v_day, 'daily:' || v_me || ':' || v_day);
  for m in select * from public._streak_milestones() where day = v_streak loop
    perform public._grant_reward(v_me, m.reward, 'streak_reward', 'streak', m.day::text, 'streak:' || v_me || ':' || m.day || ':' || v_day);
    perform public._notify(v_me, 'streak_milestone', jsonb_build_object('day', m.day, 'reward', public._reward_public(m.reward)));
  end loop;
  return public.daily_status();
end $$;

-- ---------------------------------------------------------------------------
-- Historiques et badges du joueur
-- ---------------------------------------------------------------------------
-- Historique filtré (xp, coins, item ; null = tout), du plus récent au plus ancien.
create function public.get_my_history(p_kind text default null, p_limit integer default 50, p_offset integer default 0) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(t order by t.created_at desc, t.id desc), '[]') from (
    select * from (
      select 'r' || r.id as id, r.kind as kind, null::text as item_key, r.amount as amount, r.reason, r.created_at
      from public.reward_ledger r where r.player_id = public._me() and (p_kind is null or r.kind = p_kind)
      union all
      select 'i' || i.id, 'item', i.item_key, i.quantity, i.reason, i.created_at
      from public.inventory_ledger i where i.player_id = public._me() and (p_kind is null or p_kind = 'item')
    ) u order by u.created_at desc, u.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
  ) t
$$;

-- Missions terminées (récompenses réclamées), de la plus récente à la plus ancienne.
create function public.missions_history(p_limit integer default 30) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by (x ->> 'claimed_at') desc), '[]') from (
    select jsonb_build_object('mission_id', m.id, 'period', m.period, 'period_key', c.period_key,
                              'title', jsonb_build_object('fr', m.title_fr, 'en', m.title_en),
                              'reward', jsonb_build_object('xp', m.reward_xp, 'coins', m.reward_coins, 'items', m.reward_items),
                              'claimed_at', c.claimed_at) as x
    from public.mission_claims c join public.missions m on m.id = c.mission_id
    where c.player_id = public._me()
    order by c.claimed_at desc
    limit least(greatest(coalesce(p_limit, 30), 1), 100)) s
$$;

-- Badges et trophées : obtenus et à obtenir (catalogue actif).
create function public.get_my_badges() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', b.key, 'kind', b.kind, 'rarity', b.rarity,
           'name', jsonb_build_object('fr', b.name_fr, 'en', b.name_en),
           'description', jsonb_build_object('fr', b.description_fr, 'en', b.description_en),
           'earned_at', pb.granted_at) order by pb.granted_at desc nulls last, b.sort_order, b.key), '[]')
  from public.badges b
  left join public.player_badges pb on pb.badge_key = b.key and pb.player_id = public._me()
  where b.is_active or pb.player_id is not null
$$;

-- ---------------------------------------------------------------------------
-- Indice : ne révèle jamais la réponse
-- ---------------------------------------------------------------------------
create function public._norm_words(t text) returns text
language sql immutable set search_path = '' as $$
  select ' ' || btrim(regexp_replace(lower(coalesce(t, '')), '[^[:alnum:]]+', ' ', 'g')) || ' '
$$;

-- Vrai si l'indice contient la bonne réponse (mot ou expression entière, français ou anglais).
create function public._hint_reveals_answer(p_question uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.questions q join public.question_options o on o.question_id = q.id and o.is_correct
    where q.id = p_question and (
      (btrim(public._norm_words(o.label_fr)) <> '' and public._norm_words(q.hint_fr) like '%' || public._norm_words(o.label_fr) || '%') or
      (btrim(public._norm_words(o.label_en)) <> '' and public._norm_words(q.hint_en) like '%' || public._norm_words(o.label_en) || '%')))
$$;

create or replace function public.quiz_use_bonus(p_attempt_id uuid, p_position integer, p_item text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_att     public.quiz_attempts := public._quiz_lock_attempt(p_attempt_id);
  v_q       public.quiz_attempt_questions;
  v_qrow    public.questions;
  v_used    public.quiz_attempt_bonuses;
  v_removed uuid[] := '{}';
begin
  select * into v_used from public.quiz_attempt_bonuses where attempt_id = v_att.id and position = p_position and item_key = p_item;
  select * into v_q from public.quiz_attempt_questions where attempt_id = v_att.id and position = p_position;
  if not found or v_q.served_at is null then raise exception 'question_not_served' using errcode = '55000'; end if;
  select * into v_qrow from public.questions where id = v_q.question_id;
  if v_used.attempt_id is null then
    if v_att.status <> 'in_progress' or v_q.answered_at is not null or now() > v_q.deadline_at then
      raise exception 'bonus_too_late' using errcode = '55000';
    end if;
    if p_item = 'fifty_fifty' then
      if cardinality(v_q.option_order) < 4 then raise exception 'bonus_not_applicable' using errcode = '55000'; end if;
      select array_agg(o) into v_removed from (
        select o from unnest(v_q.option_order) o where o <> v_q.correct_option_id order by random() limit cardinality(v_q.option_order) - 2) s;
    elsif p_item = 'hint' then
      if (v_qrow.hint_fr is null and v_qrow.hint_en is null) or public._hint_reveals_answer(v_qrow.id) then
        raise exception 'bonus_not_applicable' using errcode = '55000';
      end if;
    else
      raise exception 'item_unknown' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtext('inventory:' || v_att.player_id));
    if public._item_balance(v_att.player_id, p_item) < 1 then raise exception 'item_unavailable' using errcode = '55000'; end if;
    insert into public.inventory_ledger (player_id, item_key, quantity, reason, source_type, source_id, idempotency_key)
    values (v_att.player_id, p_item, -1, 'quiz_bonus_used', 'quiz_attempt', v_att.id::text, 'bonus:' || v_att.id || ':' || p_position || ':' || p_item);
    insert into public.quiz_attempt_bonuses (attempt_id, position, item_key, removed_options)
    values (v_att.id, p_position, p_item, v_removed) returning * into v_used;
  end if;
  return jsonb_build_object(
    'item_key', p_item,
    'position', p_position,
    'removed_options', to_jsonb(v_used.removed_options),
    'hint', case when p_item = 'hint' then jsonb_build_object('fr', v_qrow.hint_fr, 'en', v_qrow.hint_en) end,
    'remaining', public._item_balance(v_att.player_id, p_item));
end $$;

-- ---------------------------------------------------------------------------
-- Back-office : état des barèmes (ajoute titres, séries et badges)
-- ---------------------------------------------------------------------------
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
                      from public._level_rewards()),
    'level_titles', (select coalesce(jsonb_agg(jsonb_build_object('level', l, 'title', public._level_exact_title(l)) order by l), '[]')
                     from generate_series(1, 50) l where public._level_exact_title(l) is not null),
    'streak_milestones', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'reward', public._reward_public(reward)) order by day), '[]')
                          from public._streak_milestones()),
    'badges_awarded', (select count(*) from public.player_badges));
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    '_level_exact_title(integer)', '_level_up_notify()', '_grant_reward(uuid, jsonb, text, text, text, text)', '_reward_public(jsonb)',
    '_streak_milestones()', '_hint_reveals_answer(uuid)', '_badges_reject_demo()']
  loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['get_my_history(text, integer, integer)', 'missions_history(integer)', 'get_my_badges()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
