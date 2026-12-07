-- =============================================================================
-- Migration 0012 — Économie du joueur (feuille de route, phase 6) :
-- inventaire, bonus 50/50 et indice, boutique (objets et vies en Quiz Coins),
-- récompenses quotidiennes avec série de connexion, missions (quotidiennes et
-- hebdomadaires) et historique des transactions.
--
-- Règles :
-- - Le serveur est la seule autorité : le client n'envoie que des intentions (acheter,
--   utiliser, réclamer) ; jamais de montant, de quantité gagnée ni de progression.
-- - Toute écriture passe par un journal à clé d'idempotence unique (aucun doublon possible,
--   même en cas de nouvelle tentative réseau).
-- - Les valeurs NON DÉFINIES (§21) restent DÉSACTIVÉES par défaut et se règlent sans
--   redéploiement dans app_settings :
--     calendar_rules.timezone = null   → récompenses quotidiennes et missions désactivées ;
--     daily_rules.streak_rewards = []  → aucune récompense quotidienne ;
--     shop_rules (prix null)           → rien n'est en vente.
-- - Les missions sont définies par l'équipe (back-office), jamais par le code.
-- - Publicités récompensées : régie non choisie (§21) → non implémentées ici.
--
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

insert into public.app_settings (key, value, description) values
  ('calendar_rules', '{"timezone": null, "week_starts_on": 1}',
   'Fuseau des réinitialisations quotidiennes et hebdomadaires : NON DÉFINI (§21). null = récompenses quotidiennes et missions désactivées. '
   'week_starts_on : 1 = lundi (ISO). Les journées commencent à minuit dans ce fuseau.'),
  ('daily_rules', '{"streak_rewards": []}',
   'Récompense quotidienne selon le jour de série : NON DÉFINIE (§21). Tableau d''objets {xp, coins, items:{clé: quantité}} ; '
   'au-delà du dernier élément, le dernier se répète. Vide = aucune récompense.'),
  ('shop_rules', '{"life_price_coins": null, "item_prices": {"fifty_fifty": null, "hint": null}}',
   'Prix en Quiz Coins : NON DÉFINIS (§21). null = non vendu.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Catalogue d'objets et inventaire
-- ---------------------------------------------------------------------------
create table public.item_catalog (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  kind       text not null check (kind in ('quiz_bonus')),
  name_fr    text not null check (btrim(name_fr) <> '' and char_length(name_fr) <= 60),
  name_en    text not null check (btrim(name_en) <> '' and char_length(name_en) <= 60),
  is_active  boolean not null default true,
  sort_order integer not null default 0
);
-- Bonus validés par le cahier des charges (§8.4) : noms seulement, aucune quantité offerte.
insert into public.item_catalog (key, kind, name_fr, name_en, sort_order) values
  ('fifty_fifty', 'quiz_bonus', 'Bonus 50/50', '50/50 bonus', 10),
  ('hint', 'quiz_bonus', 'Indice', 'Hint', 20);

create table public.inventory_ledger (
  id              bigint generated always as identity primary key,
  player_id       uuid not null references public.profiles (id) on delete cascade,
  item_key        text not null references public.item_catalog (key) on delete restrict,
  quantity        integer not null check (quantity <> 0),
  reason          text not null check (reason ~ '^[a-z_]{3,40}$'),
  source_type     text not null,
  source_id       text not null,
  idempotency_key text not null unique,
  created_at      timestamptz not null default now()
);
create index inventory_ledger_player_idx on public.inventory_ledger (player_id, item_key);

create table public.daily_claims (
  player_id  uuid not null references public.profiles (id) on delete cascade,
  day        date not null,
  streak     integer not null check (streak >= 1),
  claimed_at timestamptz not null default now(),
  primary key (player_id, day)
);

create table public.missions (
  id           uuid primary key default gen_random_uuid(),
  period       text not null check (period in ('daily', 'weekly')),
  metric       text not null check (metric in ('correct_answers', 'attempts_played', 'destinations_completed', 'daily_claims')),
  target       integer not null check (target between 1 and 1000),
  title_fr     text not null check (btrim(title_fr) <> '' and char_length(title_fr) <= 120),
  title_en     text not null check (btrim(title_en) <> '' and char_length(title_en) <= 120),
  reward_xp    integer not null default 0 check (reward_xp between 0 and 100000),
  reward_coins integer not null default 0 check (reward_coins between 0 and 100000),
  reward_items jsonb not null default '{}' check (jsonb_typeof(reward_items) = 'object'),
  is_active    boolean not null default false,
  starts_at    timestamptz,
  ends_at      timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid references auth.users (id) on delete set null,
  updated_by   uuid references auth.users (id) on delete set null,
  constraint missions_window check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create table public.mission_claims (
  player_id  uuid not null references public.profiles (id) on delete cascade,
  mission_id uuid not null references public.missions (id) on delete cascade,
  period_key text not null,
  claimed_at timestamptz not null default now(),
  primary key (player_id, mission_id, period_key)
);

create table public.quiz_attempt_bonuses (
  attempt_id      uuid not null references public.quiz_attempts (id) on delete cascade,
  position        smallint not null,
  item_key        text not null references public.item_catalog (key) on delete restrict,
  removed_options uuid[] not null default '{}',
  used_at         timestamptz not null default now(),
  primary key (attempt_id, position, item_key)
);

-- Les missions suivent les mêmes règles d'horodatage et de journal que le reste du contenu.
create trigger missions_stamp before insert or update on public.missions for each row execute function public._stamp_content();
create trigger missions_audit after insert or update or delete on public.missions for each row execute function public._audit_content_change();

-- Récompenses d'une mission : objets connus, quantités entières positives.
create function public._missions_check() returns trigger
language plpgsql set search_path = '' as $$
declare
  k text;
  v jsonb;
begin
  for k, v in select * from jsonb_each(new.reward_items) loop
    if not exists (select 1 from public.item_catalog c where c.key = k) or jsonb_typeof(v) <> 'number'
       or (v::text)::numeric <> floor((v::text)::numeric) or (v::text)::integer not between 1 and 100 then
      raise exception 'mission_invalid_reward' using errcode = '23514';
    end if;
  end loop;
  return new;
end $$;
revoke execute on function public._missions_check() from public, anon, authenticated;
create trigger missions_check before insert or update on public.missions for each row execute function public._missions_check();

-- ---------------------------------------------------------------------------
-- Fonctions internes
-- ---------------------------------------------------------------------------
create function public._me() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.profiles where id = v) then raise exception 'profile_not_found' using errcode = 'P0002'; end if;
  return v;
end $$;

create function public._coins_balance(p_player uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0) from public.reward_ledger where player_id = p_player and kind = 'coins'
$$;

create function public._item_balance(p_player uuid, p_item text) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(quantity), 0) from public.inventory_ledger where player_id = p_player and item_key = p_item
$$;

