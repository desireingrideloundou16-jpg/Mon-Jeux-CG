-- =============================================================================
-- Migration 0018 — Défis collectifs, récompenses de retour, vie contre publicité
-- vérifiée, collections de cartes, mini-jeux.
-- (Pas de véhicules, d'accessoires ni de cosmétiques : retirés du périmètre, cf. 0017.)
--
-- - Catalogues (collections, défis collectifs) : saisis par l'équipe dans le
--   back-office ; AUCUN contenu fourni par cette migration. Contenus « [DÉMO] » refusés
--   hors backend local.
-- - Valeurs NON DÉFINIES (§21) désactivées par défaut :
--     comeback_rules.inactive_days = null → aucune récompense de retour ;
--     ad_rules.provider = null            → aucune vie contre publicité ;
--     minigame_rules.*.question_count = null → mini-jeu fermé.
-- - Publicité récompensée : le joueur ne peut JAMAIS déclarer lui-même avoir vu une
--   publicité. Une vie n'est rendue que contre une vérification enregistrée côté serveur
--   (callback de la régie, à écrire quand la régie sera choisie).
-- - Mini-jeux : nouveaux formats sur le moteur de parties existant (aucune vie perdue).
--
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

insert into public.app_settings (key, value, description) values
  ('comeback_rules', '{"inactive_days": null, "xp": 0, "coins": 0, "items": {}, "claim_days": 7}',
   'Récompense de retour : NON DÉFINIE (§21). inactive_days = absence minimale (jours) ; null = désactivée. claim_days = délai pour la réclamer.'),
  ('ad_rules', '{"provider": null, "daily_cap": null}',
   'Vie contre publicité récompensée : régie NON CHOISIE (§21). provider = null → désactivé. daily_cap = vies par jour (null = désactivé).'),
  ('minigame_rules', '{"true_false": {"question_count": null}, "photo": {"question_count": null}}',
   'Mini-jeux (Vrai ou faux express, Photo mystère) : nombre de questions NON DÉFINI (§21) ; null = fermé.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Défis collectifs (objectif commun à tous les joueurs, ou à une région)
-- ---------------------------------------------------------------------------
create table public.collective_challenges (
  id               uuid primary key default gen_random_uuid(),
  title_fr         text not null check (btrim(title_fr) <> '' and char_length(title_fr) <= 120),
  title_en         text not null check (btrim(title_en) <> '' and char_length(title_en) <= 120),
  description_fr   text check (description_fr is null or char_length(description_fr) <= 500),
  description_en   text check (description_en is null or char_length(description_en) <= 500),
  metric           text not null check (metric in ('correct_answers', 'attempts_played', 'destinations_completed')),
  target           bigint not null check (target between 1 and 1000000000),
  region_code      text references public.regions (code),
  min_contribution integer not null default 1 check (min_contribution between 1 and 100000),
  reward_xp        integer not null default 0 check (reward_xp between 0 and 100000),
  reward_coins     integer not null default 0 check (reward_coins between 0 and 100000),
  reward_items     jsonb not null default '{}' check (jsonb_typeof(reward_items) = 'object'),
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  is_published     boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  created_by       uuid references auth.users (id) on delete set null,
  updated_by       uuid references auth.users (id) on delete set null,
  constraint collective_window check (ends_at > starts_at)
);

create table public.collective_claims (
  challenge_id uuid not null references public.collective_challenges (id) on delete cascade,
  player_id    uuid not null references public.profiles (id) on delete cascade,
  claimed_at   timestamptz not null default now(),
  primary key (challenge_id, player_id)
);

-- ---------------------------------------------------------------------------
-- Récompense de retour : offre détectée à la première connexion après une absence
-- ---------------------------------------------------------------------------
create table public.comeback_offers (
  id            uuid primary key default gen_random_uuid(),
  player_id     uuid not null references public.profiles (id) on delete cascade,
  absent_since  timestamptz not null,
  detected_at   timestamptz not null default now(),
  expires_at    timestamptz not null,
  claimed_at    timestamptz
);
create unique index comeback_offers_one_open on public.comeback_offers (player_id) where claimed_at is null;

-- ---------------------------------------------------------------------------
-- Vie contre publicité : vérifications enregistrées par le SERVEUR (callback de la régie)
-- ---------------------------------------------------------------------------
create table public.ad_verifications (
  id                uuid primary key default gen_random_uuid(),
  player_id         uuid not null references public.profiles (id) on delete cascade,
  provider          text not null check (char_length(provider) between 2 and 40),
  provider_event_id text not null check (char_length(provider_event_id) between 1 and 200),
  verified_at       timestamptz not null default now(),
  consumed_at       timestamptz,
  unique (provider, provider_event_id)
);

-- ---------------------------------------------------------------------------
-- Collections : cartes débloquées par les actions du jeu (calculées par le serveur)
-- ---------------------------------------------------------------------------
create table public.collections (
  key                 text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  title_fr            text not null check (btrim(title_fr) <> '' and char_length(title_fr) <= 120),
  title_en            text not null check (btrim(title_en) <> '' and char_length(title_en) <= 120),
  description_fr      text check (description_fr is null or char_length(description_fr) <= 500),
  description_en      text check (description_en is null or char_length(description_en) <= 500),
  reward_xp           integer not null default 0 check (reward_xp between 0 and 100000),
  reward_coins        integer not null default 0 check (reward_coins between 0 and 100000),
  reward_items        jsonb not null default '{}' check (jsonb_typeof(reward_items) = 'object'),
  is_published        boolean not null default false,
  sort_order          integer not null default 0,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references auth.users (id) on delete set null,
  updated_by          uuid references auth.users (id) on delete set null
);

create table public.collection_cards (
  key            text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  collection_key text not null references public.collections (key) on delete cascade,
  name_fr        text not null check (btrim(name_fr) <> '' and char_length(name_fr) <= 80),
  name_en        text not null check (btrim(name_en) <> '' and char_length(name_en) <= 80),
  description_fr text check (description_fr is null or char_length(description_fr) <= 500),
  description_en text check (description_en is null or char_length(description_en) <= 500),
  image_path     text check (image_path is null or image_path ~ '^collections/[a-z0-9_-]{1,40}/[a-z0-9_-]{1,64}\.(webp|jpg|png)$'),
  image_rights_verified boolean not null default false,
  unlock_kind    text not null check (unlock_kind in ('destination_completed', 'category_correct', 'level_reached', 'tournament_played', 'duel_won')),
  unlock_ref     text,
  unlock_count   integer not null default 1 check (unlock_count between 1 and 100000),
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  created_by     uuid references auth.users (id) on delete set null,
  updated_by     uuid references auth.users (id) on delete set null,
  constraint collection_cards_ref check (
    (unlock_kind in ('destination_completed', 'category_correct')) = (unlock_ref is not null))
);
create index collection_cards_collection_idx on public.collection_cards (collection_key, sort_order);

create table public.collection_claims (
  collection_key text not null references public.collections (key) on delete cascade,
  player_id      uuid not null references public.profiles (id) on delete cascade,
  claimed_at     timestamptz not null default now(),
  primary key (collection_key, player_id)
);

-- ---------------------------------------------------------------------------
-- Mini-jeux : nouveaux formats de partie
-- ---------------------------------------------------------------------------
alter table public.quiz_attempts drop constraint quiz_attempts_mode_check;
alter table public.quiz_attempts
  add constraint quiz_attempts_mode_check check (mode in ('adventure', 'daily_challenge', 'category', 'duel', 'tournament', 'event', 'minigame')),
  add column minigame_key text check (minigame_key in ('true_false', 'photo')),
  add constraint quiz_attempts_minigame check ((mode = 'minigame') = (minigame_key is not null));

-- Clé du mini-jeu posée à la création (réglage local à la transaction, lu par ce déclencheur).
create function public._quiz_attempts_minigame_key() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.mode = 'minigame' and new.minigame_key is null then
    new.minigame_key := nullif(current_setting('jcc.minigame_key', true), '');
  end if;
  return new;
end $$;
create trigger quiz_attempts_minigame_key before insert on public.quiz_attempts
  for each row execute function public._quiz_attempts_minigame_key();

create or replace function public._quiz_attempt_json(p_attempt uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'mode', a.mode, 'destination_id', a.destination_id, 'category_key', a.category_key,
    'daily_day', a.daily_day, 'duel_id', a.duel_id, 'tournament_id', a.tournament_id, 'minigame_key', a.minigame_key,
    'status', a.status, 'question_count', a.question_count, 'pass_threshold', a.pass_threshold,
    'answered_count', a.answered_count, 'correct_count', a.correct_count,
    'score', a.score, 'perfect_bonus', a.perfect_bonus, 'best_streak', a.best_streak,
    'started_at', a.started_at, 'finished_at', a.finished_at)
  from public.quiz_attempts a where a.id = p_attempt
$$;

-- ---------------------------------------------------------------------------
-- Droits, horodatage, journal, garde « démo »
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['collective_challenges', 'collections', 'collection_cards'] loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function public._stamp_content()', t || '_stamp', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public._audit_content_change()', t || '_audit', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.has_admin_role(''moderator'')))', t || '_staff_read', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.has_admin_role(''admin''))) with check ((select public.has_admin_role(''admin'')))', t || '_admin_write', t);
  end loop;
  foreach t in array array['collective_claims', 'comeback_offers', 'ad_verifications', 'collection_claims'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on table public.collective_challenges, public.collections, public.collection_cards from anon;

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
    when 'tournaments' then coalesce(r ->> 'name_fr', '') like '[DÉMO]%' or coalesce(r ->> 'name_en', '') like '[DEMO]%'
    when 'collection_cards' then coalesce(r ->> 'name_fr', '') like '[DÉMO]%' or coalesce(r ->> 'name_en', '') like '[DEMO]%'
    when 'collections' then coalesce(r ->> 'title_fr', '') like '[DÉMO]%' or coalesce(r ->> 'title_en', '') like '[DEMO]%'
    when 'collective_challenges' then coalesce(r ->> 'title_fr', '') like '[DÉMO]%' or coalesce(r ->> 'title_en', '') like '[DEMO]%'
    else false end;
  if v_demo and not public._demo_content_allowed() then
    raise exception 'demo_content_forbidden' using errcode = '42501',
      hint = 'Contenu de démonstration réservé au backend local de développement.';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['collective_challenges', 'collections', 'collection_cards'] loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function public._reject_demo_content()', t || '_reject_demo', t);
  end loop;
end $$;

-- Récompenses saisies : objets connus, quantités entières positives.
create function public._extras_rewards_check() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from jsonb_each(new.reward_items) e(k, v)
             where k not in (select key from public.item_catalog) or jsonb_typeof(v) <> 'number' or (v::text)::numeric <> floor((v::text)::numeric)
                or (v::text)::integer not between 1 and 1000) then
    raise exception 'invalid_reward' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger collective_challenges_rewards before insert or update on public.collective_challenges
  for each row execute function public._extras_rewards_check();
