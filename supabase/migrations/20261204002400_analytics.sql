-- Migration complémentaire 0024 : indicateurs du back-office.
--
-- Principes :
--   * uniquement des événements RÉELS enregistrés par le serveur (aucune estimation, aucune
--     statistique inventée) ; un indicateur non mesuré est renvoyé à null, jamais à une valeur fictive ;
--   * données minimales : un jour d'activité par joueur, des codes d'erreur et des noms d'écran
--     choisis dans une liste fermée (aucun texte libre, aucun message technique, aucune adresse IP,
--     aucun identifiant d'appareil) ;
--   * aucun fournisseur externe : tout est calculé dans la base ;
--   * lecture réservée aux administrateurs, uniquement sous forme agrégée.

-- Jour du jeu (fuseau du calendrier du jeu, Africa/Douala par défaut).
create function public._game_day(p_at timestamptz) returns date
language sql stable security definer set search_path = '' as $$
  select (p_at at time zone coalesce(public._calendar_tz(), 'UTC'))::date
$$;

-- ---------------------------------------------------------------------------
-- Jours d'activité (actifs quotidiens / hebdomadaires / mensuels, rétention)
-- ---------------------------------------------------------------------------
create table public.player_activity_days (
  player_id uuid not null references public.profiles (id) on delete cascade,
  day       date not null,
  pings     integer not null default 1 check (pings >= 1),
  primary key (player_id, day)
);
create index player_activity_days_day_idx on public.player_activity_days (day);
alter table public.player_activity_days enable row level security;
-- Aucune politique : jamais lisible directement, uniquement agrégée par admin_analytics().
comment on table public.player_activity_days is
  'Jours où le joueur a ouvert le jeu (jour du jeu). Privé ; seulement agrégé pour le back-office.';

-- ---------------------------------------------------------------------------
-- Événements techniques : erreurs affichées au joueur et dernier écran avant de quitter
-- ---------------------------------------------------------------------------
create table public.client_events (
  id         bigint generated always as identity primary key,
  player_id  uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('error', 'exit')),
  code       text not null check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  screen     text not null check (screen ~ '^[a-z][a-z0-9_]{1,29}$'),
  day        date not null,
  created_at timestamptz not null default now()
);
create index client_events_day_idx on public.client_events (day, kind);
create index client_events_player_day_idx on public.client_events (player_id, day);
alter table public.client_events enable row level security;
comment on table public.client_events is
  'Codes d''erreur et écrans de sortie (listes fermées, sans texte libre). Agrégés pour le back-office.';