-- Fuseau valide ou null (calendrier non défini).
create function public._calendar_tz() returns text
language plpgsql stable security definer set search_path = '' as $$
declare v text := (select value ->> 'timezone' from public.app_settings where key = 'calendar_rules');
begin
  if v is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = v) then return null; end if;
  return v;
end $$;

-- Jour courant et bornes [début, fin) d'une période dans le fuseau du calendrier.
create function public._period(p_period text) returns table (period_key text, starts_at timestamptz, ends_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz    text := public._calendar_tz();
  v_local timestamp;
  v_day   date;
  v_start date;
  v_ws    integer := coalesce((select (value ->> 'week_starts_on')::integer from public.app_settings where key = 'calendar_rules'), 1);
begin
  if v_tz is null then raise exception 'calendar_undefined' using errcode = '55000'; end if;
  v_local := now() at time zone v_tz;
  v_day := v_local::date;
  if p_period = 'daily' then
    v_start := v_day;
    return query select to_char(v_day, 'YYYY-MM-DD'), (v_start::timestamp at time zone v_tz), ((v_start + 1)::timestamp at time zone v_tz);
  else
    v_start := v_day - ((extract(isodow from v_day)::integer - v_ws + 7) % 7);
    return query select 'W' || to_char(v_start, 'YYYY-MM-DD'), (v_start::timestamp at time zone v_tz), ((v_start + 7)::timestamp at time zone v_tz);
  end if;
end $$;

-- Verse XP, coins et objets (idempotent : même clé = rien de plus).
create function public._grant(p_player uuid, p_xp integer, p_coins integer, p_items jsonb, p_reason text, p_source_type text, p_source_id text, p_key text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  k text;
  v jsonb;
begin
  if coalesce(p_xp, 0) > 0 then
    insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key)
    values (p_player, 'xp', p_xp, p_reason, p_source_type, p_source_id, p_key || ':xp') on conflict (idempotency_key) do nothing;
  end if;
  if coalesce(p_coins, 0) > 0 then
    insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key)
    values (p_player, 'coins', p_coins, p_reason, p_source_type, p_source_id, p_key || ':coins') on conflict (idempotency_key) do nothing;
  end if;
  for k, v in select * from jsonb_each(coalesce(p_items, '{}')) loop
    if (v::text)::integer > 0 then
      insert into public.inventory_ledger (player_id, item_key, quantity, reason, source_type, source_id, idempotency_key)
      values (p_player, k, (v::text)::integer, p_reason, p_source_type, p_source_id, p_key || ':item:' || k) on conflict (idempotency_key) do nothing;
    end if;
  end loop;