create trigger collections_rewards before insert or update on public.collections
  for each row execute function public._extras_rewards_check();

-- ---------------------------------------------------------------------------
-- Aides
-- ---------------------------------------------------------------------------
create function public._my_level(p_player uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select public._level_of((select coalesce(sum(amount), 0) from public.reward_ledger where player_id = p_player and kind = 'xp'))
$$;

-- ---------------------------------------------------------------------------
-- Défis collectifs
-- ---------------------------------------------------------------------------
create function public._collective_total(c public.collective_challenges) returns bigint
language sql stable security definer set search_path = '' as $$
  select case c.metric
    when 'correct_answers' then (select count(*) from public.quiz_attempt_questions aq
                                  join public.quiz_attempts a on a.id = aq.attempt_id join public.profiles p on p.id = a.player_id
                                  where aq.is_correct and aq.answered_at >= c.starts_at and aq.answered_at < c.ends_at
                                    and (c.region_code is null or p.region_code = c.region_code))
    when 'attempts_played' then (select count(*) from public.quiz_attempts a join public.profiles p on p.id = a.player_id
                                  where a.status in ('passed', 'failed') and a.finished_at >= c.starts_at and a.finished_at < c.ends_at
                                    and (c.region_code is null or p.region_code = c.region_code))
    when 'destinations_completed' then (select count(*) from public.player_destination_progress d join public.profiles p on p.id = d.player_id
                                  where d.completed_at >= c.starts_at and d.completed_at < c.ends_at
                                    and (c.region_code is null or p.region_code = c.region_code))
  end
$$;

create function public._collective_json(c public.collective_challenges, p_me uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_total   bigint := public._collective_total(c);
  v_mine    integer := public._mission_progress(p_me, c.metric, c.starts_at, c.ends_at);
  v_region  boolean := c.region_code is null or c.region_code = (select region_code from public.profiles where id = p_me);
begin
  return jsonb_build_object(
    'id', c.id, 'title', jsonb_build_object('fr', c.title_fr, 'en', c.title_en),
    'description', jsonb_build_object('fr', c.description_fr, 'en', c.description_en),
    'metric', c.metric, 'target', c.target, 'region_code', c.region_code, 'min_contribution', c.min_contribution,
    'reward', jsonb_build_object('xp', c.reward_xp, 'coins', c.reward_coins, 'items', c.reward_items),
    'starts_at', c.starts_at, 'ends_at', c.ends_at,
    'state', case when now() < c.starts_at then 'upcoming' when now() < c.ends_at then 'open' else 'ended' end,
    'total', v_total, 'reached', v_total >= c.target,
    'eligible_region', v_region, 'my_contribution', case when v_region then v_mine else 0 end,
    'claimed', exists (select 1 from public.collective_claims where challenge_id = c.id and player_id = p_me),
    'claimable', v_region and v_total >= c.target and v_mine >= c.min_contribution
                 and now() < c.ends_at + interval '7 days'
                 and not exists (select 1 from public.collective_claims where challenge_id = c.id and player_id = p_me));
end $$;

create function public.collective_challenges_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  return coalesce((select jsonb_agg(public._collective_json(c, v_me) order by c.ends_at)
                   from public.collective_challenges c
                   where c.is_published and c.ends_at > now() - interval '7 days'), '[]');
end $$;

create function public.collective_claim(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  v_c  public.collective_challenges;
begin
  select * into v_c from public.collective_challenges where id = p_id and is_published;
  if v_c.id is null then raise exception 'challenge_not_found' using errcode = 'P0002'; end if;
  perform pg_advisory_xact_lock(hashtext('collective:' || v_me || ':' || p_id));
  if not (public._collective_json(v_c, v_me) ->> 'claimable')::boolean then
    raise exception 'challenge_not_claimable' using errcode = '55000';
  end if;
  insert into public.collective_claims (challenge_id, player_id) values (p_id, v_me);
  perform public._grant(v_me, v_c.reward_xp, v_c.reward_coins, v_c.reward_items, 'collective_reward', 'collective_challenge', p_id::text,
                        'collective:' || p_id || ':' || v_me);
  return public._collective_json(v_c, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- Récompense de retour
-- ---------------------------------------------------------------------------
create function public._comeback_days() returns integer
language sql stable security definer set search_path = '' as $$
  select case when jsonb_typeof(value -> 'inactive_days') = 'number' and (value ->> 'inactive_days')::integer between 1 and 365
              then (value ->> 'inactive_days')::integer end
  from public.app_settings where key = 'comeback_rules'
$$;

-- Dernière activité connue avant maintenant (activité privée, parties, récompenses quotidiennes).
create function public._last_activity(p_player uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select greatest(
    (select last_seen_at from public.player_activity where player_id = p_player),
    (select max(finished_at) from public.quiz_attempts where player_id = p_player),
    (select max(claimed_at) from public.daily_claims where player_id = p_player))
$$;

-- Activité : détecte un retour après absence (avant de mettre à jour la date d'activité).
create or replace function public.activity_ping() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v      uuid := public._me();
  v_days integer := public._comeback_days();
  v_last timestamptz := public._last_activity(v);
begin
  if v_days is not null and v_last is not null and v_last < now() - make_interval(days => v_days)
     and not exists (select 1 from public.comeback_offers where player_id = v and claimed_at is null and expires_at > now()) then
    delete from public.comeback_offers where player_id = v and claimed_at is null;
    insert into public.comeback_offers (player_id, absent_since, expires_at)
    values (v, v_last, now() + make_interval(days => greatest(coalesce(public._rule_int('comeback_rules', 'claim_days'), 7), 1)));
  end if;
  insert into public.player_activity (player_id, last_seen_at) values (v, now())
  on conflict (player_id) do update set last_seen_at = now();
  return jsonb_build_object('unread_notifications', (select count(*) from public.notifications where player_id = v and read_at is null),
                            'comeback', exists (select 1 from public.comeback_offers where player_id = v and claimed_at is null and expires_at > now()),
                            'server_now', now());
end $$;

create function public.comeback_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me    uuid := public._me();
  v_rules jsonb := (select value from public.app_settings where key = 'comeback_rules');
  v_o     public.comeback_offers;
begin
  select * into v_o from public.comeback_offers where player_id = v_me and claimed_at is null and expires_at > now();
  return jsonb_build_object(
    'enabled', public._comeback_days() is not null,
    'inactive_days', public._comeback_days(),
    'offer', case when v_o.id is not null then jsonb_build_object(
               'id', v_o.id, 'absent_since', v_o.absent_since, 'expires_at', v_o.expires_at,
               'days_away', floor(extract(epoch from (v_o.detected_at - v_o.absent_since)) / 86400)::integer) end,
    'reward', jsonb_build_object('xp', greatest(coalesce((v_rules ->> 'xp')::integer, 0), 0),
                                 'coins', greatest(coalesce((v_rules ->> 'coins')::integer, 0), 0),
                                 'items', coalesce(v_rules -> 'items', '{}')));
end $$;

create function public.comeback_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public._me();
  v_rules jsonb := (select value from public.app_settings where key = 'comeback_rules');
  v_o     public.comeback_offers;
  v_items jsonb;
begin
  if public._comeback_days() is null then raise exception 'comeback_disabled' using errcode = '55000'; end if;
  select * into v_o from public.comeback_offers where player_id = v_me and claimed_at is null and expires_at > now() for update;
  if v_o.id is null then raise exception 'no_comeback_offer' using errcode = 'P0002'; end if;
  update public.comeback_offers set claimed_at = now() where id = v_o.id;
  select coalesce(jsonb_object_agg(k, v), '{}') into v_items from jsonb_each(coalesce(v_rules -> 'items', '{}')) e(k, v)
  where k in (select key from public.item_catalog) and jsonb_typeof(v) = 'number';
  perform public._grant(v_me, greatest(coalesce((v_rules ->> 'xp')::integer, 0), 0), greatest(coalesce((v_rules ->> 'coins')::integer, 0), 0),
                        v_items, 'comeback_reward', 'comeback', v_o.id::text, 'comeback:' || v_o.id);
  return jsonb_build_object('status', 'ok', 'progress', public.get_my_progress());
end $$;

-- ---------------------------------------------------------------------------
-- Vie contre publicité vérifiée par le serveur
-- ---------------------------------------------------------------------------
create function public._ad_provider() returns text
language sql stable security definer set search_path = '' as $$
  select nullif(btrim(value ->> 'provider'), '') from public.app_settings where key = 'ad_rules'
$$;

create function public.ad_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me  uuid := public._me();
  v_cap integer := public._rule_int('ad_rules', 'daily_cap');
begin
  return jsonb_build_object(
    'enabled', public._ad_provider() is not null and v_cap is not null and v_cap > 0,
    'provider', public._ad_provider(), 'daily_cap', v_cap,
    'used_today', (select count(*) from public.ad_verifications where player_id = v_me and consumed_at > now() - interval '1 day'));
end $$;

create function public.ad_life_claim(p_verification_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public._me();
  v_cap   integer := public._rule_int('ad_rules', 'daily_cap');
  v_v     public.ad_verifications;
  v_lives public.player_lives;
begin
  if public._ad_provider() is null or v_cap is null or v_cap <= 0 then raise exception 'ads_disabled' using errcode = '55000'; end if;
  perform pg_advisory_xact_lock(hashtext('ads:' || v_me));
  select * into v_v from public.ad_verifications where id = p_verification_id and player_id = v_me and provider = public._ad_provider() for update;
  if v_v.id is null then raise exception 'ad_not_verified' using errcode = 'P0002'; end if;
  if v_v.consumed_at is not null then raise exception 'ad_already_used' using errcode = '55000'; end if;
  if (select count(*) from public.ad_verifications where player_id = v_me and consumed_at > now() - interval '1 day') >= v_cap then
    raise exception 'ad_daily_cap' using errcode = '55000';
  end if;
  v_lives := public._lives_settle(v_me);
  if v_lives.lives >= public._cfg_int('lives_rules', 'max', 3) then raise exception 'lives_full' using errcode = '55000'; end if;
  update public.ad_verifications set consumed_at = now() where id = v_v.id;
  update public.player_lives set lives = lives + 1, updated_at = now() where player_id = v_me;
  return jsonb_build_object('status', 'ok', 'lives', public._lives_json(public._lives_settle(v_me)));
end $$;

-- ---------------------------------------------------------------------------
-- Collections
-- ---------------------------------------------------------------------------
create function public._card_progress(p_player uuid, c public.collection_cards) returns integer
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
  end)::integer
$$;

create function public._collection_json(k text, p_me uuid) returns jsonb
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
                         -- Carte verrouillée : nom et description visibles, image seulement une fois débloquée et ses droits vérifiés.
                         'name', jsonb_build_object('fr', c.name_fr, 'en', c.name_en),
                         'description', case when c.progress >= c.unlock_count then jsonb_build_object('fr', c.description_fr, 'en', c.description_en) end,
                         'image_path', case when c.progress >= c.unlock_count and c.image_rights_verified then c.image_path end)
                       order by c.sort_order, c.key) from cards c), '[]'),
    'unlocked', (select count(*) from cards c where c.progress >= c.unlock_count),
    'total', (select count(*) from cards),
    'claimed', exists (select 1 from public.collection_claims where collection_key = col.key and player_id = p_me))
  from public.collections col where col.key = k
$$;

create function public.collections_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  return coalesce((select jsonb_agg(public._collection_json(c.key, v_me) order by c.sort_order, c.key)
                   from public.collections c
                   where c.is_published and exists (select 1 from public.collection_cards x where x.collection_key = c.key)), '[]');
end $$;

create function public.collection_claim(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me  uuid := public._me();
  v_col public.collections;
  v_j   jsonb;
begin
  select * into v_col from public.collections where key = p_key and is_published;
  if v_col.key is null then raise exception 'collection_not_found' using errcode = 'P0002'; end if;
  perform pg_advisory_xact_lock(hashtext('collection:' || v_me || ':' || p_key));
  v_j := public._collection_json(p_key, v_me);
  if (v_j ->> 'claimed')::boolean then raise exception 'collection_already_claimed' using errcode = '55000'; end if;
  if (v_j ->> 'total')::integer = 0 or (v_j ->> 'unlocked')::integer < (v_j ->> 'total')::integer then
    raise exception 'collection_incomplete' using errcode = '55000';
  end if;
  insert into public.collection_claims (collection_key, player_id) values (p_key, v_me);
  perform public._grant(v_me, v_col.reward_xp, v_col.reward_coins, v_col.reward_items, 'collection_reward', 'collection', p_key,
                        'collection:' || p_key || ':' || v_me);
  return public._collection_json(p_key, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- Mini-jeux
-- ---------------------------------------------------------------------------
create function public._minigame_count(p_key text) returns integer
language sql stable security definer set search_path = '' as $$
  select case when jsonb_typeof(value -> p_key -> 'question_count') = 'number'
                   and (value -> p_key ->> 'question_count')::integer between 1 and 50
              then (value -> p_key ->> 'question_count')::integer end
  from public.app_settings where key = 'minigame_rules'
$$;

create function public._minigame_format(p_key text) returns text
language sql immutable set search_path = '' as $$
  select case p_key when 'true_false' then 'true_false' when 'photo' then 'photo_id' end
$$;

create function public.minigames_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._me();
  return (select jsonb_agg(jsonb_build_object(
            'key', k, 'question_count', public._minigame_count(k),
            'available', (select count(*) from public.questions q where q.status = 'published' and q.format = public._minigame_format(k)),
            'enabled', public._minigame_count(k) is not null
                       and (select count(*) from public.questions q where q.status = 'published' and q.format = public._minigame_format(k)) >= public._minigame_count(k))
          order by n)
          from unnest(array['true_false', 'photo']) with ordinality u(k, n));
end $$;

create function public.quiz_start_minigame(p_key text, p_request_id uuid) returns jsonb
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
  if p_key not in ('true_false', 'photo') then raise exception 'invalid_request' using errcode = '22023'; end if;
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
    select q.id from public.questions q left join seen s on s.question_id = q.id
    where q.status = 'published' and q.format = public._minigame_format(p_key)
    order by coalesce(s.n, 0), s.last_seen nulls first, random() limit v_count) x;
  if coalesce(cardinality(v_ids), 0) < v_count then raise exception 'not_enough_questions' using errcode = 'P0002'; end if;
  perform set_config('jcc.minigame_key', p_key, true);
  v_id := public._quiz_create_attempt(v_uid, 'minigame', p_request_id, v_ids, 0, null, null, null);
  perform set_config('jcc.minigame_key', '', true);
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', false, 'lives', public._lives_json(public._lives_settle(v_uid)));
end $$;

-- ---------------------------------------------------------------------------
-- Back-office : état (lecture seule)
-- ---------------------------------------------------------------------------
create function public.admin_extras_status() returns jsonb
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
                    'available', (select count(*) from public.questions q where q.status = 'published' and q.format = public._minigame_format(k))))
                  from unnest(array['true_false', 'photo']) k),
    'collections_claimed', (select count(*) from public.collection_claims),
    'collective', (select coalesce(jsonb_object_agg(c.id, jsonb_build_object('total', public._collective_total(c),
                                    'claims', (select count(*) from public.collective_claims x where x.challenge_id = c.id))), '{}')
                   from public.collective_challenges c));