-- Enregistrement plafonné (50 événements par joueur et par jour) : un client défaillant ou
-- malveillant ne peut ni remplir la base ni fausser les indicateurs.
create function public._log_client_event(p_player uuid, p_kind text, p_code text, p_screen text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_day date := public._game_day(now());
begin
  if p_code !~ '^[a-z][a-z0-9_]{1,39}$' or p_screen !~ '^[a-z][a-z0-9_]{1,29}$' then
    raise exception 'invalid_event' using errcode = '22023';
  end if;
  if (select count(*) from public.client_events where player_id = p_player and day = v_day) >= 50 then
    return false;
  end if;
  insert into public.client_events (player_id, kind, code, screen, day) values (p_player, p_kind, p_code, p_screen, v_day);
  return true;
end $$;

-- Erreur affichée au joueur (code connu uniquement, jamais le message technique).
create function public.log_client_error(p_code text, p_screen text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return jsonb_build_object('recorded', public._log_client_event(public._me(), 'error', p_code, p_screen));
end $$;

-- Ouverture du jeu : même comportement qu'avant (retour après absence, date d'activité), plus le
-- jour d'activité et l'écran sur lequel la session précédente s'est terminée.
drop function public.activity_ping();
create function public.activity_ping(p_last_screen text default null) returns jsonb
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
  insert into public.player_activity_days (player_id, day) values (v, public._game_day(now()))
  on conflict (player_id, day) do update set pings = public.player_activity_days.pings + 1;
  if p_last_screen ~ '^[a-z][a-z0-9_]{1,29}$' then
    perform public._log_client_event(v, 'exit', 'session_end', p_last_screen);
  end if;
  return jsonb_build_object('unread_notifications', (select count(*) from public.notifications where player_id = v and read_at is null),
                            'comeback', exists (select 1 from public.comeback_offers where player_id = v and claimed_at is null and expires_at > now()),
                            'server_now', now());
end $$;

-- ---------------------------------------------------------------------------
-- Back-office : indicateurs agrégés sur une fenêtre de 7 à 365 jours (jour du jeu)
-- ---------------------------------------------------------------------------
create function public.admin_analytics(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_days  integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_today date := public._game_day(now());
  v_from  date := v_today - (least(greatest(coalesce(p_days, 30), 7), 365) - 1);
  v_res   jsonb;
begin
  if not public.has_admin_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;

  with act as (
    -- Activité réelle : ouverture du jeu ou partie commencée ce jour-là.
    select player_id, day from public.player_activity_days
    union
    select player_id, public._game_day(started_at) from public.quiz_attempts
  ),
  att as (
    select a.*, public._game_day(a.started_at) as day
    from public.quiz_attempts a
    where a.status <> 'in_progress' and a.finished_at is not null and public._game_day(a.started_at) >= v_from
  ),
  first_games as (
    select distinct on (player_id) player_id, status, public._game_day(started_at) as day
    from public.quiz_attempts where status <> 'in_progress'
    order by player_id, started_at
  ),
  signup as (
    select id as player_id, public._game_day(created_at) as day from public.profiles
  )
  select jsonb_build_object(
    'generated_at', now(),
    'timezone', coalesce(public._calendar_tz(), 'UTC'),
    'today', v_today,
    'from', v_from,
    'days', v_days,
    'acquisition', jsonb_build_object(
      'accounts_total', (select count(*) from auth.users),
      'accounts_confirmed', (select count(*) from auth.users where email_confirmed_at is not null),
      'profiles_total', (select count(*) from public.profiles),
      'signups_completed', (select count(*) from signup where day >= v_from),
      'signups_by_region', (select coalesce(jsonb_agg(jsonb_build_object('region', region_code, 'count', n) order by n desc, region_code), '[]')
                            from (select region_code, count(*) as n from public.profiles
                                  where public._game_day(created_at) >= v_from group by region_code) r)),
    'engagement', jsonb_build_object(
      'dau', (select count(distinct player_id) from act where day = v_today),
      'wau', (select count(distinct player_id) from act where day > v_today - 7 and day <= v_today),
      'mau', (select count(distinct player_id) from act where day > v_today - 30 and day <= v_today),
      'daily', (select jsonb_agg(jsonb_build_object(
                         'day', d::date,
                         'active', (select count(distinct player_id) from act where act.day = d::date),
                         'games', (select count(*) from att where att.day = d::date)) order by d)
                from generate_series(v_from, v_today, interval '1 day') d),
      'games_finished', (select count(*) from att),
      'players_with_games', (select count(distinct player_id) from att),
      'games_per_player', (select round(count(*)::numeric / nullif(count(distinct player_id), 0), 2) from att),
      'avg_game_seconds', (select round(avg(extract(epoch from (finished_at - started_at)))::numeric, 0)
                           from att where status in ('passed', 'failed')),
      'by_mode', (select coalesce(jsonb_agg(jsonb_build_object('mode', mode, 'games', n, 'passed', p) order by n desc, mode), '[]')
                  from (select mode, count(*) as n, count(*) filter (where status = 'passed') as p from att group by mode) m),
      'top_destinations', (select coalesce(jsonb_agg(jsonb_build_object('slug', d.slug, 'name_fr', d.name_fr, 'name_en', d.name_en,
                                                                        'games', x.n, 'passed', x.p) order by x.n desc, d.slug), '[]')
                           from (select destination_id, count(*) as n, count(*) filter (where status = 'passed') as p
                                 from att where destination_id is not null group by destination_id
                                 order by count(*) desc limit 10) x
                           join public.destinations d on d.id = x.destination_id),
      'by_category', (select coalesce(jsonb_agg(jsonb_build_object('category', c, 'answered', n, 'correct', k) order by n desc, c), '[]')
                      from (select q.category_key as c, count(*) as n, count(*) filter (where aq.is_correct) as k
                            from public.quiz_attempt_questions aq join public.questions q on q.id = aq.question_id
                            where aq.answered_at is not null and public._game_day(aq.answered_at) >= v_from
                            group by q.category_key) cat)),
    'retention', jsonb_build_object(
      -- Cohortes : inscriptions de la fenêtre assez anciennes pour être mesurées ; « retenu » =
      -- actif exactement N jours après l'inscription (jour du jeu).
      'cohorts', (select jsonb_agg(jsonb_build_object(
                           'day_n', n,
                           'cohort', (select count(*) from signup s where s.day between v_from - n and v_today - n),
                           'retained', (select count(*) from signup s where s.day between v_from - n and v_today - n
                                          and exists (select 1 from act where act.player_id = s.player_id and act.day = s.day + n)))
                         order by n)
                  from unnest(array[1, 7, 30]) n),
      'active_streaks', (select coalesce(jsonb_agg(jsonb_build_object('bucket', b, 'players', n) order by o), '[]')
                         from (select case when streak >= 7 then '7+' when streak >= 4 then '4-6' when streak >= 2 then '2-3' else '1' end as b,
                                      min(case when streak >= 7 then 4 when streak >= 4 then 3 when streak >= 2 then 2 else 1 end) as o,
                                      count(*) as n
                               from (select distinct on (player_id) player_id, streak, day from public.daily_claims
                                     order by player_id, day desc) last
                               where day >= v_today - 1
                               group by 1) s),
      'rewards_claimed', jsonb_build_object(
        'daily', (select count(*) from public.daily_claims where day >= v_from),
        'missions', (select count(*) from public.mission_claims where public._game_day(claimed_at) >= v_from),
        'comeback', (select count(*) from public.comeback_offers where claimed_at is not null and public._game_day(claimed_at) >= v_from),
        'collections', (select count(*) from public.collection_claims where public._game_day(claimed_at) >= v_from),
        'collective', (select count(*) from public.collective_claims where public._game_day(claimed_at) >= v_from))),
    'quality', jsonb_build_object(
      'first_games', (select count(*) from first_games where day >= v_from),
      'first_games_passed', (select count(*) from first_games where day >= v_from and status = 'passed'),
      'games_abandoned', (select count(*) from att where status = 'abandoned'),
      'games_expired', (select count(*) from att where status = 'expired'),
      'question_reports', (select count(*) from public.question_suggestions
                           where kind = 'correction' and public._game_day(created_at) >= v_from),
      'question_reports_open', (select count(*) from public.question_suggestions where kind = 'correction' and status = 'open'),
      'player_reports', (select count(*) from public.reports where public._game_day(created_at) >= v_from),
      'player_reports_open', (select count(*) from public.reports where status = 'open'),
      'errors', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'screen', screen, 'count', n) order by n desc, code, screen), '[]')
                 from (select code, screen, count(*) as n from public.client_events
                       where kind = 'error' and day >= v_from group by code, screen order by count(*) desc limit 20) e),
      'exit_screens', (select coalesce(jsonb_agg(jsonb_build_object('screen', screen, 'count', n) order by n desc, screen), '[]')
                       from (select screen, count(*) as n from public.client_events
                             where kind = 'exit' and day >= v_from group by screen) x)),
    'monetization', jsonb_build_object(
      'provider', public._ad_provider(),
      -- Sans régie, aucune publicité ne peut être proposée : 0 est alors une mesure exacte.
      -- Avec une régie, les propositions ne sont pas encore enregistrées : null (non mesuré).
      'ads_offered', case when public._ad_provider() is null then 0 end,
      'ads_verified', (select count(*) from public.ad_verifications where public._game_day(verified_at) >= v_from),
      'ads_rewarded', (select count(*) from public.ad_verifications
                       where consumed_at is not null and public._game_day(consumed_at) >= v_from),
      -- Aucun revenu n'est affiché tant qu'aucune régie réelle ne le communique.
      'revenue', null)
  ) into v_res;
  return v_res;
end $$;

do $$
declare f text;
begin
  foreach f in array array['_game_day(timestamptz)', '_log_client_event(uuid, text, text, text)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['activity_ping(text)', 'log_client_error(text, text)', 'admin_analytics(integer)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
