-- =============================================================================
-- Migration 0015 — Compétition : classements, saisons de 30 jours, ligues, tournois,
-- championnats régionaux, Coupe du Cameroun, compétitions interrégionales, Hall of Fame.
--
-- Points de classement : calculés par le serveur depuis les parties MENÉES À LEUR TERME
-- (réussies ou non, tous modes) : score de la partie, compté à la date de fin. Par catégorie :
-- points des bonnes réponses aux questions de la catégorie (ou sous-catégorie).
--
-- Valeurs non définies (§21) : début de la première saison, seuils des ligues, récompenses
-- de fin de saison → saisons et ligues désactivées tant qu'elles ne sont pas fixées. La durée
-- des saisons (30 jours) vient de la feuille de route. Les tournois sont créés par l'équipe
-- (administrateur), avec leurs propres règles et récompenses.
--
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

insert into public.app_settings (key, value, description) values
  ('season_rules', '{"start_at": null, "length_days": 30, "league_thresholds": [], "league_rewards": {}, "hall_of_fame_size": 3}',
   'Saisons : start_at (début de la saison 1) NON DÉFINI → saisons désactivées ; durée 30 jours (feuille de route). '
   'league_thresholds : 6 minimums de points (Bronze, Argent, Or, Platine, Diamant, Légende), NON DÉFINIS. '
   'league_rewards : {ligue: {xp, coins, items}} NON DÉFINIES. hall_of_fame_size : places retenues au Hall of Fame.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Points de classement
-- ---------------------------------------------------------------------------
create index if not exists quiz_attempts_finished_idx on public.quiz_attempts (finished_at) where status in ('passed', 'failed');

create function public._points(p_from timestamptz, p_to timestamptz, p_category text)
returns table (player_id uuid, points bigint)
language sql stable security definer set search_path = '' as $$
  select a.player_id, sum(a.score)::bigint
  from public.quiz_attempts a
  where p_category is null and a.status in ('passed', 'failed')
    and (p_from is null or a.finished_at >= p_from) and (p_to is null or a.finished_at < p_to)
  group by a.player_id
  having sum(a.score) > 0
  union all
  select a.player_id, sum(aq.points)::bigint
  from public.quiz_attempt_questions aq
  join public.quiz_attempts a on a.id = aq.attempt_id
  join public.questions q on q.id = aq.question_id
  where p_category is not null and a.status in ('passed', 'failed') and aq.is_correct
    and (q.category_key = p_category or q.subcategory_key = p_category)
    and (p_from is null or a.finished_at >= p_from) and (p_to is null or a.finished_at < p_to)
  group by a.player_id
  having sum(aq.points) > 0
$$;

-- ---------------------------------------------------------------------------
-- Saisons et ligues
-- ---------------------------------------------------------------------------
create table public.seasons (
  number     integer primary key check (number >= 1),
  starts_at  timestamptz not null,
  ends_at    timestamptz not null check (ends_at > starts_at),
  closed_at  timestamptz
);

create table public.season_results (
  season_number  integer not null references public.seasons (number) on delete cascade,
  player_id      uuid not null references public.profiles (id) on delete cascade,
  region_code    text not null references public.regions (code),
  points         bigint not null,
  national_rank  integer not null,
  regional_rank  integer not null,
  league         text check (league in ('bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend')),
  primary key (season_number, player_id)
);
create index season_results_rank_idx on public.season_results (season_number, national_rank);

create function public._season_start() returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
begin
  return nullif((select value ->> 'start_at' from public.app_settings where key = 'season_rules'), '')::timestamptz;
exception when others then
  return null;
end $$;

create function public._season_length() returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(public._rule_int('season_rules', 'length_days'), 30)
$$;

-- Seuils des 6 ligues : entiers ≥ 0 strictement croissants, sinon ligues désactivées.
create function public._league_thresholds() returns integer[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_raw jsonb := (select value -> 'league_thresholds' from public.app_settings where key = 'season_rules');
  v_arr integer[];
begin
  if v_raw is null or jsonb_typeof(v_raw) <> 'array' or jsonb_array_length(v_raw) <> 6 then return '{}'; end if;
  select array_agg(x::integer order by n) into v_arr from jsonb_array_elements_text(v_raw) with ordinality e(x, n);
  if v_arr[1] < 0 or exists (select 1 from generate_series(2, 6) i where v_arr[i] <= v_arr[i - 1]) then return '{}'; end if;
  return v_arr;
exception when others then
  return '{}';
end $$;

create function public._league_of(p_points bigint) returns text
language sql stable security definer set search_path = '' as $$
  select case when cardinality(t) = 6 and p_points >= t[1] then
    (array['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend'])[(select count(*) from unnest(t) x where x <= p_points)] end
  from (select public._league_thresholds() t) s
$$;

-- Clôture d'une saison : résultats figés, ligues, récompenses de ligue (une seule fois).
create function public._season_close(p_number integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_s public.seasons;
  r   record;
  v_rw jsonb := coalesce((select value -> 'league_rewards' from public.app_settings where key = 'season_rules'), '{}');
begin
  select * into v_s from public.seasons where number = p_number for update;
  if v_s.closed_at is not null then return; end if;
  insert into public.season_results (season_number, player_id, region_code, points, national_rank, regional_rank, league)
  select p_number, p.player_id, pr.region_code, p.points,
         rank() over (order by p.points desc),
         rank() over (partition by pr.region_code order by p.points desc),
         public._league_of(p.points)
  from public._points(v_s.starts_at, v_s.ends_at, null) p join public.profiles pr on pr.id = p.player_id
  on conflict do nothing;
  for r in select * from public.season_results where season_number = p_number and league is not null loop
    if jsonb_typeof(v_rw -> r.league) = 'object' then
      perform public._grant(r.player_id, greatest(coalesce((v_rw -> r.league ->> 'xp')::integer, 0), 0),
                            greatest(coalesce((v_rw -> r.league ->> 'coins')::integer, 0), 0),
                            (select jsonb_object_agg(k, v) from jsonb_each(coalesce(v_rw -> r.league -> 'items', '{}')) i(k, v)
                              where k in (select key from public.item_catalog) and jsonb_typeof(v) = 'number'),
                            'season_reward', 'season', p_number::text, 'season:' || p_number || ':' || r.player_id);
    end if;
  end loop;
  update public.seasons set closed_at = now() where number = p_number;
end $$;

-- Saison en cours (créée au besoin) ; les saisons terminées sont clôturées au passage.
create function public._season_current() returns public.seasons
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_start timestamptz := public._season_start();
  v_len   integer := public._season_length();
  v_n     integer;
  v_row   public.seasons;
  v_old   integer;
begin
  if v_start is null or now() < v_start then return null; end if;
  v_n := floor(extract(epoch from now() - v_start) / (v_len * 86400))::integer + 1;
  select * into v_row from public.seasons where number = v_n;
  if not found or exists (select 1 from public.seasons where ends_at <= now() and closed_at is null) then
    perform pg_advisory_xact_lock(hashtext('seasons'));
    insert into public.seasons (number, starts_at, ends_at)
    select i, v_start + ((i - 1) * v_len) * interval '1 day', v_start + (i * v_len) * interval '1 day'
    from generate_series(greatest(1, v_n - 1), v_n) i
    on conflict (number) do nothing;
    for v_old in select number from public.seasons where ends_at <= now() and closed_at is null order by number loop
      perform public._season_close(v_old);
    end loop;
    select * into v_row from public.seasons where number = v_n;
  end if;
  return v_row;
end $$;

-- ---------------------------------------------------------------------------
-- Classements
-- p_period : weekly | season | all_time ; p_scope : national | regional ;
-- p_region : région demandée (par défaut celle du joueur) ; p_category : catégorie ou null.
-- ---------------------------------------------------------------------------
create function public.leaderboard(p_period text, p_scope text, p_region text default null, p_category text default null, p_limit integer default 50)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me     uuid := public._me();
  v_from   timestamptz;
  v_to     timestamptz;
  v_key    text;
  v_region text;
  v_s      public.seasons;
  v_res    jsonb;
  v_mine   jsonb;
begin
  if p_scope not in ('national', 'regional') or p_period not in ('weekly', 'season', 'all_time') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if p_category is not null and not exists (select 1 from public.quiz_categories where key = p_category) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if p_period = 'weekly' then
    select period_key, starts_at, ends_at into v_key, v_from, v_to from public._period('weekly');
  elsif p_period = 'season' then
    v_s := public._season_current();
    if v_s.number is null then raise exception 'seasons_disabled' using errcode = '55000'; end if;
    v_key := 'S' || v_s.number; v_from := v_s.starts_at; v_to := v_s.ends_at;
  else
    v_key := 'all';
  end if;
  v_region := case when p_scope = 'regional' then coalesce(p_region, (select region_code from public.profiles where id = v_me)) end;

  with ranked as (
    select pr.id, pr.pseudonym, pr.region_code, p.points,
           rank() over (order by p.points desc) as r
    from public._points(v_from, v_to, p_category) p
    join public.profiles pr on pr.id = p.player_id
    where v_region is null or pr.region_code = v_region)
  select coalesce((select jsonb_agg(jsonb_build_object('rank', r, 'pseudonym', pseudonym, 'region_code', region_code,
                                                       'points', points, 'me', id = v_me) order by r, pseudonym)
                   from (select * from ranked order by r, pseudonym limit least(greatest(coalesce(p_limit, 50), 1), 100)) t), '[]'),
         (select jsonb_build_object('rank', r, 'points', points) from ranked where id = v_me)
    into v_res, v_mine;

  return jsonb_build_object('period', p_period, 'period_key', v_key, 'starts_at', v_from, 'ends_at', v_to,
                            'scope', p_scope, 'region_code', v_region, 'category_key', p_category,
                            'entries', v_res, 'me', v_mine, 'server_now', now());
end $$;

create function public.season_status() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me   uuid := public._me();
  v_s    public.seasons := public._season_current();
  v_t    integer[] := public._league_thresholds();
  v_pts  bigint;
  v_rank bigint;
  v_prev jsonb;
begin
  if v_s.number is null then
    return jsonb_build_object('enabled', false, 'starts_at', public._season_start(), 'length_days', public._season_length());
  end if;
  select points, r into v_pts, v_rank from (
    select player_id, points, rank() over (order by points desc) r from public._points(v_s.starts_at, v_s.ends_at, null)) x
  where player_id = v_me;
  select jsonb_build_object('number', season_number, 'points', points, 'national_rank', national_rank,
                            'regional_rank', regional_rank, 'league', league) into v_prev
  from public.season_results where player_id = v_me and season_number = v_s.number - 1;
  return jsonb_build_object(
    'enabled', true, 'number', v_s.number, 'starts_at', v_s.starts_at, 'ends_at', v_s.ends_at, 'server_now', now(),
    'length_days', public._season_length(),
    'points', coalesce(v_pts, 0), 'rank', v_rank, 'league', public._league_of(coalesce(v_pts, 0)),
    'leagues', case when cardinality(v_t) = 6 then (
      select jsonb_agg(jsonb_build_object('key', k, 'min_points', v_t[i], 'reward',
                                          (select value -> 'league_rewards' -> k from public.app_settings where key = 'season_rules')) order by i)
      from unnest(array['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend']) with ordinality l(k, i)) else '[]'::jsonb end,
    'previous', v_prev);
end $$;

-- ---------------------------------------------------------------------------
-- Tournois (tournoi, championnat régional, Coupe du Cameroun, compétition interrégionale)
-- ---------------------------------------------------------------------------
create table public.tournaments (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('tournament', 'regional_championship', 'cup', 'interregional')),
  name_fr        text not null check (length(btrim(name_fr)) between 3 and 120),
  name_en        text not null check (length(btrim(name_en)) between 3 and 120),
  description_fr text,
  description_en text,
  region_code    text references public.regions (code),
  category_key   text references public.quiz_categories (key),
  question_count smallint not null check (question_count between 1 and 50),
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  max_participants integer check (max_participants > 0),
  -- Coupe : qualifiés = les N premiers de chacun des tournois listés (terminés).
  qualifier_ids  uuid[] not null default '{}',
  qualifiers_per_tournament integer check (qualifiers_per_tournament > 0),
  -- Interrégional : score d'une région = somme des N meilleurs scores de ses joueurs.
  region_top_n   integer check (region_top_n > 0),
  -- Récompenses par rang : [{rank_from, rank_to, xp, coins, items}]
  rewards        jsonb not null default '[]',
  is_published   boolean not null default false,
  question_ids   uuid[],
  closed_at      timestamptz,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_by     uuid,
  updated_at     timestamptz not null default now(),
  constraint tournaments_dates check (ends_at > starts_at),
  constraint tournaments_regional check (kind <> 'regional_championship' or region_code is not null),
  constraint tournaments_cup check (kind <> 'cup' or (cardinality(qualifier_ids) > 0 and qualifiers_per_tournament is not null)),
  constraint tournaments_interregional check (kind <> 'interregional' or region_top_n is not null),
  constraint tournaments_rewards check (jsonb_typeof(rewards) = 'array')
);

create table public.tournament_entries (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  player_id     uuid not null references public.profiles (id) on delete cascade,
  region_code   text not null references public.regions (code),
  joined_at     timestamptz not null default now(),
  primary key (tournament_id, player_id)
);

alter table public.quiz_attempts add column tournament_id uuid references public.tournaments (id) on delete set null;
create unique index quiz_attempts_tournament_once on public.quiz_attempts (player_id, tournament_id) where mode = 'tournament';

create or replace function public._quiz_attempt_json(p_attempt uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'mode', a.mode, 'destination_id', a.destination_id, 'category_key', a.category_key,
    'daily_day', a.daily_day, 'duel_id', a.duel_id, 'tournament_id', a.tournament_id, 'status', a.status,
    'question_count', a.question_count, 'pass_threshold', a.pass_threshold,
    'answered_count', a.answered_count, 'correct_count', a.correct_count,
    'score', a.score, 'perfect_bonus', a.perfect_bonus, 'best_streak', a.best_streak,
    'started_at', a.started_at, 'finished_at', a.finished_at)
  from public.quiz_attempts a where a.id = p_attempt
$$;

create trigger tournaments_stamp before insert or update on public.tournaments for each row execute function public._stamp_content();
create trigger tournaments_audit after insert or update or delete on public.tournaments for each row execute function public._audit_content_change();

-- Récompenses valides ; un tournoi commencé ne change plus de questions ni de format.
create function public._tournaments_check() returns trigger
language plpgsql set search_path = '' as $$
declare e jsonb;
begin
  -- Écritures internes du serveur (tirage des questions, clôture) : non concernées.
  if current_setting('jcc.tournament_internal', true) = 'on' then return new; end if;
  for e in select * from jsonb_array_elements(new.rewards) loop
    if jsonb_typeof(e -> 'rank_from') <> 'number' or jsonb_typeof(e -> 'rank_to') <> 'number'
       or (e ->> 'rank_from')::integer < 1 or (e ->> 'rank_to')::integer < (e ->> 'rank_from')::integer
       or coalesce((e ->> 'xp')::integer, 0) < 0 or coalesce((e ->> 'coins')::integer, 0) < 0
       or exists (select 1 from jsonb_each(coalesce(e -> 'items', '{}')) i(k, v)
                  where k not in (select key from public.item_catalog) or jsonb_typeof(v) <> 'number' or (v::text)::integer < 0) then
      raise exception 'tournament_invalid_reward' using errcode = '22023';
    end if;
  end loop;
  if tg_op = 'UPDATE' and old.question_ids is not null and
     (new.question_count <> old.question_count or new.category_key is distinct from old.category_key
      or new.kind <> old.kind or new.starts_at <> old.starts_at) then
    raise exception 'tournament_started' using errcode = '55000';
  end if;
  if tg_op = 'UPDATE' then new.question_ids := old.question_ids; new.closed_at := old.closed_at; end if;
  if tg_op = 'INSERT' then new.question_ids := null; new.closed_at := null; end if;
  return new;
end $$;
create trigger tournaments_check before insert or update on public.tournaments for each row execute function public._tournaments_check();

-- Démonstration réservée au backend local (mêmes protections que le contenu).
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
    else false end;
  if v_demo and not public._demo_content_allowed() then
    raise exception 'demo_content_forbidden' using errcode = '42501',
      hint = 'Contenu de démonstration réservé au backend local de développement.';
  end if;
  return new;
end $$;
create trigger tournaments_reject_demo before insert or update on public.tournaments
  for each row execute function public._reject_demo_content();

create function public._tournament_state(t public.tournaments) returns text
language sql stable set search_path = '' as $$
  select case when not t.is_published then 'draft'
              when t.closed_at is not null then 'closed'
              when now() < t.starts_at then 'upcoming'
              when now() < t.ends_at then 'open'
              else 'finished' end
$$;

-- Classement d'un tournoi : meilleure partie terminée de chaque inscrit (score, bonnes réponses,
-- puis durée la plus courte). Les inscrits sans partie terminée n'apparaissent pas.
create function public._tournament_ranking(p_id uuid)
returns table (player_id uuid, region_code text, score integer, correct integer, duration_ms bigint, rank bigint)
language sql stable security definer set search_path = '' as $$
  select a.player_id, e.region_code, a.score, a.correct_count::integer,
         (extract(epoch from a.finished_at - a.started_at) * 1000)::bigint,
         rank() over (order by a.score desc, a.correct_count desc, a.finished_at - a.started_at)
  from public.quiz_attempts a
  join public.tournament_entries e on e.tournament_id = a.tournament_id and e.player_id = a.player_id
  where a.tournament_id = p_id and a.mode = 'tournament' and a.status in ('passed', 'failed')
$$;

-- Admissibilité d'un joueur (région, qualification pour la Coupe).
create function public._tournament_eligible(t public.tournaments, p_player uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case t.kind
    when 'regional_championship' then (select region_code from public.profiles where id = p_player) = t.region_code
    when 'cup' then exists (
      select 1 from unnest(t.qualifier_ids) q(id)
      join public.tournaments src on src.id = q.id and src.closed_at is not null
      cross join lateral public._tournament_ranking(src.id) r
      where r.player_id = p_player and r.rank <= t.qualifiers_per_tournament)
    else true end
$$;

-- Clôture : après la fin, une fois les parties en cours terminées ou expirées ; récompenses par rang.
create function public._tournament_close(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.tournaments;
  r record;
  e jsonb;
  v_att uuid;
begin
  select * into t from public.tournaments where id = p_id for update;
  if t.closed_at is not null or now() < t.ends_at or not t.is_published then return; end if;
  for v_att in select id from public.quiz_attempts where tournament_id = p_id and status = 'in_progress' loop
    perform public._quiz_expire_if_stale(v_att);
  end loop;
  if exists (select 1 from public.quiz_attempts where tournament_id = p_id and status = 'in_progress') then return; end if;
  for r in select * from public._tournament_ranking(p_id) loop
    e := null;
    select x into e from jsonb_array_elements(t.rewards) x
    where r.rank between (x ->> 'rank_from')::integer and (x ->> 'rank_to')::integer limit 1;
    if e is not null then
      perform public._grant(r.player_id, coalesce((e ->> 'xp')::integer, 0), coalesce((e ->> 'coins')::integer, 0), e -> 'items',
                            'tournament_reward', 'tournament', p_id::text, 'tournament:' || p_id || ':' || r.player_id);
    end if;
  end loop;
  perform set_config('jcc.tournament_internal', 'on', true);
  update public.tournaments set closed_at = now() where id = p_id;
  perform set_config('jcc.tournament_internal', 'off', true);
end $$;

create function public._tournaments_close_due() returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  for v in select id from public.tournaments where is_published and closed_at is null and ends_at <= now() loop
    perform public._tournament_close(v);
  end loop;
end $$;

create function public._tournament_json(p_id uuid, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id, 'kind', t.kind, 'name', jsonb_build_object('fr', t.name_fr, 'en', t.name_en),
    'description', jsonb_build_object('fr', t.description_fr, 'en', t.description_en),
    'region_code', t.region_code, 'category_key', t.category_key, 'question_count', t.question_count,
    'starts_at', t.starts_at, 'ends_at', t.ends_at, 'max_participants', t.max_participants,
    'region_top_n', t.region_top_n, 'qualifiers_per_tournament', t.qualifiers_per_tournament,
    'rewards', t.rewards, 'state', public._tournament_state(t),
    'participants', (select count(*) from public.tournament_entries e where e.tournament_id = t.id),
    'joined', exists (select 1 from public.tournament_entries e where e.tournament_id = t.id and e.player_id = p_me),
    'eligible', public._tournament_eligible(t, p_me),
    'attempt', (select public._quiz_attempt_json(a.id) from public.quiz_attempts a where a.tournament_id = t.id and a.player_id = p_me and a.mode = 'tournament'),
    'my_rank', (select r.rank from public._tournament_ranking(t.id) r where r.player_id = p_me))
  from public.tournaments t where t.id = p_id
$$;

create function public.tournaments_list() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  perform public._tournaments_close_due();
  return jsonb_build_object('server_now', now(), 'tournaments', coalesce((
    select jsonb_agg(public._tournament_json(t.id, v_me) order by t.ends_at < now(), t.starts_at)
    from public.tournaments t
    where t.is_published and t.ends_at > now() - interval '30 days'), '[]'));
end $$;

create function public.tournament_join(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  t    public.tournaments;
begin
  select * into t from public.tournaments where id = p_id and is_published for update;
  if not found then raise exception 'tournament_not_found' using errcode = 'P0002'; end if;
  if public._tournament_state(t) not in ('upcoming', 'open') then raise exception 'tournament_closed' using errcode = '55000'; end if;
  if exists (select 1 from public.tournament_entries where tournament_id = p_id and player_id = v_me) then
    return public._tournament_json(p_id, v_me);
  end if;
  if not public._tournament_eligible(t, v_me) then raise exception 'tournament_not_eligible' using errcode = '42501'; end if;
  if t.max_participants is not null and (select count(*) from public.tournament_entries where tournament_id = p_id) >= t.max_participants then
    raise exception 'tournament_full' using errcode = '55000';
  end if;
  insert into public.tournament_entries (tournament_id, player_id, region_code)
  values (p_id, v_me, (select region_code from public.profiles where id = v_me));
  return public._tournament_json(p_id, v_me);
end $$;

-- Démarre la partie du tournoi (une seule par joueur) ; questions identiques pour tous,
-- tirées au premier départ.
create function public.quiz_start_tournament(p_id uuid, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid := public._quiz_begin(v_uid, p_request_id);
  t     public.tournaments;
  v_ids uuid[];
  v_att public.quiz_attempts;
begin
  if v_id is not null then
    return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', true, 'lives', public._lives_json(public._lives_settle(v_uid)));
  end if;
  select * into t from public.tournaments where id = p_id and is_published;
  if not found then raise exception 'tournament_not_found' using errcode = 'P0002'; end if;
  select * into v_att from public.quiz_attempts where player_id = v_uid and status = 'in_progress';
  if found then
    if v_att.tournament_id = p_id then
      return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'resumed', true, 'lives', public._lives_json(public._lives_settle(v_uid)));
    end if;
    raise exception 'attempt_in_progress' using errcode = '55000';
  end if;
  if public._tournament_state(t) <> 'open' then raise exception 'tournament_closed' using errcode = '55000'; end if;
  if not exists (select 1 from public.tournament_entries where tournament_id = p_id and player_id = v_uid) then
    perform public.tournament_join(p_id);
  end if;
  if exists (select 1 from public.quiz_attempts where player_id = v_uid and tournament_id = p_id and mode = 'tournament') then
    raise exception 'tournament_already_played' using errcode = '55000';
  end if;
  if t.question_ids is null then
    perform pg_advisory_xact_lock(hashtext('tournament:' || p_id));
    select question_ids into v_ids from public.tournaments where id = p_id;
    if v_ids is null then
      select array_agg(id order by k) into v_ids from (
        select q.id, md5(p_id::text || q.id::text) k from public.questions q
        where q.status = 'published' and (t.category_key is null or q.category_key = t.category_key or q.subcategory_key = t.category_key)
        order by 2 limit t.question_count) s;
      if coalesce(cardinality(v_ids), 0) < t.question_count then raise exception 'not_enough_questions' using errcode = 'P0002'; end if;
      perform set_config('jcc.tournament_internal', 'on', true);
      update public.tournaments set question_ids = v_ids where id = p_id;
      perform set_config('jcc.tournament_internal', 'off', true);
    end if;
  else
    v_ids := t.question_ids;
  end if;
  if exists (select 1 from unnest(v_ids) x where not exists (select 1 from public.questions q where q.id = x and q.status = 'published')) then
    raise exception 'not_enough_questions' using errcode = 'P0002';
  end if;
  v_id := public._quiz_create_attempt(v_uid, 'tournament', p_request_id, v_ids, 0, t.category_key, null, null);
  update public.quiz_attempts set tournament_id = p_id where id = v_id;
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', false, 'lives', public._lives_json(public._lives_settle(v_uid)));
end $$;

-- Classement d'un tournoi (joueurs ; l'équipe voit aussi les brouillons).
create function public.tournament_standings(p_id uuid, p_limit integer default 50) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  t    public.tournaments;
begin
  if v_me is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select * into t from public.tournaments where id = p_id and (is_published or public.has_admin_role('moderator'));
  if not found then raise exception 'tournament_not_found' using errcode = 'P0002'; end if;
  perform public._tournament_close(p_id);
  return jsonb_build_object(
    'tournament', public._tournament_json(p_id, v_me),
    'entries', coalesce((select jsonb_agg(jsonb_build_object('rank', r.rank, 'pseudonym', p.pseudonym, 'region_code', r.region_code,
                                                              'score', r.score, 'correct', r.correct, 'duration_ms', r.duration_ms, 'me', r.player_id = v_me)
                                          order by r.rank, p.pseudonym)
                         from (select * from public._tournament_ranking(p_id) order by rank limit least(greatest(coalesce(p_limit, 50), 1), 200)) r
                         join public.profiles p on p.id = r.player_id), '[]'),
    'regions', case when t.kind = 'interregional' then coalesce((
      select jsonb_agg(jsonb_build_object('rank', rk, 'region_code', region_code, 'points', pts, 'players', n) order by rk)
      from (select region_code, sum(score) filter (where rn <= t.region_top_n) pts, count(*) n,
                   rank() over (order by sum(score) filter (where rn <= t.region_top_n) desc) rk
            from (select r.*, row_number() over (partition by r.region_code order by r.score desc) rn from public._tournament_ranking(p_id) r) x
            group by region_code) y), '[]') end);
end $$;

-- Hall of Fame : champions des saisons (national et régionaux) et vainqueurs des tournois.
create function public.hall_of_fame() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_size integer := coalesce(public._rule_int('season_rules', 'hall_of_fame_size'), 3);
begin
  perform public._me();
  perform public._season_current();
  perform public._tournaments_close_due();
  return jsonb_build_object(
    'seasons', coalesce((
      select jsonb_agg(jsonb_build_object('number', s.number, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
        'national', (select jsonb_agg(jsonb_build_object('rank', r.national_rank, 'pseudonym', p.pseudonym, 'region_code', r.region_code, 'points', r.points)
                                      order by r.national_rank, p.pseudonym)
                     from public.season_results r join public.profiles p on p.id = r.player_id
                     where r.season_number = s.number and r.national_rank <= v_size),
        'regional', (select jsonb_agg(jsonb_build_object('region_code', r.region_code, 'pseudonym', p.pseudonym, 'points', r.points)
                                      order by r.region_code, p.pseudonym)
                     from public.season_results r join public.profiles p on p.id = r.player_id
                     where r.season_number = s.number and r.regional_rank = 1)) order by s.number desc)
      from public.seasons s where s.closed_at is not null), '[]'),
    'tournaments', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'name', jsonb_build_object('fr', t.name_fr, 'en', t.name_en),
        'ends_at', t.ends_at, 'region_code', t.region_code,
        'champions', (select jsonb_agg(jsonb_build_object('rank', r.rank, 'pseudonym', p.pseudonym, 'region_code', r.region_code, 'score', r.score)
                                       order by r.rank, p.pseudonym)
                      from public._tournament_ranking(t.id) r join public.profiles p on p.id = r.player_id where r.rank <= v_size))
        order by t.ends_at desc)
      from public.tournaments t where t.is_published and t.closed_at is not null), '[]'));