end $$;

do $$
declare f text;
begin
  foreach f in array array['_extras_rewards_check()', '_quiz_attempts_minigame_key()', '_my_level(uuid)',
                           '_collective_total(public.collective_challenges)', '_collective_json(public.collective_challenges, uuid)',
                           '_comeback_days()', '_last_activity(uuid)', '_ad_provider()', '_card_progress(uuid, public.collection_cards)',
                           '_collection_json(text, uuid)', '_minigame_count(text)', '_minigame_format(text)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['activity_ping()', 'collective_challenges_list()', 'collective_claim(uuid)',
                           'comeback_status()', 'comeback_claim()', 'ad_status()', 'ad_life_claim(uuid)', 'collections_overview()',
                           'collection_claim(text)', 'minigames_catalog()', 'quiz_start_minigame(text, uuid)', 'admin_extras_status()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Compartiments Storage des visuels (publics en lecture ; écriture : administrateur).
-- ---------------------------------------------------------------------------
do $storage$
declare b text;
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'Schéma storage absent : compartiment « collections » non créé (environnement de test).';
    return;
  end if;
  foreach b in array array['collections'] loop
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (b, b, true, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
    on conflict (id) do nothing;
    execute format($p$create policy %I on storage.objects for insert to authenticated
      with check (bucket_id = %L and name like %L and (select public.has_admin_role('admin')))$p$, b || '_admin_insert', b, b || '/%');
    execute format($p$create policy %I on storage.objects for update to authenticated
      using (bucket_id = %L and (select public.has_admin_role('admin')))
      with check (bucket_id = %L and name like %L and (select public.has_admin_role('admin')))$p$, b || '_admin_update', b, b, b || '/%');
    execute format($p$create policy %I on storage.objects for delete to authenticated
      using (bucket_id = %L and (select public.has_admin_role('admin')))$p$, b || '_admin_delete', b);
  end loop;
end
$storage$;
