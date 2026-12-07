-- =============================================================================
-- Migration 0013 — Modes de jeu (cahier §7.2 à §7.4) : quiz par catégorie, défi
-- quotidien et duel asynchrone. Ils réutilisent le moteur de la migration 0007
-- (question suivante, réponse, chronomètre serveur, score, reprise, abandon).
--
-- Règles :
-- - Le serveur choisit les questions, fixe le temps et calcule le score ; le client
--   n'envoie que des intentions (démarrer, accepter, refuser).
-- - Seul le mode aventure retire des vies (règle existante du moteur, inchangée).
-- - Le duel asynchrone : mêmes questions et même temps pour les deux joueurs, sans
--   bonus de rapidité (§7.2) ; les résultats de l'adversaire restent cachés tant que
--   les deux parties ne sont pas terminées.
-- - Le défi quotidien : la même liste de questions pour tous les joueurs du jour
--   (figée au premier appel), une partie par jour, jour défini par le calendrier de
--   la migration 0012.
-- - Valeurs NON DÉFINIES (§21) : DÉSACTIVÉES par défaut (null) et réglables sans
--   redéploiement dans app_settings :
--     daily_challenge_rules.question_count = null → défi quotidien désactivé ;
--     category_quiz_rules.question_count   = null → quiz par catégorie désactivé ;
--     duel_rules.question_count / expiry_hours / max_pending = null → duels désactivés ;
--     récompenses = 0.
--
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

insert into public.app_settings (key, value, description) values
  ('daily_challenge_rules', '{"question_count": null, "reward_xp": 0, "reward_coins": 0}',
   'Défi quotidien (§7.3) : nombre de questions et récompense de participation NON DÉFINIS (§21). '
   'question_count null = défi désactivé ; nécessite aussi calendar_rules.timezone.'),
  ('category_quiz_rules', '{"question_count": null, "pass_threshold": null}',
   'Quiz par catégorie (§7.4) : nombre de questions NON DÉFINI (§21). question_count null = mode désactivé. '
   'pass_threshold null = pas de seuil de réussite (partie simplement terminée).'),
  ('duel_rules', '{"question_count": null, "expiry_hours": null, "max_pending": null, "win_xp": 0, "win_coins": 0}',
   'Duel asynchrone (§7.2) : nombre de questions, délai d''acceptation, nombre de défis en attente et récompense du '
   'vainqueur NON DÉFINIS (§21). Une valeur null = duels désactivés. Règles de reconnexion et d''abandon à valider.')
on conflict (key) do nothing;

-- Entier strictement positif d'un paramètre, ou null (non défini).
create function public._rule_int(p_key text, p_field text) returns integer
language sql stable security definer set search_path = '' as $$
  select case when jsonb_typeof(value -> p_field) = 'number'
                   and (value ->> p_field)::numeric = floor((value ->> p_field)::numeric)
                   and (value ->> p_field)::numeric between 1 and 1000000
              then (value ->> p_field)::integer end
  from public.app_settings where key = p_key
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.daily_challenges (
  day          date primary key,
  question_ids uuid[] not null check (cardinality(question_ids) between 1 and 50),
  created_at   timestamptz not null default now()
);

create table public.duels (
  id                 uuid primary key default gen_random_uuid(),
  challenger_id      uuid not null references public.profiles (id) on delete cascade,
  opponent_id        uuid not null references public.profiles (id) on delete cascade,
  request_id         uuid not null,
  status             text not null default 'pending' check (status in ('pending', 'active', 'completed', 'declined', 'expired')),
  result             text check (result in ('challenger', 'opponent', 'draw', 'no_contest')),
  category_key       text references public.quiz_categories (key) on delete restrict,
  question_ids       uuid[] not null check (cardinality(question_ids) between 1 and 50),
  challenger_attempt uuid,
  opponent_attempt   uuid,
  created_at         timestamptz not null default now(),
  expires_at         timestamptz not null,
  accepted_at        timestamptz,
  resolved_at        timestamptz,
  unique (challenger_id, request_id),
  constraint duels_distinct_players check (challenger_id <> opponent_id)
);
create index duels_challenger_idx on public.duels (challenger_id, created_at desc);
create index duels_opponent_idx on public.duels (opponent_id, created_at desc);