end $$;

-- Progression d'une mission sur la période en cours (calculée depuis les données du jeu).
create function public._mission_progress(p_player uuid, p_metric text, p_from timestamptz, p_to timestamptz) returns integer
language sql stable security definer set search_path = '' as $$
  select case p_metric
    when 'correct_answers' then (select count(*) from public.quiz_attempt_questions aq join public.quiz_attempts a on a.id = aq.attempt_id
                                  where a.player_id = p_player and aq.is_correct and aq.answered_at >= p_from and aq.answered_at < p_to)
    when 'attempts_played' then (select count(*) from public.quiz_attempts a
                                  where a.player_id = p_player and a.status in ('passed', 'failed') and a.finished_at >= p_from and a.finished_at < p_to)
    when 'destinations_completed' then (select count(*) from public.player_destination_progress p
                                  where p.player_id = p_player and p.completed_at >= p_from and p.completed_at < p_to)
    when 'daily_claims' then (select count(*) from public.daily_claims d
                                  where d.player_id = p_player and d.claimed_at >= p_from and d.claimed_at < p_to)
  end::integer
$$;

-- ---------------------------------------------------------------------------
-- Fonctions du joueur
-- ---------------------------------------------------------------------------
create function public.get_my_inventory() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('item_key', c.key, 'name', jsonb_build_object('fr', c.name_fr, 'en', c.name_en),
                                               'quantity', public._item_balance(public._me(), c.key)) order by c.sort_order), '[]')
  from public.item_catalog c where c.is_active
$$;

create function public.shop_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rules jsonb := (select value from public.app_settings where key = 'shop_rules');
  v_me    uuid := public._me();
begin
  return jsonb_build_object(
    'coins', public._coins_balance(v_me),
    'life_price_coins', case when jsonb_typeof(v_rules -> 'life_price_coins') = 'number' and (v_rules ->> 'life_price_coins')::integer > 0
                             then (v_rules ->> 'life_price_coins')::integer end,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('item_key', c.key, 'name', jsonb_build_object('fr', c.name_fr, 'en', c.name_en),
                                                            'price_coins', (v_rules -> 'item_prices' ->> c.key)::integer) order by c.sort_order), '[]')
              from public.item_catalog c
              where c.is_active and jsonb_typeof(v_rules -> 'item_prices' -> c.key) = 'number' and (v_rules -> 'item_prices' ->> c.key)::integer > 0));