end $$;

-- Back-office : état des saisons et des tournois.
create function public.admin_competition_status() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_s public.seasons;
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  v_s := public._season_current();
  perform public._tournaments_close_due();
  return jsonb_build_object(
    'season_rules', (select value from public.app_settings where key = 'season_rules'),
    'leagues_defined', cardinality(public._league_thresholds()) = 6,
    'current_season', case when v_s.number is not null then jsonb_build_object('number', v_s.number, 'starts_at', v_s.starts_at, 'ends_at', v_s.ends_at) end,
    'closed_seasons', (select count(*) from public.seasons where closed_at is not null),
    'tournaments', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'state', public._tournament_state(t),
                                                                  'participants', (select count(*) from public.tournament_entries e where e.tournament_id = t.id),
                                                                  'played', (select count(*) from public.quiz_attempts a where a.tournament_id = t.id and a.status in ('passed', 'failed'))))
                             from public.tournaments t), '[]'));
end $$;

-- Fin de partie : une partie de tournoi peut permettre la clôture du tournoi.
-- (Le score est lu par le classement ; aucune récompense immédiate.)

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
alter table public.seasons enable row level security;
alter table public.season_results enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_entries enable row level security;
grant select on public.seasons, public.season_results to authenticated;
create policy seasons_read on public.seasons for select to authenticated using (true);
create policy season_results_owner_read on public.season_results for select to authenticated
  using (player_id = (select auth.uid()) or (select public.has_admin_role('moderator')));
grant select, insert, update, delete on public.tournaments to authenticated;
create policy tournaments_staff_read on public.tournaments for select to authenticated using ((select public.has_admin_role('moderator')));
create policy tournaments_admin_write on public.tournaments for all to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
grant select on public.tournament_entries to authenticated;
create policy tournament_entries_read on public.tournament_entries for select to authenticated
  using (player_id = (select auth.uid()) or (select public.has_admin_role('moderator')));

do $$
declare f text;
begin
  foreach f in array array[
    '_points(timestamptz, timestamptz, text)', '_season_start()', '_season_length()', '_league_thresholds()', '_league_of(bigint)',
    '_season_close(integer)', '_season_current()', '_tournament_state(public.tournaments)', '_tournament_ranking(uuid)',
    '_tournament_eligible(public.tournaments, uuid)', '_tournament_close(uuid)', '_tournaments_close_due()', '_tournament_json(uuid, uuid)',
    '_tournaments_check()']
  loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'leaderboard(text, text, text, text, integer)', 'season_status()', 'tournaments_list()', 'tournament_join(uuid)',
    'quiz_start_tournament(uuid, uuid)', 'tournament_standings(uuid, integer)', 'hall_of_fame()', 'admin_competition_status()']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