alter table public.quiz_attempts
  add column daily_day date,
  add column duel_id uuid references public.duels (id) on delete set null;
-- Une seule partie de défi quotidien par joueur et par jour.
create unique index quiz_attempts_daily_once on public.quiz_attempts (player_id, daily_day) where mode = 'daily_challenge';
alter table public.duels
  add constraint duels_challenger_attempt_fk foreign key (challenger_attempt) references public.quiz_attempts (id) on delete set null,
  add constraint duels_opponent_attempt_fk foreign key (opponent_attempt) references public.quiz_attempts (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Moteur : état d'une partie (mode et contexte en plus) et fin de partie
-- ---------------------------------------------------------------------------
create or replace function public._quiz_attempt_json(p_attempt uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'mode', a.mode, 'destination_id', a.destination_id, 'category_key', a.category_key,
    'daily_day', a.daily_day, 'duel_id', a.duel_id, 'status', a.status,
    'question_count', a.question_count, 'pass_threshold', a.pass_threshold,
    'answered_count', a.answered_count, 'correct_count', a.correct_count,
    'score', a.score, 'perfect_bonus', a.perfect_bonus, 'best_streak', a.best_streak,
    'started_at', a.started_at, 'finished_at', a.finished_at)
  from public.quiz_attempts a where a.id = p_attempt
$$;

-- Prépare un démarrage : authentification, profil verrouillé, demande déjà traitée
-- (renvoie son identifiant), parties abandonnées depuis trop longtemps closes.
create function public._quiz_begin(p_uid uuid, p_request uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_stale uuid;
begin
  if p_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if p_request is null then raise exception 'invalid_request' using errcode = '22023'; end if;
  perform 1 from public.profiles where id = p_uid for update;
  if not found then raise exception 'profile_not_found' using errcode = 'P0002'; end if;
  select id into v_id from public.quiz_attempts where player_id = p_uid and request_id = p_request;
  if found then return v_id; end if;
  for v_stale in select id from public.quiz_attempts where player_id = p_uid and status = 'in_progress' loop
    perform public._quiz_expire_if_stale(v_stale);
  end loop;
  return null;
end $$;

-- Crée une partie et ses questions (même construction que l'aventure : ordre des propositions
-- fixé par le serveur, bonne réponse figée, temps et points selon la difficulté).
create function public._quiz_create_attempt(p_uid uuid, p_mode text, p_request uuid, p_ids uuid[], p_threshold integer,
                                            p_category text, p_daily date, p_duel uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.quiz_attempts (player_id, mode, category_key, daily_day, duel_id, request_id, question_count, pass_threshold)
  values (p_uid, p_mode, p_category, p_daily, p_duel, p_request, cardinality(p_ids), least(greatest(p_threshold, 0), cardinality(p_ids)))
  returning id into v_id;
  insert into public.quiz_attempt_questions (attempt_id, position, question_id, question_version, difficulty,
                                             time_limit_ms, base_points, option_order, correct_option_id)
  select v_id, s.n, q.id, q.version, q.difficulty, r.time_limit_seconds * 1000, r.base_points,
    (select array_agg(o.id order by case when q.format = 'true_false' then o.position end, random())
     from public.question_options o where o.question_id = q.id),
    (select o.id from public.question_options o where o.question_id = q.id and o.is_correct)
  from unnest(p_ids) with ordinality as s(qid, n)
  join public.questions q on q.id = s.qid
  join public.quiz_difficulty_rules r on r.difficulty = q.difficulty;
  return v_id;
end $$;

-- Questions publiées (d'une catégorie ou sous-catégorie si demandée), jamais vues d'abord.
create function public._quiz_select_pool(p_player uuid, p_category text, p_count integer) returns setof uuid
language sql volatile security definer set search_path = '' as $$
  with seen as (
    select aq.question_id, count(*) as n, max(a.started_at) as last_seen
    from public.quiz_attempt_questions aq join public.quiz_attempts a on a.id = aq.attempt_id
    where a.player_id = p_player group by aq.question_id)
  select q.id from public.questions q
  left join seen s on s.question_id = q.id
  where q.status = 'published' and (p_category is null or q.category_key = p_category or q.subcategory_key = p_category)
  order by coalesce(s.n, 0), s.last_seen nulls first, random()
  limit p_count
$$;

-- Catégorie jouable : active, et parent actif pour une sous-catégorie.
create function public._category_playable(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.is_active and (c.parent_key is null or p.is_active)
                   from public.quiz_categories c left join public.quiz_categories p on p.key = c.parent_key
                   where c.key = p_key), false)
$$;

-- Duel : résultat quand les deux parties sont terminées (score, puis bonnes réponses ; sinon égalité).
-- Règle de départage PROVISOIRE (§21 : règles des duels à valider).
create function public._duel_try_resolve(p_duel uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_d   public.duels;
  v_a   public.quiz_attempts;
  v_b   public.quiz_attempts;
  v_res text;
  v_win uuid;
begin
  select * into v_d from public.duels where id = p_duel for update;
  if not found then return; end if;
  if v_d.status = 'pending' and v_d.expires_at <= now() then
    update public.duels set status = 'expired', result = 'no_contest', resolved_at = now() where id = p_duel;
    return;
  end if;
  if v_d.status <> 'active' then return; end if;
  perform public._quiz_expire_if_stale(v_d.challenger_attempt);
  perform public._quiz_expire_if_stale(v_d.opponent_attempt);
  select * into v_a from public.quiz_attempts where id = v_d.challenger_attempt;
  select * into v_b from public.quiz_attempts where id = v_d.opponent_attempt;
  if v_a.status = 'in_progress' or v_b.status = 'in_progress' then return; end if;
  v_res := case when v_a.score > v_b.score then 'challenger' when v_b.score > v_a.score then 'opponent'
                when v_a.correct_count > v_b.correct_count then 'challenger' when v_b.correct_count > v_a.correct_count then 'opponent'
                else 'draw' end;
  update public.duels set status = 'completed', result = v_res, resolved_at = now() where id = p_duel;
  v_win := case v_res when 'challenger' then v_d.challenger_id when 'opponent' then v_d.opponent_id end;
  if v_win is not null then
    perform public._grant(v_win, public._cfg_int('duel_rules', 'win_xp', 0), public._cfg_int('duel_rules', 'win_coins', 0), null,
                          'duel_win', 'duel', p_duel::text, 'duel_win:' || p_duel);
  end if;
end $$;

-- Fin de partie : règles existantes (aventure) inchangées, puis suites propres aux modes.
create or replace function public._quiz_finalize(p_attempt uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_att    public.quiz_attempts;
  v_passed boolean;
  v_bonus  integer := 0;
  v_amount integer;
  v_kind   text;
begin
  select * into v_att from public.quiz_attempts where id = p_attempt;
  if v_att.status <> 'in_progress' then
    return;
  end if;
  v_passed := v_att.correct_count >= v_att.pass_threshold;
  if v_att.correct_count = v_att.question_count then
    v_bonus := public._cfg_int('quiz_bonus_rules', 'perfect_points', 0);
  end if;
  update public.quiz_attempts set
    status = case when v_passed then 'passed' else 'failed' end,
    perfect_bonus = v_bonus, score = score + v_bonus, finished_at = now(), last_activity_at = now()
  where id = p_attempt returning * into v_att;
  perform public._quiz_stats_bump(v_att.player_id, 0, 0, 0, 1, v_passed::integer, v_att.score, v_att.best_streak);

  if v_att.mode = 'adventure' and v_passed then
    insert into public.player_destination_progress as p (player_id, destination_id, completed_at, best_score)
    values (v_att.player_id, v_att.destination_id, now(), v_att.score)
    on conflict (player_id, destination_id) do update set
      completed_at = coalesce(p.completed_at, excluded.completed_at),
      best_score = greatest(coalesce(p.best_score, 0), excluded.best_score);
    -- Récompenses de la première réussite : une seule fois par joueur et par destination.
    foreach v_kind in array array['xp', 'coins'] loop
      v_amount := public._cfg_int('quiz_reward_rules', 'destination_first_pass_' || v_kind, 0);
      if v_amount > 0 then
        insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key)
        values (v_att.player_id, v_kind, v_amount, 'destination_first_pass', 'destination', v_att.destination_id::text,
                'destination_first_pass:' || v_kind || ':' || v_att.player_id || ':' || v_att.destination_id)
        on conflict (idempotency_key) do nothing;
      end if;
    end loop;
  elsif v_att.mode = 'daily_challenge' then
    -- Participation au défi du jour (partie menée à son terme) : une seule fois par jour.
    perform public._grant(v_att.player_id, public._cfg_int('daily_challenge_rules', 'reward_xp', 0),
                          public._cfg_int('daily_challenge_rules', 'reward_coins', 0), null,
                          'daily_challenge', 'daily_challenge', v_att.daily_day::text,
                          'daily_challenge:' || v_att.player_id || ':' || v_att.daily_day);
  elsif v_att.mode = 'duel' and v_att.duel_id is not null then
    perform public._duel_try_resolve(v_att.duel_id);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Défi quotidien
-- ---------------------------------------------------------------------------
-- Défi du jour, créé au premier appel (même liste pour tous les joueurs de la journée).
create function public._daily_challenge_today() returns public.daily_challenges
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_day   date;
  v_count integer := public._rule_int('daily_challenge_rules', 'question_count');
  v_row   public.daily_challenges;
  v_ids   uuid[];
begin
  if v_count is null or public._calendar_tz() is null then raise exception 'daily_challenge_disabled' using errcode = '55000'; end if;
  v_day := (select period_key from public._period('daily'))::date;
  select * into v_row from public.daily_challenges where day = v_day;
  if found then return v_row; end if;
  perform pg_advisory_xact_lock(hashtext('daily_challenge:' || v_day));
  select * into v_row from public.daily_challenges where day = v_day;
  if found then return v_row; end if;
  -- Tirage reproductible du jour parmi les questions publiées.
  select array_agg(id order by k) into v_ids from (
    select q.id, md5(v_day::text || q.id::text) as k from public.questions q where q.status = 'published' order by 2 limit v_count) s;
  if coalesce(cardinality(v_ids), 0) < v_count then raise exception 'not_enough_questions' using errcode = 'P0002'; end if;
  insert into public.daily_challenges (day, question_ids) values (v_day, v_ids) returning * into v_row;
  return v_row;
end $$;

create function public.daily_challenge_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public._me();
  v_count integer := public._rule_int('daily_challenge_rules', 'question_count');
  v_p     record;
  v_att   uuid;
begin
  if v_count is null or public._calendar_tz() is null then return jsonb_build_object('enabled', false); end if;
  select * into v_p from public._period('daily');
  select id into v_att from public.quiz_attempts where player_id = v_me and mode = 'daily_challenge' and daily_day = v_p.period_key::date;
  if v_att is not null then perform public._quiz_expire_if_stale(v_att); end if;
  return jsonb_build_object(
    'enabled', true, 'day', v_p.period_key, 'question_count', v_count, 'resets_at', v_p.ends_at, 'server_now', now(),
    'reward', jsonb_build_object('xp', public._cfg_int('daily_challenge_rules', 'reward_xp', 0),
                                 'coins', public._cfg_int('daily_challenge_rules', 'reward_coins', 0)),
    'attempt', case when v_att is not null then public._quiz_attempt_json(v_att) end);
end $$;

-- Démarre (ou reprend) le défi du jour. Une seule partie par jour.
create function public.quiz_start_daily_challenge(p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid := public._quiz_begin(v_uid, p_request_id);
  v_att public.quiz_attempts;
  v_ch  public.daily_challenges;
begin
  if v_id is not null then
    return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', true, 'lives', public._lives_json(public._lives_settle(v_uid)));
  end if;
  v_ch := public._daily_challenge_today();
  select * into v_att from public.quiz_attempts where player_id = v_uid and status = 'in_progress';
  if found then
    if v_att.mode = 'daily_challenge' and v_att.daily_day = v_ch.day then
      return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'resumed', true, 'lives', public._lives_json(public._lives_settle(v_uid)));
    end if;
    raise exception 'attempt_in_progress' using errcode = '55000';
  end if;
  if exists (select 1 from public.quiz_attempts where player_id = v_uid and mode = 'daily_challenge' and daily_day = v_ch.day) then
    raise exception 'daily_challenge_done' using errcode = '55000';
  end if;
  -- Les questions dépubliées depuis le tirage ne sont plus servies.
  if exists (select 1 from unnest(v_ch.question_ids) x where not exists (select 1 from public.questions q where q.id = x and q.status = 'published')) then
    raise exception 'not_enough_questions' using errcode = 'P0002';
  end if;
  v_id := public._quiz_create_attempt(v_uid, 'daily_challenge', p_request_id, v_ch.question_ids, 0, null, v_ch.day, null);
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', false, 'lives', public._lives_json(public._lives_settle(v_uid)));
end $$;

-- ---------------------------------------------------------------------------
-- Quiz par catégorie
-- ---------------------------------------------------------------------------
create function public.quiz_category_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_count integer := public._rule_int('category_quiz_rules', 'question_count');
begin
  perform public._me();
  if v_count is null then return jsonb_build_object('enabled', false, 'categories', '[]'::jsonb); end if;
  return jsonb_build_object('enabled', true, 'question_count', v_count, 'categories', coalesce((
    select jsonb_agg(jsonb_build_object(
             'key', c.key, 'parent_key', c.parent_key, 'name', jsonb_build_object('fr', c.name_fr, 'en', c.name_en),
             'available', n.cnt, 'playable', n.cnt >= v_count)
           order by coalesce(p.sort_order, c.sort_order), coalesce(c.parent_key, c.key), c.parent_key nulls first, c.sort_order, c.key)
    from public.quiz_categories c
    left join public.quiz_categories p on p.key = c.parent_key
    cross join lateral (select count(*)::integer as cnt from public.questions q
                        where q.status = 'published' and (q.category_key = c.key or q.subcategory_key = c.key)) n
    where public._category_playable(c.key)), '[]'::jsonb));
end $$;

create function public.quiz_start_category(p_category_key text, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_id    uuid := public._quiz_begin(v_uid, p_request_id);
  v_att   public.quiz_attempts;
  v_count integer := public._rule_int('category_quiz_rules', 'question_count');
  v_ids   uuid[];
begin
  if v_id is not null then
    return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', true, 'lives', public._lives_json(public._lives_settle(v_uid)));
  end if;
  if v_count is null then raise exception 'category_quiz_disabled' using errcode = '55000'; end if;
  if p_category_key is null or not public._category_playable(p_category_key) then
    raise exception 'category_not_available' using errcode = 'P0002';
  end if;
  select * into v_att from public.quiz_attempts where player_id = v_uid and status = 'in_progress';
  if found then
    if v_att.mode = 'category' and v_att.category_key = p_category_key then
      return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'resumed', true, 'lives', public._lives_json(public._lives_settle(v_uid)));
    end if;
    raise exception 'attempt_in_progress' using errcode = '55000';
  end if;
  select array_agg(x) into v_ids from public._quiz_select_pool(v_uid, p_category_key, v_count) x;
  if coalesce(cardinality(v_ids), 0) < v_count then raise exception 'not_enough_questions' using errcode = 'P0002'; end if;
  v_id := public._quiz_create_attempt(v_uid, 'category', p_request_id, v_ids,
                                      coalesce(public._rule_int('category_quiz_rules', 'pass_threshold'), 0), p_category_key, null, null);
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', false, 'lives', public._lives_json(public._lives_settle(v_uid)));
end $$;

-- ---------------------------------------------------------------------------
-- Duel asynchrone
-- ---------------------------------------------------------------------------
create function public._duels_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select public._rule_int('duel_rules', 'question_count') is not null
     and public._rule_int('duel_rules', 'expiry_hours') is not null
     and public._rule_int('duel_rules', 'max_pending') is not null
$$;

-- Vue d'un duel pour l'un des deux joueurs. Score et résultat de l'adversaire : seulement à la fin.
create function public._duel_json(p_duel uuid, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', d.id,
    'role', case when d.challenger_id = p_me then 'challenger' else 'opponent' end,
    'opponent', (select pseudonym from public.profiles where id = case when d.challenger_id = p_me then d.opponent_id else d.challenger_id end),
    'status', d.status, 'category_key', d.category_key, 'question_count', cardinality(d.question_ids),
    'created_at', d.created_at, 'expires_at', d.expires_at, 'resolved_at', d.resolved_at,
    'outcome', case
      when d.result is null then null
      when d.result = 'no_contest' then 'no_contest'
      when d.result = 'draw' then 'draw'
      when (d.result = 'challenger') = (d.challenger_id = p_me) then 'won' else 'lost' end,
    'mine', (select jsonb_build_object('attempt_id', a.id, 'status', a.status, 'score', a.score, 'correct_count', a.correct_count)
             from public.quiz_attempts a where a.id = case when d.challenger_id = p_me then d.challenger_attempt else d.opponent_attempt end),
    'theirs', case when d.status = 'completed' then
               (select jsonb_build_object('status', a.status, 'score', a.score, 'correct_count', a.correct_count)
                from public.quiz_attempts a where a.id = case when d.challenger_id = p_me then d.opponent_attempt else d.challenger_attempt end) end)
  from public.duels d where d.id = p_duel and p_me in (d.challenger_id, d.opponent_id)
$$;

-- Lance un duel contre un joueur (pseudonyme) ou un adversaire tiré au hasard parmi les joueurs
-- actifs des 30 derniers jours ; le lanceur joue aussitôt.
create function public.duel_create(p_opponent text, p_category_key text, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_id    uuid := public._quiz_begin(v_uid, p_request_id);
  v_opp   uuid;
  v_ids   uuid[];
  v_duel  uuid;
  v_count integer := public._rule_int('duel_rules', 'question_count');
begin
  if v_id is not null then
    return jsonb_build_object('duel', public._duel_json((select duel_id from public.quiz_attempts where id = v_id), v_uid),
                              'attempt', public._quiz_attempt_json(v_id), 'resumed', true);
  end if;
  if not public._duels_enabled() then raise exception 'duels_disabled' using errcode = '55000'; end if;
  if exists (select 1 from public.quiz_attempts where player_id = v_uid and status = 'in_progress') then
    raise exception 'attempt_in_progress' using errcode = '55000';
  end if;
  if p_category_key is not null and not public._category_playable(p_category_key) then
    raise exception 'category_not_available' using errcode = 'P0002';
  end if;
  if nullif(btrim(coalesce(p_opponent, '')), '') is null then
    select p.id into v_opp from public.profiles p
    where p.id <> v_uid
      and exists (select 1 from public.quiz_attempts a where a.player_id = p.id and a.status in ('passed', 'failed')
                  and a.finished_at > now() - interval '30 days')
      and not exists (select 1 from public.duels d where d.status in ('pending', 'active')
                      and ((d.challenger_id = v_uid and d.opponent_id = p.id) or (d.challenger_id = p.id and d.opponent_id = v_uid)))
    order by random() limit 1;
    if v_opp is null then raise exception 'no_opponent_available' using errcode = 'P0002'; end if;
  else
    select id into v_opp from public.profiles where lower(pseudonym) = lower(btrim(p_opponent));
    if v_opp is null then raise exception 'opponent_not_found' using errcode = 'P0002'; end if;
    if v_opp = v_uid then raise exception 'opponent_invalid' using errcode = '22023'; end if;
    if exists (select 1 from public.duels d where d.status in ('pending', 'active') and d.expires_at > now()
               and ((d.challenger_id = v_uid and d.opponent_id = v_opp) or (d.challenger_id = v_opp and d.opponent_id = v_uid))) then
      raise exception 'duel_already_pending' using errcode = '55000';
    end if;
  end if;
  if (select count(*) from public.duels where challenger_id = v_uid and status = 'pending' and expires_at > now())
     >= public._rule_int('duel_rules', 'max_pending') then
    raise exception 'too_many_duels' using errcode = '55000';
  end if;
  select array_agg(x) into v_ids from public._quiz_select_pool(v_uid, p_category_key, v_count) x;
  if coalesce(cardinality(v_ids), 0) < v_count then raise exception 'not_enough_questions' using errcode = 'P0002'; end if;
  insert into public.duels (challenger_id, opponent_id, request_id, category_key, question_ids, expires_at)
  values (v_uid, v_opp, p_request_id, p_category_key, v_ids, now() + make_interval(hours => public._rule_int('duel_rules', 'expiry_hours')))
  returning id into v_duel;
  v_id := public._quiz_create_attempt(v_uid, 'duel', p_request_id, v_ids, 0, p_category_key, null, v_duel);
  update public.duels set challenger_attempt = v_id where id = v_duel;
  return jsonb_build_object('duel', public._duel_json(v_duel, v_uid), 'attempt', public._quiz_attempt_json(v_id), 'resumed', false);
end $$;

-- L'adversaire accepte : même liste de questions, dans le même ordre.
create function public.duel_accept(p_duel_id uuid, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid := public._quiz_begin(v_uid, p_request_id);
  v_d   public.duels;
begin
  if v_id is not null then
    return jsonb_build_object('duel', public._duel_json(p_duel_id, v_uid), 'attempt', public._quiz_attempt_json(v_id), 'resumed', true);
  end if;
  select * into v_d from public.duels where id = p_duel_id and opponent_id = v_uid for update;
  if not found then raise exception 'duel_not_found' using errcode = 'P0002'; end if;
  if v_d.status = 'pending' and v_d.expires_at <= now() then
    update public.duels set status = 'expired', result = 'no_contest', resolved_at = now() where id = v_d.id;
    raise exception 'duel_expired' using errcode = '55000';
  end if;
  if v_d.status <> 'pending' then raise exception 'duel_not_pending' using errcode = '55000'; end if;
  if exists (select 1 from public.quiz_attempts where player_id = v_uid and status = 'in_progress') then
    raise exception 'attempt_in_progress' using errcode = '55000';
  end if;
  if exists (select 1 from unnest(v_d.question_ids) x where not exists (select 1 from public.questions q where q.id = x and q.status = 'published')) then
    update public.duels set status = 'expired', result = 'no_contest', resolved_at = now() where id = v_d.id;
    raise exception 'duel_expired' using errcode = '55000';
  end if;
  v_id := public._quiz_create_attempt(v_uid, 'duel', p_request_id, v_d.question_ids, 0, v_d.category_key, null, v_d.id);
  update public.duels set status = 'active', accepted_at = now(), opponent_attempt = v_id where id = v_d.id;
  return jsonb_build_object('duel', public._duel_json(v_d.id, v_uid), 'attempt', public._quiz_attempt_json(v_id), 'resumed', false);
end $$;

create function public.duel_decline(p_duel_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._me();
begin
  update public.duels set status = 'declined', result = 'no_contest', resolved_at = now()
  where id = p_duel_id and opponent_id = v_uid and status = 'pending';
  if not found then raise exception 'duel_not_pending' using errcode = '55000'; end if;
  return public._duel_json(p_duel_id, v_uid);
end $$;

-- Duels du joueur (50 plus récents), résolus au passage si les deux parties sont finies.
create function public.duel_list() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._me();
  v_d   uuid;
begin
  for v_d in select id from public.duels where v_uid in (challenger_id, opponent_id) and status in ('pending', 'active') loop
    perform public._duel_try_resolve(v_d);
  end loop;
  return jsonb_build_object('enabled', public._duels_enabled(), 'server_now', now(), 'duels', coalesce((
    select jsonb_agg(public._duel_json(d.id, v_uid) order by d.created_at desc)
    from (select id, created_at from public.duels where v_uid in (challenger_id, opponent_id) order by created_at desc limit 50) d), '[]'::jsonb));
end $$;

-- Modes ouverts au joueur (accueil du jeu).
create function public.quiz_modes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'daily_challenge', public._rule_int('daily_challenge_rules', 'question_count') is not null and public._calendar_tz() is not null,
    'category', public._rule_int('category_quiz_rules', 'question_count') is not null,
    'duel', public._duels_enabled())
$$;

-- Back-office : règles des modes et défi du jour (lecture seule, modérateur et plus).
create function public.admin_modes_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_day date;
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  if public._calendar_tz() is not null then v_day := (select period_key from public._period('daily'))::date; end if;
  return jsonb_build_object(
    'daily_challenge', (select value from public.app_settings where key = 'daily_challenge_rules'),
    'category', (select value from public.app_settings where key = 'category_quiz_rules'),
    'duel', (select value from public.app_settings where key = 'duel_rules'),
    'timezone', public._calendar_tz(),
    'today', v_day,
    'today_questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'prompt_fr', q.prompt_fr, 'category_key', q.category_key,
                                                                     'difficulty', q.difficulty, 'status', q.status) order by s.n), '[]'::jsonb)
                        from public.daily_challenges c cross join lateral unnest(c.question_ids) with ordinality s(qid, n)
                        join public.questions q on q.id = s.qid where c.day = v_day),
    'today_players', (select count(*) from public.quiz_attempts where mode = 'daily_challenge' and daily_day = v_day),
    'duels', (select jsonb_object_agg(status, n) from (select status, count(*) as n from public.duels group by status) s));
end $$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
alter table public.daily_challenges enable row level security;
alter table public.duels enable row level security;
grant select on public.daily_challenges, public.duels to authenticated;
create policy daily_challenges_staff_read on public.daily_challenges for select to authenticated using ((select public.has_admin_role('moderator')));
create policy duels_participant_read on public.duels for select to authenticated
  using ((select auth.uid()) in (challenger_id, opponent_id));

do $$
declare f text;
begin
  foreach f in array array[
    '_rule_int(text, text)', '_quiz_begin(uuid, uuid)', '_quiz_create_attempt(uuid, text, uuid, uuid[], integer, text, date, uuid)',
    '_quiz_select_pool(uuid, text, integer)', '_category_playable(text)', '_duel_try_resolve(uuid)', '_daily_challenge_today()',
    '_duels_enabled()', '_duel_json(uuid, uuid)']
  loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'daily_challenge_status()', 'quiz_start_daily_challenge(uuid)', 'quiz_category_catalog()', 'quiz_start_category(text, uuid)',
    'duel_create(text, text, uuid)', 'duel_accept(uuid, uuid)', 'duel_decline(uuid)', 'duel_list()', 'quiz_modes()', 'admin_modes_status()']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