end $$;

-- Achat d'un objet ou d'une vie ; p_request_id : généré une fois par clic (nouvelle tentative = même achat).
create function public.shop_buy(p_item text, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public._me();
  v_rules jsonb := (select value from public.app_settings where key = 'shop_rules');
  v_price integer;
  v_key   text := 'shop:' || v_me || ':' || p_request_id;
  v_lives public.player_lives;
begin
  if p_request_id is null then raise exception 'invalid_request' using errcode = '22023'; end if;
  -- Verrou par joueur : deux achats simultanés ne dépensent pas deux fois le même solde.
  perform pg_advisory_xact_lock(hashtext('wallet:' || v_me));
  if exists (select 1 from public.reward_ledger where idempotency_key = v_key) then
    return jsonb_build_object('status', 'already_done', 'coins', public._coins_balance(v_me));
  end if;
  if p_item = 'life' then
    v_price := case when jsonb_typeof(v_rules -> 'life_price_coins') = 'number' then (v_rules ->> 'life_price_coins')::integer end;
  else
    if not exists (select 1 from public.item_catalog where key = p_item and is_active) then raise exception 'item_unknown' using errcode = '22023'; end if;
    v_price := case when jsonb_typeof(v_rules -> 'item_prices' -> p_item) = 'number' then (v_rules -> 'item_prices' ->> p_item)::integer end;
  end if;
  if v_price is null or v_price <= 0 then raise exception 'not_for_sale' using errcode = '55000'; end if;
  if public._coins_balance(v_me) < v_price then raise exception 'insufficient_coins' using errcode = '55000'; end if;
  if p_item = 'life' then
    v_lives := public._lives_settle(v_me);
    if v_lives.lives >= public._cfg_int('lives_rules', 'max', 3) then raise exception 'lives_full' using errcode = '55000'; end if;
    update public.player_lives set lives = lives + 1, updated_at = now() where player_id = v_me;
  else
    insert into public.inventory_ledger (player_id, item_key, quantity, reason, source_type, source_id, idempotency_key)
    values (v_me, p_item, 1, 'shop_purchase', 'shop', p_request_id::text, v_key || ':item');
  end if;
  insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key)
  values (v_me, 'coins', -v_price, case when p_item = 'life' then 'life_purchase' else 'shop_purchase' end, 'shop', p_request_id::text, v_key);
  return jsonb_build_object('status', 'ok', 'coins', public._coins_balance(v_me), 'lives', public._lives_json(public._lives_settle(v_me)));
end $$;

-- Bonus en partie : sur la question affichée, avant la réponse et avant l'échéance.
-- Rejouer le même appel renvoie le même résultat sans consommer un second objet.
create function public.quiz_use_bonus(p_attempt_id uuid, p_position integer, p_item text) returns jsonb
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
      if v_qrow.hint_fr is null and v_qrow.hint_en is null then raise exception 'bonus_not_applicable' using errcode = '55000'; end if;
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

-- Bonus déjà utilisés dans une partie (reprise après rechargement).
create function public.quiz_my_bonuses(p_attempt_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'item_key', b.item_key, 'position', b.position, 'removed_options', to_jsonb(b.removed_options),
           'hint', case when b.item_key = 'hint' then jsonb_build_object('fr', q.hint_fr, 'en', q.hint_en) end) order by b.position), '[]')
  from public.quiz_attempt_bonuses b
  join public.quiz_attempts a on a.id = b.attempt_id and a.player_id = public._me()
  join public.quiz_attempt_questions aq on aq.attempt_id = b.attempt_id and aq.position = b.position
  join public.questions q on q.id = aq.question_id
  where b.attempt_id = p_attempt_id
$$;

create function public.daily_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me      uuid := public._me();
  v_rewards jsonb := coalesce((select value -> 'streak_rewards' from public.app_settings where key = 'daily_rules'), '[]');
  v_day     date;
  v_last    public.daily_claims;
  v_streak  integer;
begin
  if public._calendar_tz() is null or jsonb_typeof(v_rewards) <> 'array' or jsonb_array_length(v_rewards) = 0 then
    return jsonb_build_object('enabled', false);
  end if;
  v_day := (select period_key from public._period('daily'))::date;
  select * into v_last from public.daily_claims where player_id = v_me order by day desc limit 1;
  v_streak := case when v_last.day = v_day then v_last.streak
                   when v_last.day = v_day - 1 then v_last.streak + 1 else 1 end;
  return jsonb_build_object(
    'enabled', true, 'day', v_day, 'claimed_today', v_last.day is not distinct from v_day, 'streak', v_streak,
    'reward', v_rewards -> (least(v_streak, jsonb_array_length(v_rewards)) - 1),
    'next_reset_at', (select ends_at from public._period('daily')), 'server_now', now());
end $$;

create function public.daily_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me      uuid := public._me();
  v_status  jsonb;
  v_reward  jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('daily:' || v_me));
  v_status := public.daily_status();
  if not (v_status ->> 'enabled')::boolean then raise exception 'daily_disabled' using errcode = '55000'; end if;
  if (v_status ->> 'claimed_today')::boolean then raise exception 'daily_already_claimed' using errcode = '55000'; end if;
  v_reward := v_status -> 'reward';
  insert into public.daily_claims (player_id, day, streak) values (v_me, (v_status ->> 'day')::date, (v_status ->> 'streak')::integer);
  perform public._grant(v_me, (v_reward ->> 'xp')::integer, (v_reward ->> 'coins')::integer, v_reward -> 'items',
                        'daily_reward', 'daily', v_status ->> 'day', 'daily:' || v_me || ':' || (v_status ->> 'day'));
  return public.daily_status();
end $$;

create function public.missions_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
begin
  if public._calendar_tz() is null then return jsonb_build_object('enabled', false, 'missions', '[]'::jsonb); end if;
  return jsonb_build_object('enabled', true, 'server_now', now(), 'missions', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id, 'period', m.period, 'metric', m.metric, 'target', m.target,
             'title', jsonb_build_object('fr', m.title_fr, 'en', m.title_en),
             'reward', jsonb_build_object('xp', m.reward_xp, 'coins', m.reward_coins, 'items', m.reward_items),
             'progress', least(m.target, public._mission_progress(v_me, m.metric, p.starts_at, p.ends_at)),
             'claimed', exists (select 1 from public.mission_claims c where c.player_id = v_me and c.mission_id = m.id and c.period_key = p.period_key),
             'resets_at', p.ends_at) order by m.period, m.created_at)
    from public.missions m cross join lateral public._period(m.period) p
    where m.is_active and (m.starts_at is null or m.starts_at <= now()) and (m.ends_at is null or m.ends_at > now())), '[]'::jsonb));
end $$;

create function public.mission_claim(p_mission_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  v_m  public.missions;
  v_p  record;
begin
  select * into v_m from public.missions where id = p_mission_id and is_active
    and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now());
  if not found then raise exception 'mission_not_found' using errcode = 'P0002'; end if;
  select * into v_p from public._period(v_m.period);
  perform pg_advisory_xact_lock(hashtext('mission:' || v_me || ':' || v_m.id));
  if exists (select 1 from public.mission_claims where player_id = v_me and mission_id = v_m.id and period_key = v_p.period_key) then
    raise exception 'mission_already_claimed' using errcode = '55000';
  end if;
  if public._mission_progress(v_me, v_m.metric, v_p.starts_at, v_p.ends_at) < v_m.target then
    raise exception 'mission_incomplete' using errcode = '55000';
  end if;
  insert into public.mission_claims (player_id, mission_id, period_key) values (v_me, v_m.id, v_p.period_key);
  perform public._grant(v_me, v_m.reward_xp, v_m.reward_coins, v_m.reward_items, 'mission_reward', 'mission', v_m.id::text,
                        'mission:' || v_me || ':' || v_m.id || ':' || v_p.period_key);
  return public.missions_status();
end $$;

-- Historique des transactions du joueur (XP, Quiz Coins, objets), du plus récent au plus ancien.
create function public.get_my_transactions(p_limit integer default 50, p_offset integer default 0) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(t order by t.created_at desc, t.id desc), '[]') from (
    select * from (
      select 'r' || r.id as id, r.kind as kind, null::text as item_key, r.amount as amount, r.reason, r.created_at
      from public.reward_ledger r where r.player_id = public._me()
      union all
      select 'i' || i.id, 'item', i.item_key, i.quantity, i.reason, i.created_at
      from public.inventory_ledger i where i.player_id = public._me()
    ) u order by u.created_at desc, u.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
  ) t
$$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
alter table public.item_catalog enable row level security;
alter table public.inventory_ledger enable row level security;
alter table public.daily_claims enable row level security;
alter table public.missions enable row level security;
alter table public.mission_claims enable row level security;
alter table public.quiz_attempt_bonuses enable row level security;

grant select on public.item_catalog to anon, authenticated;
create policy item_catalog_read on public.item_catalog for select to anon, authenticated using (true);
-- Missions : définies par l'équipe (administrateur et plus), lues par le back-office ; les joueurs
-- les reçoivent par missions_status().
grant select, insert, update, delete on public.missions to authenticated;
create policy missions_staff_read on public.missions for select to authenticated using ((select public.has_admin_role('moderator')));
create policy missions_admin_write on public.missions for all to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
-- Journaux : lecture de ses propres lignes, aucune écriture client.
grant select on public.inventory_ledger, public.daily_claims, public.mission_claims to authenticated;
create policy inventory_ledger_owner_read on public.inventory_ledger for select to authenticated using (player_id = (select auth.uid()));
create policy daily_claims_owner_read on public.daily_claims for select to authenticated using (player_id = (select auth.uid()));
create policy mission_claims_owner_read on public.mission_claims for select to authenticated using (player_id = (select auth.uid()));

do $$
declare f text;
begin
  foreach f in array array[
    '_me()', '_coins_balance(uuid)', '_item_balance(uuid, text)', '_calendar_tz()', '_period(text)',
    '_grant(uuid, integer, integer, jsonb, text, text, text, text)', '_mission_progress(uuid, text, timestamptz, timestamptz)']
  loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'get_my_inventory()', 'shop_catalog()', 'shop_buy(text, uuid)', 'quiz_use_bonus(uuid, integer, text)', 'quiz_my_bonuses(uuid)',
    'daily_status()', 'daily_claim()', 'missions_status()', 'mission_claim(uuid)', 'get_my_transactions(integer, integer)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Back-office : état des barèmes économiques (lecture seule, modérateur et plus). Les valeurs
-- elles-mêmes se décident hors de l'interface (§21) ; l'équipe voit seulement ce qui est actif.
create function public.admin_economy_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'timezone', public._calendar_tz(),
    'calendar', (select value from public.app_settings where key = 'calendar_rules'),
    'daily', (select value from public.app_settings where key = 'daily_rules'),
    'shop', (select value from public.app_settings where key = 'shop_rules'));
end $$;
revoke execute on function public.admin_economy_status() from public, anon;
grant execute on function public.admin_economy_status() to authenticated;

-- Missions « démonstration » : mêmes protections que le contenu (migration 0011).
create or replace function public._reject_demo_content() returns trigger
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
    when 'missions' then coalesce(r ->> 'title_fr', '') like '[DÉMO]%' or coalesce(r ->> 'title_en', '') like '[DEMO]%'
    else false end;
  if v_demo and not public._demo_content_allowed() then
    raise exception 'demo_content_forbidden' using errcode = '42501',
      hint = 'Contenu de démonstration réservé au backend local de développement.';
  end if;
  return new;
end $$;
revoke execute on function public._reject_demo_content() from public, anon, authenticated;
create trigger missions_reject_demo before insert or update on public.missions
  for each row execute function public._reject_demo_content();
