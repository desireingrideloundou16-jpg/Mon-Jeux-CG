-- =============================================================================
-- Migration 0021 — Finalisation des modes de jeu et de la compétition.
--
-- Réutilise les moteurs existants (0007 quiz, 0013 modes, 0015 compétition) et complète :
--  1. Duels : duel EN DIRECT (mêmes questions, même score de base, bonus de rapidité réservé
--     au direct, créneau horaire fixé par le serveur, forfait en cas d'abandon), notifications (acceptation, refus, résultat), statistiques.
--     ÉGALITÉ : question supplémentaire (règle validée) ; au-delà, match nul.
--     Le duel asynchrone reste sans bonus de rapidité (comparaison des scores uniquement).
--  2. Défi du jour : tirage équilibré (catégories et difficultés), classement du jour,
--     historique des participations.
--  3. Quiz par catégorie : choix de la difficulté (si assez de questions publiées),
--     statistiques par catégorie.
--  4. Classements : classement de ligue, rang précédent (progression), classement COLLECTIF
--     des régions normalisé (moyenne des N meilleurs joueurs : la taille de la population ne
--     décide pas).
--  5. Ligues : départ en Bronze ; montée, maintien, relégation à chaque fin de saison ;
--     historique des mouvements.
--  6. Saisons : thèmes (histoire, culture, sport, régions), événements de la saison,
--     archives des classements de fin de saison, historique personnel.
--  7. Tournois : phase finale à élimination directe (tableau, tours, qualifiés, éliminés,
--     départage), éditions, trophée du champion ; Coupe du Cameroun : titre honorifique.
--  8. Titres honorifiques attribués automatiquement par le serveur selon des critères
--     vérifiables ; Hall of Fame complété (titres, éditions).
--
-- Valeurs NON VALIDÉES (§21) : réglages vides → fonction désactivée (duel en direct,
-- classement des régions, relégation, critères des titres). Aucune compétition n'est créée ici.
-- Les migrations 0001 à 0020 ne sont pas modifiées.
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

insert into public.app_settings (key, value, description) values
  ('live_duel_rules', '{"invite_seconds": null, "countdown_seconds": null, "max_duration_seconds": null, "speed_max_ratio": 0}',
   'Duel en direct : invite_seconds (validité de l''invitation et du départage), countdown_seconds (compte à rebours commun), '
   'max_duration_seconds (créneau de jeu), speed_max_ratio (bonus de rapidité max. en part des points de base, direct uniquement). '
   'NON DÉFINIS → duel en direct désactivé.'),
  ('regional_ranking_rules', '{"top_n": null, "min_players": null}',
   'Classement collectif des régions : score = moyenne des points des top_n meilleurs joueurs de chaque région sur la période '
   '(même N pour toutes les régions ; une région plus peuplée n''est pas avantagée). Région avec moins de min_players joueurs actifs : '
   'affichée sans rang. NON DÉFINIS → classement des régions désactivé.'),
  ('league_rules', '{"maintenance_points": []}',
   'Ligues : maintenance_points = 6 minimums de points de saison pour rester dans sa ligue (Bronze → Légende). NON DÉFINIS → aucune relégation. '
   'La montée utilise season_rules.league_thresholds (points pour accéder à la ligue suivante).'),
  ('honorary_title_rules',
   '{"historian": {"category": "history", "min_correct": null, "min_accuracy": null},
     "geography_master": {"category": "geography", "min_correct": null, "min_accuracy": null},
     "sport_expert": {"category": "sport", "min_correct": null, "min_accuracy": null},
     "music_memory": {"category": "music", "min_correct": null, "min_accuracy": null},
     "cultural_ambassador": {"category": "culture", "min_correct": null, "min_accuracy": null},
     "film_buff": {"category": "cinema", "min_correct": null, "min_accuracy": null},
     "legend": {"min_titles": null}}',
   'Titres honorifiques : par catégorie, min_correct (bonnes réponses) et min_accuracy (% de réussite) ; legend : min_titles '
   '(nombre d''autres titres détenus). NON DÉFINIS → titre non attribué.')
on conflict (key) do nothing;

update public.app_settings set description =
  'Saisons : start_at (début de la saison 1) NON DÉFINI → saisons désactivées ; durée 30 jours (feuille de route). '
  'league_thresholds : 6 minimums de points de saison (Bronze, Argent, Or, Platine, Diamant, Légende) ; atteindre le minimum de la ligue '
  'suivante fait monter d''une ligue à la fin de la saison. NON DÉFINIS → aucune montée. '
  'league_rewards : {ligue: {xp, coins, items}} selon la ligue jouée pendant la saison. hall_of_fame_size : places retenues au Hall of Fame.'
where key = 'season_rules';

-- ---------------------------------------------------------------------------
-- Colonnes et tables
-- ---------------------------------------------------------------------------
alter table public.quiz_attempts
  add column difficulty text check (difficulty in ('easy', 'medium', 'hard')),
  add column is_tiebreak boolean not null default false;

alter table public.duels drop constraint duels_status_check;
alter table public.duels add constraint duels_status_check
  check (status in ('pending', 'active', 'tiebreak', 'completed', 'declined', 'expired'));
alter table public.duels
  add column format text not null default 'async' check (format in ('async', 'live')),
  add column live_starts_at timestamptz,
  add column live_ends_at timestamptz,
  add column tiebreak_question_id uuid references public.questions (id) on delete set null,
  add column challenger_tb_attempt uuid references public.quiz_attempts (id) on delete set null,
  add column opponent_tb_attempt uuid references public.quiz_attempts (id) on delete set null,
  add column decided_by text check (decided_by in ('score', 'tiebreak', 'forfeit', 'default')),
  add column tournament_match_id uuid;

alter table public.tournaments
  add column format text not null default 'single' check (format in ('single', 'knockout')),
  add column bracket_size smallint check (bracket_size in (2, 4, 8, 16, 32, 64)),
  add column round_hours smallint check (round_hours between 1 and 336),
  add column edition smallint check (edition between 1 and 1000),
  add column champion_badge text references public.badges (key) on delete set null,
  add column bracket_started_at timestamptz,
  add constraint tournaments_knockout check (format <> 'knockout' or (bracket_size is not null and round_hours is not null and kind <> 'interregional'));

create table public.tournament_matches (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  round         smallint not null check (round >= 1),
  slot          smallint not null check (slot >= 1),
  player_a      uuid references public.profiles (id) on delete set null,
  player_b      uuid references public.profiles (id) on delete set null,
  seed_a        integer,
  seed_b        integer,
  duel_id       uuid references public.duels (id) on delete set null,
  winner_id     uuid references public.profiles (id) on delete set null,
  deadline      timestamptz not null,
  created_at    timestamptz not null default now(),
  unique (tournament_id, round, slot)
);
alter table public.duels add constraint duels_tournament_match_fk
  foreign key (tournament_match_id) references public.tournament_matches (id) on delete set null;
create index duels_match_idx on public.duels (tournament_match_id) where tournament_match_id is not null;

create table public.player_leagues (
  player_id    uuid primary key references public.profiles (id) on delete cascade,
  league       text not null check (league in ('bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend')),
  since_season integer not null,
  updated_at   timestamptz not null default now()
);

create table public.league_movements (
  season_number integer not null references public.seasons (number) on delete cascade,
  player_id     uuid not null references public.profiles (id) on delete cascade,
  from_league   text not null,
  to_league     text not null,
  movement      text not null check (movement in ('promoted', 'maintained', 'relegated')),
  points        bigint not null,
  created_at    timestamptz not null default now(),
  primary key (season_number, player_id)
);

create table public.season_themes (
  season_number  integer primary key check (season_number >= 1),
  theme          text not null check (theme in ('general', 'history', 'culture', 'sport', 'regions')),
  category_key   text references public.quiz_categories (key) on delete set null,
  name_fr        text not null check (length(btrim(name_fr)) between 3 and 120),
  name_en        text not null check (length(btrim(name_en)) between 3 and 120),
  description_fr text check (description_fr is null or char_length(description_fr) <= 500),
  description_en text check (description_en is null or char_length(description_en) <= 500),
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_by     uuid,
  updated_at     timestamptz not null default now()
);
create trigger season_themes_stamp before insert or update on public.season_themes for each row execute function public._stamp_content();
create trigger season_themes_audit after insert or update or delete on public.season_themes for each row execute function public._audit_content_change();

create table public.honorary_titles (
  key            text primary key,
  criterion      text not null check (criterion in ('category', 'titles', 'cup_champion')),
  name_fr        text not null,
  name_en        text not null,
  description_fr text not null,
  description_en text not null,
  sort_order     integer not null
);
insert into public.honorary_titles (key, criterion, name_fr, name_en, description_fr, description_en, sort_order) values
  ('historian', 'category', 'Historien du Cameroun', 'Historian of Cameroon',
   'Bonnes réponses et taux de réussite en Histoire.', 'Correct answers and success rate in History.', 10),
  ('geography_master', 'category', 'Maître de la géographie', 'Master of geography',
   'Bonnes réponses et taux de réussite en Géographie.', 'Correct answers and success rate in Geography.', 20),
  ('sport_expert', 'category', 'Expert du sport camerounais', 'Expert in Cameroonian sport',
   'Bonnes réponses et taux de réussite en Sport.', 'Correct answers and success rate in Sport.', 30),
  ('music_memory', 'category', 'Mémoire musicale du Cameroun', 'Musical memory of Cameroon',
   'Bonnes réponses et taux de réussite en Musique.', 'Correct answers and success rate in Music.', 40),
  ('cultural_ambassador', 'category', 'Ambassadeur culturel', 'Cultural ambassador',
   'Bonnes réponses et taux de réussite en Culture et traditions.', 'Correct answers and success rate in Culture and traditions.', 50),
  ('film_buff', 'category', 'Cinéphile camerounais', 'Cameroonian film buff',
   'Bonnes réponses et taux de réussite en Cinéma.', 'Correct answers and success rate in Cinema.', 60),
  ('legend', 'titles', 'Légende du Cameroun', 'Legend of Cameroon',
   'Détenir un nombre défini d''autres titres honorifiques.', 'Hold a set number of other honorary titles.', 70),
  ('cup_champion', 'cup_champion', 'Champion de la Coupe du Cameroun', 'Cameroon Cup champion',
   'Remporter une édition de la Coupe du Cameroun de Culture Générale.', 'Win an edition of the Cameroon General Knowledge Cup.', 80);

create table public.player_titles (
  player_id   uuid not null references public.profiles (id) on delete cascade,
  title_key   text not null references public.honorary_titles (key) on delete cascade,
  source_type text not null,
  source_id   text,
  awarded_at  timestamptz not null default now(),
  primary key (player_id, title_key)
);
create index player_titles_title_idx on public.player_titles (title_key, awarded_at);

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('duel_challenge', 'report_resolved', 'content_hidden', 'social_restricted', 'suggestion_reviewed',
                  'level_up', 'badge_earned', 'streak_milestone',
                  'duel_update', 'duel_result', 'tournament_match', 'league_changed', 'title_earned'));

-- ---------------------------------------------------------------------------
-- Moteur : état d'une partie, points (sans les questions de départage), bonus du direct
-- ---------------------------------------------------------------------------
create or replace function public._quiz_attempt_json(p_attempt uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'mode', a.mode, 'destination_id', a.destination_id, 'category_key', a.category_key,
    'daily_day', a.daily_day, 'duel_id', a.duel_id, 'tournament_id', a.tournament_id, 'minigame_key', a.minigame_key,
    'difficulty', a.difficulty, 'is_tiebreak', a.is_tiebreak,
    'status', a.status, 'question_count', a.question_count, 'pass_threshold', a.pass_threshold,
    'answered_count', a.answered_count, 'correct_count', a.correct_count,
    'score', a.score, 'perfect_bonus', a.perfect_bonus, 'best_streak', a.best_streak,
    'started_at', a.started_at, 'finished_at', a.finished_at)
  from public.quiz_attempts a where a.id = p_attempt
$$;

create or replace function public._points(p_from timestamptz, p_to timestamptz, p_category text)
returns table (player_id uuid, points bigint)
language sql stable security definer set search_path = '' as $$
  select a.player_id, sum(a.score)::bigint
  from public.quiz_attempts a
  where p_category is null and a.status in ('passed', 'failed') and not a.is_tiebreak
    and (p_from is null or a.finished_at >= p_from) and (p_to is null or a.finished_at < p_to)
  group by a.player_id
  having sum(a.score) > 0
  union all
  select a.player_id, sum(aq.points)::bigint
  from public.quiz_attempt_questions aq
  join public.quiz_attempts a on a.id = aq.attempt_id
  join public.questions q on q.id = aq.question_id
  where p_category is not null and a.status in ('passed', 'failed') and aq.is_correct and not a.is_tiebreak
    and (q.category_key = p_category or q.subcategory_key = p_category)
    and (p_from is null or a.finished_at >= p_from) and (p_to is null or a.finished_at < p_to)
  group by a.player_id
  having sum(aq.points) > 0
$$;

-- Duel en direct (hors départage) : partie concernée par le bonus de rapidité du direct.
create function public._attempt_is_live(p_attempt public.quiz_attempts) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_attempt.mode = 'duel' and not p_attempt.is_tiebreak
     and coalesce((select d.format = 'live' from public.duels d where d.id = p_attempt.duel_id), false)
$$;

-- Réponse enregistrée (0007) : en plus, bonus de rapidité du DUEL EN DIRECT (live_duel_rules).
create or replace function public._quiz_record_answer(p_attempt uuid, p_position integer, p_option uuid, p_timed_out boolean, p_lose_life boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_att      public.quiz_attempts;
  v_q        public.quiz_attempt_questions;
  v_correct  boolean;
  v_response integer;
  v_streak   integer;
  v_speed    integer := 0;
  v_sbonus   integer := 0;
  v_points   integer := 0;
  v_life     boolean;
begin
  select * into v_att from public.quiz_attempts where id = p_attempt;
  select * into v_q from public.quiz_attempt_questions where attempt_id = p_attempt and position = p_position;
  if v_q.answered_at is not null then
    return;
  end if;
  v_correct := not p_timed_out and p_option = v_q.correct_option_id;
  v_response := case when p_timed_out then v_q.time_limit_ms
                     else least(v_q.time_limit_ms, greatest(0, floor(extract(epoch from (now() - v_q.served_at)) * 1000)::integer)) end;
  v_streak := case when v_correct then v_att.streak + 1 else 0 end;
  if v_correct then
    select b.speed_bonus, b.streak_bonus into v_speed, v_sbonus
    from public._quiz_points(v_q.base_points, v_q.time_limit_ms, v_response, v_streak, v_att.mode = 'adventure') b;
    if public._attempt_is_live(v_att) then
      v_speed := round(v_q.base_points * greatest(public._cfg_num('live_duel_rules', 'speed_max_ratio', 0), 0)
                       * greatest(0, 1 - v_response::numeric / v_q.time_limit_ms))::integer;
    end if;
    v_points := v_q.base_points + v_speed + v_sbonus;
  end if;
  v_life := not v_correct and v_att.mode = 'adventure' and p_lose_life;
  if v_life then
    perform public._lives_lose(v_att.player_id);
  end if;
  update public.quiz_attempt_questions set
    answered_at = now(), chosen_option_id = case when p_timed_out then null else p_option end,
    is_correct = v_correct, timed_out = p_timed_out, response_ms = v_response,
    points = v_points, speed_bonus = v_speed, streak_bonus = v_sbonus, life_lost = v_life
  where attempt_id = p_attempt and position = p_position;
  update public.quiz_attempts set
    answered_count = answered_count + 1, correct_count = correct_count + v_correct::integer,
    streak = v_streak, best_streak = greatest(best_streak, v_streak), score = score + v_points,
    last_activity_at = now()
  where id = p_attempt returning * into v_att;
  perform public._quiz_stats_bump(v_att.player_id, 1, v_correct::integer, v_response, 0, 0, 0, 0);
  if v_att.answered_count >= v_att.question_count then
    perform public._quiz_finalize(p_attempt);
  end if;
end $$;

-- Clôture forcée (échéance d'un duel ou d'un créneau) : questions restantes perdues, score conservé.
create function public._quiz_force_expire(p_attempt uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_att public.quiz_attempts;
begin
  select * into v_att from public.quiz_attempts where id = p_attempt for update;
  if not found or v_att.status <> 'in_progress' then return; end if;
  update public.quiz_attempt_questions set served_at = coalesce(served_at, now()), deadline_at = coalesce(deadline_at, now()),
    answered_at = now(), is_correct = false, timed_out = true, response_ms = time_limit_ms
  where attempt_id = p_attempt and answered_at is null;
  update public.quiz_attempts set status = 'expired', finished_at = now(), streak = 0 where id = p_attempt;
  perform public._quiz_stats_bump(v_att.player_id, 0, 0, 0, 1, 0, v_att.score, v_att.best_streak);
end $$;

-- Question suivante (0007) : un duel en direct ne se joue qu'à l'intérieur de son créneau.
create or replace function public.quiz_next_question(p_attempt_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_att     public.quiz_attempts := public._quiz_lock_attempt(p_attempt_id);
  v_q       public.quiz_attempt_questions;
  v_lives   public.player_lives;
  v_grace   interval := make_interval(secs => public._cfg_int('quiz_technical', 'network_grace_ms', 1500) / 1000.0);
  v_expired jsonb;
  v_d       public.duels;
begin
  if v_att.status = 'in_progress' and public._attempt_is_live(v_att) then
    select * into v_d from public.duels where id = v_att.duel_id;
    if now() < v_d.live_starts_at then
      raise exception 'duel_not_started' using errcode = '55000';
    end if;
    if now() > v_d.live_ends_at + v_grace then
      perform public._quiz_force_expire(v_att.id);
      perform public._duel_try_resolve(v_d.id);
      select * into v_att from public.quiz_attempts where id = v_att.id;
    end if;
  end if;
  if v_att.status = 'in_progress' then
    select * into v_q from public.quiz_attempt_questions
    where attempt_id = v_att.id and served_at is not null and answered_at is null;
    if found then
      if now() <= v_q.deadline_at + v_grace then
        return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'question', public._quiz_question_json(v_att.id, v_q.position),
                                  'server_now', now(), 'lives', public._lives_json(public._lives_settle(v_att.player_id)));
      end if;
      perform public._quiz_record_answer(v_att.id, v_q.position, null, true, true);
      v_expired := public._quiz_correction_json(v_att.id, v_q.position);
      select * into v_att from public.quiz_attempts where id = v_att.id;
    end if;
  end if;

  v_lives := public._lives_settle(v_att.player_id);
  if v_att.status <> 'in_progress' then
    return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'expired_correction', v_expired,
                              'server_now', now(), 'lives', public._lives_json(v_lives));
  end if;
  if v_att.mode = 'adventure' and v_lives.lives <= 0 then
    return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'paused', true, 'expired_correction', v_expired,
                              'server_now', now(), 'lives', public._lives_json(v_lives));
  end if;

  update public.quiz_attempt_questions set served_at = now(), deadline_at = now() + make_interval(secs => time_limit_ms / 1000.0)
  where attempt_id = v_att.id
    and position = (select min(position) from public.quiz_attempt_questions where attempt_id = v_att.id and served_at is null)
  returning * into v_q;
  update public.quiz_attempts set last_activity_at = now() where id = v_att.id;
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'question', public._quiz_question_json(v_att.id, v_q.position),
                            'expired_correction', v_expired, 'server_now', now(), 'lives', public._lives_json(v_lives));
end $$;

-- ---------------------------------------------------------------------------
-- Défi du jour
-- ---------------------------------------------------------------------------
-- Tirage du jour ÉQUILIBRÉ : une question par couple (catégorie, difficulté) avant toute
-- répétition, ordre reproductible (md5 du jour). Les jours déjà tirés ne changent pas.
create or replace function public._daily_challenge_today() returns public.daily_challenges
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
  select array_agg(id order by ord) into v_ids from (
    select id, row_number() over (order by rn, md5(v_day::text || category_key || difficulty)) as ord
    from (select q.id, q.category_key, q.difficulty,
                 row_number() over (partition by q.category_key, q.difficulty order by md5(v_day::text || q.id::text)) as rn
          from public.questions q where q.status = 'published') s
    order by rn, md5(v_day::text || category_key || difficulty) limit v_count) t;
  if coalesce(cardinality(v_ids), 0) < v_count then raise exception 'not_enough_questions' using errcode = 'P0002'; end if;
  insert into public.daily_challenges (day, question_ids) values (v_day, v_ids) returning * into v_row;
  return v_row;
end $$;

-- Classement d'un jour (parties menées à terme) : score, bonnes réponses, puis durée.
create function public._daily_ranking(p_day date)
returns table (player_id uuid, score integer, correct integer, duration_ms bigint, rank bigint)
language sql stable security definer set search_path = '' as $$
  select a.player_id, a.score, a.correct_count::integer, (extract(epoch from a.finished_at - a.started_at) * 1000)::bigint,
         rank() over (order by a.score desc, a.correct_count desc, a.finished_at - a.started_at)
  from public.quiz_attempts a
  where a.mode = 'daily_challenge' and a.daily_day = p_day and a.status in ('passed', 'failed')
$$;

create function public.daily_challenge_ranking(p_day date default null, p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me    uuid := public._me();
  v_today date;
  v_day   date;
begin
  if public._calendar_tz() is null then raise exception 'daily_challenge_disabled' using errcode = '55000'; end if;
  v_today := (select period_key from public._period('daily'))::date;
  v_day := coalesce(p_day, v_today);
  if v_day > v_today then raise exception 'invalid_request' using errcode = '22023'; end if;
  return jsonb_build_object(
    'day', v_day, 'today', v_today, 'server_now', now(),
    'participants', (select count(*) from public._daily_ranking(v_day)),
    'entries', coalesce((select jsonb_agg(jsonb_build_object('rank', r.rank, 'pseudonym', p.pseudonym, 'region_code', p.region_code,
                                                             'score', r.score, 'correct', r.correct, 'duration_ms', r.duration_ms, 'me', r.player_id = v_me)
                                          order by r.rank, p.pseudonym)
                         from (select * from public._daily_ranking(v_day) order by rank limit least(greatest(coalesce(p_limit, 50), 1), 100)) r
                         join public.profiles p on p.id = r.player_id
                         where not public._blocked_between(r.player_id, v_me)), '[]'),
    'me', (select jsonb_build_object('rank', r.rank, 'score', r.score, 'correct', r.correct) from public._daily_ranking(v_day) r where r.player_id = v_me));
end $$;

create function public.daily_challenge_history(p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'day', a.daily_day, 'status', a.status, 'score', a.score, 'correct', a.correct_count, 'total', a.question_count,
             'rank', (select r.rank from public._daily_ranking(a.daily_day) r where r.player_id = v_me),
             'participants', (select count(*) from public._daily_ranking(a.daily_day)),
             'reward', (select jsonb_object_agg(l.kind, l.amount) from public.reward_ledger l
                        where l.player_id = v_me and l.source_type = 'daily_challenge' and l.source_id = a.daily_day::text))
           order by a.daily_day desc)
    from (select * from public.quiz_attempts where player_id = v_me and mode = 'daily_challenge' and status <> 'in_progress'
          order by daily_day desc limit least(greatest(coalesce(p_limit, 30), 1), 100)) a), '[]');
end $$;

-- ---------------------------------------------------------------------------
-- Quiz par catégorie : difficulté au choix, statistiques
-- ---------------------------------------------------------------------------
create function public._quiz_select_pool_level(p_player uuid, p_category text, p_difficulty text, p_count integer) returns setof uuid
language sql volatile security definer set search_path = '' as $$
  with seen as (
    select aq.question_id, count(*) as n, max(a.started_at) as last_seen
    from public.quiz_attempt_questions aq join public.quiz_attempts a on a.id = aq.attempt_id
    where a.player_id = p_player group by aq.question_id)
  select q.id from public.questions q
  left join seen s on s.question_id = q.id
  where q.status = 'published' and (q.category_key = p_category or q.subcategory_key = p_category)
    and (p_difficulty is null or q.difficulty = p_difficulty)
  order by coalesce(s.n, 0), s.last_seen nulls first, random()
  limit p_count
$$;

-- Catalogue : seules les questions PUBLIÉES comptent ; difficultés jouables par catégorie.
create or replace function public.quiz_category_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_count integer := public._rule_int('category_quiz_rules', 'question_count');
begin
  perform public._me();
  if v_count is null then return jsonb_build_object('enabled', false, 'categories', '[]'::jsonb); end if;
  return jsonb_build_object('enabled', true, 'question_count', v_count, 'categories', coalesce((
    select jsonb_agg(jsonb_build_object(
             'key', c.key, 'parent_key', c.parent_key, 'name', jsonb_build_object('fr', c.name_fr, 'en', c.name_en),
             'available', n.cnt, 'playable', n.cnt >= v_count,
             'by_difficulty', jsonb_build_object('easy', n.easy, 'medium', n.medium, 'hard', n.hard),
             'difficulties', to_jsonb(array_remove(array[case when n.easy >= v_count then 'easy' end,
                                                         case when n.medium >= v_count then 'medium' end,
                                                         case when n.hard >= v_count then 'hard' end], null)))
           order by coalesce(p.sort_order, c.sort_order), coalesce(c.parent_key, c.key), c.parent_key nulls first, c.sort_order, c.key)
    from public.quiz_categories c
    left join public.quiz_categories p on p.key = c.parent_key
    cross join lateral (select count(*)::integer as cnt,
                               count(*) filter (where q.difficulty = 'easy')::integer as easy,
                               count(*) filter (where q.difficulty = 'medium')::integer as medium,
                               count(*) filter (where q.difficulty = 'hard')::integer as hard
                        from public.questions q
                        where q.status = 'published' and (q.category_key = c.key or q.subcategory_key = c.key)) n
    where public._category_playable(c.key)), '[]'::jsonb));
end $$;

create function public.quiz_start_category_level(p_category_key text, p_difficulty text, p_request_id uuid) returns jsonb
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
  if p_difficulty is not null and not exists (select 1 from public.quiz_difficulty_rules where difficulty = p_difficulty) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select * into v_att from public.quiz_attempts where player_id = v_uid and status = 'in_progress';
  if found then
    if v_att.mode = 'category' and v_att.category_key = p_category_key and v_att.difficulty is not distinct from p_difficulty then
      return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'resumed', true, 'lives', public._lives_json(public._lives_settle(v_uid)));
    end if;
    raise exception 'attempt_in_progress' using errcode = '55000';
  end if;
  select array_agg(x) into v_ids from public._quiz_select_pool_level(v_uid, p_category_key, p_difficulty, v_count) x;
  if coalesce(cardinality(v_ids), 0) < v_count then raise exception 'not_enough_questions' using errcode = 'P0002'; end if;
  v_id := public._quiz_create_attempt(v_uid, 'category', p_request_id, v_ids,
                                      coalesce(public._rule_int('category_quiz_rules', 'pass_threshold'), 0), p_category_key, null, null);
  update public.quiz_attempts set difficulty = p_difficulty where id = v_id;
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', false, 'lives', public._lives_json(public._lives_settle(v_uid)));
end $$;

-- Statistiques du joueur par catégorie (toutes parties terminées ; parties « catégorie » à part).
create function public.category_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'key', c.key, 'name', jsonb_build_object('fr', c.name_fr, 'en', c.name_en),
             'answered', s.answered, 'correct', s.correct,
             'accuracy', case when s.answered > 0 then round(100.0 * s.correct / s.answered) end,
             'games', g.games, 'best_score', g.best, 'last_played', g.last_played)
           order by c.sort_order, c.key)
    from public.quiz_categories c
    cross join lateral (
      select count(*)::integer as answered, count(*) filter (where aq.is_correct)::integer as correct
      from public.quiz_attempt_questions aq
      join public.quiz_attempts a on a.id = aq.attempt_id
      join public.questions q on q.id = aq.question_id
      where a.player_id = v_me and aq.answered_at is not null and not a.is_tiebreak
        and (q.category_key = c.key or q.subcategory_key = c.key)) s
    cross join lateral (
      select count(*)::integer as games, max(a.score) as best, max(a.finished_at) as last_played
      from public.quiz_attempts a
      where a.player_id = v_me and a.mode = 'category' and a.category_key = c.key and a.status in ('passed', 'failed')) g
    where c.parent_key is null and (s.answered > 0 or g.games > 0)), '[]');
end $$;

-- ---------------------------------------------------------------------------
-- Duels : direct, départage, forfaits, matchs de tournoi
-- ---------------------------------------------------------------------------
create function public._live_duels_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select public._duels_enabled()
     and public._rule_int('live_duel_rules', 'invite_seconds') is not null
     and public._rule_int('live_duel_rules', 'countdown_seconds') is not null
     and public._rule_int('live_duel_rules', 'max_duration_seconds') is not null
$$;

create or replace function public._duels_social() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Un match de tournoi est attribué par le tableau (pas d'invitation entre joueurs).
  if new.tournament_match_id is null and public._blocked_between(new.challenger_id, new.opponent_id) then
    raise exception 'opponent_not_found' using errcode = 'P0002';
  end if;
  return new;
end $$;

create or replace function public._duels_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_t record;
begin
  if new.tournament_match_id is not null then
    select t.id, t.name_fr, t.name_en, m.round into v_t
    from public.tournament_matches m join public.tournaments t on t.id = m.tournament_id where m.id = new.tournament_match_id;
    perform public._notify(p, 'tournament_match', jsonb_build_object(
      'duel_id', new.id, 'tournament_id', v_t.id, 'name', jsonb_build_object('fr', v_t.name_fr, 'en', v_t.name_en), 'round', v_t.round,
      'pseudonym', (select pseudonym from public.profiles where id = case when p = new.challenger_id then new.opponent_id else new.challenger_id end),
      'expires_at', new.expires_at))
    from unnest(array[new.challenger_id, new.opponent_id]) p;
    return null;
  end if;
  perform public._notify(new.opponent_id, 'duel_challenge', jsonb_build_object(
    'duel_id', new.id, 'pseudonym', (select pseudonym from public.profiles where id = new.challenger_id),
    'format', new.format, 'expires_at', new.expires_at));
  return null;
end $$;

-- Fin d'un duel : résultat, récompense du vainqueur (hors tournoi), notification des deux
-- joueurs ; un match de tournoi fait avancer le tableau.
create function public._duel_complete(p_duel uuid, p_result text, p_by text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_d   public.duels;
  v_win uuid;
  v_p   uuid;
begin
  update public.duels set status = 'completed', result = p_result, decided_by = p_by, resolved_at = now()
  where id = p_duel and status in ('active', 'tiebreak') returning * into v_d;
  if not found then return; end if;
  v_win := case p_result when 'challenger' then v_d.challenger_id when 'opponent' then v_d.opponent_id end;
  if v_win is not null and v_d.tournament_match_id is null then
    perform public._grant(v_win, public._cfg_int('duel_rules', 'win_xp', 0), public._cfg_int('duel_rules', 'win_coins', 0), null,
                          'duel_win', 'duel', p_duel::text, 'duel_win:' || p_duel);
  end if;
  foreach v_p in array array[v_d.challenger_id, v_d.opponent_id] loop
    perform public._notify(v_p, 'duel_result', jsonb_build_object(
      'duel_id', p_duel, 'decided_by', p_by, 'tournament', v_d.tournament_match_id is not null,
      'pseudonym', (select pseudonym from public.profiles where id = case when v_p = v_d.challenger_id then v_d.opponent_id else v_d.challenger_id end),
      'outcome', case when v_win is null then 'draw' when v_win = v_p then 'won' else 'lost' end));
  end loop;
  if v_d.tournament_match_id is not null then
    -- Élimination directe : jamais de nul ; égalité persistante → meilleur classé en qualification (joueur A).
    update public.tournament_matches set winner_id = coalesce(v_win, v_d.challenger_id)
    where id = v_d.tournament_match_id and winner_id is null;
    perform public._tournament_advance((select tournament_id from public.tournament_matches where id = v_d.tournament_match_id));
  end if;
end $$;

-- Question supplémentaire de départage : publiée, hors des questions du duel, jamais vue des
-- deux joueurs si possible, même catégorie si possible. Ordre reproductible (md5 du duel).
create function public._duel_tiebreak_question(p_duel public.duels) returns uuid
language sql stable security definer set search_path = '' as $$
  select q.id from public.questions q
  where q.status = 'published' and not (q.id = any (p_duel.question_ids))
  order by (p_duel.category_key is not null and (q.category_key = p_duel.category_key or q.subcategory_key = p_duel.category_key)) desc,
           exists (select 1 from public.quiz_attempt_questions aq join public.quiz_attempts a on a.id = aq.attempt_id
                   where aq.question_id = q.id and a.player_id in (p_duel.challenger_id, p_duel.opponent_id)),
           md5(p_duel.id::text || q.id::text)
  limit 1
$$;

-- Résolution d'un duel (appelée à chaque fin de partie et à chaque lecture).
--  * Direct : parties closes à la fin du créneau ; un abandon = forfait.
--  * Asynchrone : parties en cours closes à l'échéance du duel ; comparaison des scores.
--  * Match de tournoi : un joueur qui n'a pas joué avant l'échéance perd par forfait ; aucun
--    des deux → le mieux classé en qualification passe.
--  * Égalité de score : question supplémentaire ; toujours égaux (deux bonnes ou deux
--    mauvaises réponses) → en direct, la bonne réponse la plus rapide l'emporte ; sinon nul.
create or replace function public._duel_try_resolve(p_duel uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_d     public.duels;
  v_a     public.quiz_attempts;
  v_b     public.quiz_attempts;
  v_end   timestamptz;
  v_grace interval := make_interval(secs => public._cfg_int('quiz_technical', 'network_grace_ms', 1500) / 1000.0);
  v_q     uuid;
  v_aok   boolean;
  v_bok   boolean;
  v_ams   integer;
  v_bms   integer;
  v_p     uuid;
begin
  select * into v_d from public.duels where id = p_duel for update;
  if not found then return; end if;
  if v_d.status = 'pending' and v_d.expires_at <= now() then
    update public.duels set status = 'expired', result = 'no_contest', resolved_at = now() where id = p_duel;
    return;
  end if;

  if v_d.status = 'active' then
    v_end := case when v_d.format = 'live' then v_d.live_ends_at + v_grace else v_d.expires_at end;
    if v_d.challenger_attempt is not null then perform public._quiz_expire_if_stale(v_d.challenger_attempt); end if;
    if v_d.opponent_attempt is not null then perform public._quiz_expire_if_stale(v_d.opponent_attempt); end if;
    if now() > v_end then
      if v_d.challenger_attempt is not null then perform public._quiz_force_expire(v_d.challenger_attempt); end if;
      if v_d.opponent_attempt is not null then perform public._quiz_force_expire(v_d.opponent_attempt); end if;
    end if;
    select * into v_a from public.quiz_attempts where id = v_d.challenger_attempt;
    select * into v_b from public.quiz_attempts where id = v_d.opponent_attempt;
    if v_d.challenger_attempt is null or v_d.opponent_attempt is null then
      if now() <= v_end then return; end if;
      if v_d.challenger_attempt is null and v_d.opponent_attempt is null then
        perform public._duel_complete(p_duel, case when v_d.tournament_match_id is not null then 'challenger' else 'no_contest' end, 'default');
      else
        perform public._duel_complete(p_duel, case when v_d.challenger_attempt is null then 'opponent' else 'challenger' end, 'forfeit');
      end if;
      return;
    end if;
    if v_a.status = 'in_progress' or v_b.status = 'in_progress' then return; end if;
    if v_d.format = 'live' and (v_a.status = 'abandoned') <> (v_b.status = 'abandoned') then
      perform public._duel_complete(p_duel, case when v_a.status = 'abandoned' then 'opponent' else 'challenger' end, 'forfeit');
      return;
    end if;
    if v_a.score <> v_b.score then
      perform public._duel_complete(p_duel, case when v_a.score > v_b.score then 'challenger' else 'opponent' end, 'score');
      return;
    end if;
    v_q := public._duel_tiebreak_question(v_d);
    if v_q is null then
      perform public._duel_complete(p_duel, 'draw', 'score');
      return;
    end if;
    update public.duels set status = 'tiebreak', tiebreak_question_id = v_q,
      expires_at = now() + case
        when v_d.format = 'live' then make_interval(secs => public._rule_int('live_duel_rules', 'invite_seconds'))
        when v_d.tournament_match_id is not null then make_interval(hours => (select t.round_hours from public.tournament_matches m
                                                                             join public.tournaments t on t.id = m.tournament_id where m.id = v_d.tournament_match_id))
        else make_interval(hours => public._rule_int('duel_rules', 'expiry_hours')) end
    where id = p_duel;
    foreach v_p in array array[v_d.challenger_id, v_d.opponent_id] loop
      perform public._notify(v_p, 'duel_update', jsonb_build_object('duel_id', p_duel, 'state', 'tiebreak',
        'pseudonym', (select pseudonym from public.profiles where id = case when v_p = v_d.challenger_id then v_d.opponent_id else v_d.challenger_id end)));
    end loop;
    return;
  end if;

  if v_d.status = 'tiebreak' then
    if v_d.challenger_tb_attempt is not null then perform public._quiz_expire_if_stale(v_d.challenger_tb_attempt); end if;
    if v_d.opponent_tb_attempt is not null then perform public._quiz_expire_if_stale(v_d.opponent_tb_attempt); end if;
    if now() > v_d.expires_at + v_grace then
      if v_d.challenger_tb_attempt is not null then perform public._quiz_force_expire(v_d.challenger_tb_attempt); end if;
      if v_d.opponent_tb_attempt is not null then perform public._quiz_force_expire(v_d.opponent_tb_attempt); end if;
    end if;
    select * into v_a from public.quiz_attempts where id = v_d.challenger_tb_attempt;
    select * into v_b from public.quiz_attempts where id = v_d.opponent_tb_attempt;
    if now() <= v_d.expires_at + v_grace
       and (v_a.id is null or v_b.id is null or v_a.status = 'in_progress' or v_b.status = 'in_progress') then
      return;
    end if;
    -- Départage non joué = réponse fausse.
    v_aok := coalesce(v_a.correct_count, 0) > 0;
    v_bok := coalesce(v_b.correct_count, 0) > 0;
    if v_aok <> v_bok then
      perform public._duel_complete(p_duel, case when v_aok then 'challenger' else 'opponent' end, 'tiebreak');
    elsif v_aok and v_d.format = 'live' then
      select response_ms into v_ams from public.quiz_attempt_questions where attempt_id = v_a.id and position = 1;
      select response_ms into v_bms from public.quiz_attempt_questions where attempt_id = v_b.id and position = 1;
      perform public._duel_complete(p_duel, case when v_ams < v_bms then 'challenger' when v_bms < v_ams then 'opponent' else 'draw' end, 'tiebreak');
    else
      perform public._duel_complete(p_duel, 'draw', 'tiebreak');
    end if;
  end if;
end $$;

-- Vue d'un duel (0013) : format, créneau du direct, départage, match de tournoi.
create or replace function public._duel_json(p_duel uuid, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', d.id,
    'role', case when d.challenger_id = p_me then 'challenger' else 'opponent' end,
    'opponent', (select pseudonym from public.profiles where id = case when d.challenger_id = p_me then d.opponent_id else d.challenger_id end),
    'format', d.format, 'status', d.status, 'category_key', d.category_key, 'question_count', cardinality(d.question_ids),
    'created_at', d.created_at, 'expires_at', d.expires_at, 'resolved_at', d.resolved_at,
    'live_starts_at', d.live_starts_at, 'live_ends_at', d.live_ends_at, 'decided_by', d.decided_by,
    'outcome', case
      when d.result is null then null
      when d.result = 'no_contest' then 'no_contest'
      when d.result = 'draw' then 'draw'
      when (d.result = 'challenger') = (d.challenger_id = p_me) then 'won' else 'lost' end,
    'mine', (select jsonb_build_object('attempt_id', a.id, 'status', a.status, 'score', a.score, 'correct_count', a.correct_count)
             from public.quiz_attempts a where a.id = case when d.challenger_id = p_me then d.challenger_attempt else d.opponent_attempt end),
    'theirs', case when d.status in ('completed', 'tiebreak') then
               (select jsonb_build_object('status', a.status, 'score', a.score, 'correct_count', a.correct_count)
                from public.quiz_attempts a where a.id = case when d.challenger_id = p_me then d.opponent_attempt else d.challenger_attempt end) end,
    'tiebreak', case when d.tiebreak_question_id is not null then jsonb_build_object(
      'mine', (select jsonb_build_object('attempt_id', a.id, 'status', a.status, 'correct', a.correct_count > 0)
               from public.quiz_attempts a where a.id = case when d.challenger_id = p_me then d.challenger_tb_attempt else d.opponent_tb_attempt end),
      'theirs', case when d.status = 'completed' then
                 (select jsonb_build_object('status', a.status, 'correct', a.correct_count > 0)
                  from public.quiz_attempts a where a.id = case when d.challenger_id = p_me then d.opponent_tb_attempt else d.challenger_tb_attempt end) end) end,
    'tournament', (select jsonb_build_object('match_id', m.id, 'tournament_id', t.id, 'round', m.round,
                                             'name', jsonb_build_object('fr', t.name_fr, 'en', t.name_en))
                   from public.tournament_matches m join public.tournaments t on t.id = m.tournament_id where m.id = d.tournament_match_id))
  from public.duels d where d.id = p_duel and p_me in (d.challenger_id, d.opponent_id)
$$;

-- Lance un duel ASYNCHRONE (0013) ou EN DIRECT contre un joueur désigné par son pseudonyme.
create function public.duel_challenge(p_opponent text, p_category_key text, p_format text, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_opp   uuid;
  v_ids   uuid[];
  v_duel  uuid;
  v_count integer := public._rule_int('duel_rules', 'question_count');
begin
  if coalesce(p_format, 'async') = 'async' then
    return public.duel_create(p_opponent, p_category_key, p_request_id);
  end if;
  if p_format <> 'live' or p_request_id is null then raise exception 'invalid_request' using errcode = '22023'; end if;
  perform public._me();
  perform 1 from public.profiles where id = v_uid for update;
  select id into v_duel from public.duels where challenger_id = v_uid and request_id = p_request_id;
  if found then
    return jsonb_build_object('duel', public._duel_json(v_duel, v_uid), 'attempt', null, 'resumed', true);
  end if;
  if not public._live_duels_enabled() then raise exception 'live_duels_disabled' using errcode = '55000'; end if;
  if nullif(btrim(coalesce(p_opponent, '')), '') is null then raise exception 'opponent_required' using errcode = '22023'; end if;
  if p_category_key is not null and not public._category_playable(p_category_key) then
    raise exception 'category_not_available' using errcode = 'P0002';
  end if;
  select id into v_opp from public.profiles where lower(pseudonym) = lower(btrim(p_opponent));
  if v_opp is null then raise exception 'opponent_not_found' using errcode = 'P0002'; end if;
  if v_opp = v_uid then raise exception 'opponent_invalid' using errcode = '22023'; end if;
  if exists (select 1 from public.duels d where d.status in ('pending', 'active', 'tiebreak') and d.expires_at > now() and d.tournament_match_id is null
             and ((d.challenger_id = v_uid and d.opponent_id = v_opp) or (d.challenger_id = v_opp and d.opponent_id = v_uid))) then
    raise exception 'duel_already_pending' using errcode = '55000';
  end if;
  if (select count(*) from public.duels where challenger_id = v_uid and status = 'pending' and expires_at > now())
     >= public._rule_int('duel_rules', 'max_pending') then
    raise exception 'too_many_duels' using errcode = '55000';
  end if;
  select array_agg(x) into v_ids from public._quiz_select_pool(v_uid, p_category_key, v_count) x;
  if coalesce(cardinality(v_ids), 0) < v_count then raise exception 'not_enough_questions' using errcode = 'P0002'; end if;
  insert into public.duels (challenger_id, opponent_id, request_id, category_key, question_ids, format, expires_at)
  values (v_uid, v_opp, p_request_id, p_category_key, v_ids, 'live',
          now() + make_interval(secs => public._rule_int('live_duel_rules', 'invite_seconds')))
  returning id into v_duel;
  return jsonb_build_object('duel', public._duel_json(v_duel, v_uid), 'attempt', null, 'resumed', false);
end $$;

-- L'adversaire accepte (0013). Direct : les deux parties sont créées ensemble et démarrent au
-- même instant, après le compte à rebours commun fixé par le serveur.
create or replace function public.duel_accept(p_duel_id uuid, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid := public._quiz_begin(v_uid, p_request_id);
  v_c   uuid;
  v_d   public.duels;
  v_cd  integer := public._rule_int('live_duel_rules', 'countdown_seconds');
begin
  if v_id is not null then
    return jsonb_build_object('duel', public._duel_json(p_duel_id, v_uid), 'attempt', public._quiz_attempt_json(v_id), 'resumed', true);
  end if;
  select * into v_d from public.duels where id = p_duel_id and opponent_id = v_uid and tournament_match_id is null for update;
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
  if v_d.format = 'live' then
    if not public._live_duels_enabled() then raise exception 'live_duels_disabled' using errcode = '55000'; end if;
    perform 1 from public.profiles where id = v_d.challenger_id for update;
    if exists (select 1 from public.quiz_attempts where player_id = v_d.challenger_id and status = 'in_progress') then
      raise exception 'opponent_busy' using errcode = '55000';
    end if;
    v_id := public._quiz_create_attempt(v_uid, 'duel', p_request_id, v_d.question_ids, 0, v_d.category_key, null, v_d.id);
    v_c := public._quiz_create_attempt(v_d.challenger_id, 'duel', v_d.request_id, v_d.question_ids, 0, v_d.category_key, null, v_d.id);
    update public.duels set status = 'active', accepted_at = now(), opponent_attempt = v_id, challenger_attempt = v_c,
      live_starts_at = now() + make_interval(secs => v_cd),
      live_ends_at = now() + make_interval(secs => v_cd + public._rule_int('live_duel_rules', 'max_duration_seconds')),
      expires_at = now() + make_interval(secs => v_cd + public._rule_int('live_duel_rules', 'max_duration_seconds'))
    where id = v_d.id;
  else
    v_id := public._quiz_create_attempt(v_uid, 'duel', p_request_id, v_d.question_ids, 0, v_d.category_key, null, v_d.id);
    update public.duels set status = 'active', accepted_at = now(), opponent_attempt = v_id where id = v_d.id;
  end if;
  perform public._notify(v_d.challenger_id, 'duel_update', jsonb_build_object('duel_id', v_d.id, 'state', 'accepted', 'format', v_d.format,
    'pseudonym', (select pseudonym from public.profiles where id = v_uid)));
  return jsonb_build_object('duel', public._duel_json(v_d.id, v_uid), 'attempt', public._quiz_attempt_json(v_id), 'resumed', false);
end $$;

create or replace function public.duel_decline(p_duel_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._me();
  v_d   public.duels;
begin
  update public.duels set status = 'declined', result = 'no_contest', resolved_at = now()
  where id = p_duel_id and opponent_id = v_uid and status = 'pending' and tournament_match_id is null returning * into v_d;
  if not found then raise exception 'duel_not_pending' using errcode = '55000'; end if;
  perform public._notify(v_d.challenger_id, 'duel_update', jsonb_build_object('duel_id', v_d.id, 'state', 'declined',
    'pseudonym', (select pseudonym from public.profiles where id = v_uid)));
  return public._duel_json(p_duel_id, v_uid);
end $$;

-- Joue la question de départage (une seule partie par joueur).
create function public.duel_tiebreak_start(p_duel_id uuid, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_id   uuid := public._quiz_begin(v_uid, p_request_id);
  v_d    public.duels;
  v_mine uuid;
begin
  if v_id is not null then
    return jsonb_build_object('duel', public._duel_json(p_duel_id, v_uid), 'attempt', public._quiz_attempt_json(v_id), 'resumed', true);
  end if;
  select * into v_d from public.duels where id = p_duel_id and v_uid in (challenger_id, opponent_id) for update;
  if not found then raise exception 'duel_not_found' using errcode = 'P0002'; end if;
  if v_d.status <> 'tiebreak' then raise exception 'duel_not_tiebreak' using errcode = '55000'; end if;
  if v_d.expires_at <= now() then
    perform public._duel_try_resolve(v_d.id);
    raise exception 'duel_expired' using errcode = '55000';
  end if;
  v_mine := case when v_d.challenger_id = v_uid then v_d.challenger_tb_attempt else v_d.opponent_tb_attempt end;
  if v_mine is not null then
    if (select status from public.quiz_attempts where id = v_mine) = 'in_progress' then
      return jsonb_build_object('duel', public._duel_json(v_d.id, v_uid), 'attempt', public._quiz_attempt_json(v_mine), 'resumed', true);
    end if;
    raise exception 'tiebreak_already_played' using errcode = '55000';
  end if;
  if exists (select 1 from public.quiz_attempts where player_id = v_uid and status = 'in_progress') then
    raise exception 'attempt_in_progress' using errcode = '55000';
  end if;
  if not exists (select 1 from public.questions where id = v_d.tiebreak_question_id and status = 'published') then
    raise exception 'not_enough_questions' using errcode = 'P0002';
  end if;
  v_id := public._quiz_create_attempt(v_uid, 'duel', p_request_id, array[v_d.tiebreak_question_id], 0, v_d.category_key, null, v_d.id);
  update public.quiz_attempts set is_tiebreak = true where id = v_id;
  if v_d.challenger_id = v_uid then
    update public.duels set challenger_tb_attempt = v_id where id = v_d.id;
  else
    update public.duels set opponent_tb_attempt = v_id where id = v_d.id;
  end if;
  return jsonb_build_object('duel', public._duel_json(v_d.id, v_uid), 'attempt', public._quiz_attempt_json(v_id), 'resumed', false);
end $$;

-- État en direct (sondé par le client) : compte à rebours, progression des deux joueurs.
create function public.duel_live_state(p_duel_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._me();
  v_d   public.duels;
begin
  select * into v_d from public.duels where id = p_duel_id and v_uid in (challenger_id, opponent_id);
  if not found then raise exception 'duel_not_found' using errcode = 'P0002'; end if;
  perform public._duel_try_resolve(p_duel_id);
  select * into v_d from public.duels where id = p_duel_id;
  return jsonb_build_object('duel', public._duel_json(p_duel_id, v_uid), 'server_now', now(),
    'progress', case when v_d.format = 'live' and v_d.status = 'active' then (
      select jsonb_build_object(
        'mine', (select jsonb_build_object('answered', a.answered_count, 'score', a.score, 'status', a.status) from public.quiz_attempts a
                 where a.id = case when v_d.challenger_id = v_uid then v_d.challenger_attempt else v_d.opponent_attempt end),
        'theirs', (select jsonb_build_object('answered', a.answered_count, 'score', a.score, 'status', a.status) from public.quiz_attempts a
                   where a.id = case when v_d.challenger_id = v_uid then v_d.opponent_attempt else v_d.challenger_attempt end))) end);
end $$;

create or replace function public.duel_list() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._me();
  v_d   uuid;
begin
  for v_d in select id from public.duels where v_uid in (challenger_id, opponent_id) and status in ('pending', 'active', 'tiebreak') loop
    perform public._duel_try_resolve(v_d);
  end loop;
  return jsonb_build_object('enabled', public._duels_enabled(), 'live_enabled', public._live_duels_enabled(), 'server_now', now(), 'duels', coalesce((
    select jsonb_agg(public._duel_json(d.id, v_uid) order by d.created_at desc)
    from (select id, created_at from public.duels where v_uid in (challenger_id, opponent_id) order by created_at desc limit 50) d), '[]'::jsonb));
end $$;

-- Statistiques de duels du joueur (hors matchs de tournoi).
create function public.duel_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid    uuid := public._me();
  v_streak integer := 0;
  v_best   integer := 0;
  v_run    integer := 0;
  r        record;
  v_first  boolean := true;
begin
  for r in select (result = 'challenger') = (challenger_id = v_uid) and result in ('challenger', 'opponent') as won
           from public.duels where v_uid in (challenger_id, opponent_id) and status = 'completed' and tournament_match_id is null
           order by resolved_at loop
    v_run := case when r.won then v_run + 1 else 0 end;
    v_best := greatest(v_best, v_run);
  end loop;
  for r in select (result = 'challenger') = (challenger_id = v_uid) and result in ('challenger', 'opponent') as won
           from public.duels where v_uid in (challenger_id, opponent_id) and status = 'completed' and tournament_match_id is null
           order by resolved_at desc loop
    exit when not r.won;
    v_streak := v_streak + 1;
  end loop;
  return (select jsonb_build_object(
    'played', count(*) filter (where status = 'completed' and result <> 'no_contest'),
    'won', count(*) filter (where status = 'completed' and result in ('challenger', 'opponent') and (result = 'challenger') = (challenger_id = v_uid)),
    'lost', count(*) filter (where status = 'completed' and result in ('challenger', 'opponent') and (result = 'challenger') <> (challenger_id = v_uid)),
    'draws', count(*) filter (where status = 'completed' and result = 'draw'),
    'live', count(*) filter (where status = 'completed' and format = 'live'),
    'tiebreaks', count(*) filter (where decided_by = 'tiebreak'),
    'forfeits_won', count(*) filter (where decided_by = 'forfeit' and (result = 'challenger') = (challenger_id = v_uid)),
    'current_streak', v_streak, 'best_streak', v_best)
    from public.duels where v_uid in (challenger_id, opponent_id) and tournament_match_id is null);
end $$;

create or replace function public.quiz_modes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'daily_challenge', public._rule_int('daily_challenge_rules', 'question_count') is not null and public._calendar_tz() is not null,
    'category', public._rule_int('category_quiz_rules', 'question_count') is not null,
    'duel', public._duels_enabled(),
    'live_duel', public._live_duels_enabled())
$$;

-- ---------------------------------------------------------------------------
-- Ligues et saisons
-- ---------------------------------------------------------------------------
create function public._league_maintenance() returns integer[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_raw jsonb := (select value -> 'maintenance_points' from public.app_settings where key = 'league_rules');
  v_arr integer[];
begin
  if v_raw is null or jsonb_typeof(v_raw) <> 'array' or jsonb_array_length(v_raw) <> 6 then return '{}'; end if;
  select array_agg(x::integer order by n) into v_arr from jsonb_array_elements_text(v_raw) with ordinality e(x, n);
  if v_arr[1] < 0 or exists (select 1 from generate_series(2, 6) i where v_arr[i] < v_arr[i - 1]) then return '{}'; end if;
  return v_arr;
exception when others then
  return '{}';
end $$;

-- Ligue détenue : Bronze pour tout nouveau joueur.
create function public._player_league(p_player uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select league from public.player_leagues where player_id = p_player), 'bronze')
$$;

-- Mouvement de fin de saison pour une ligue et un total de points.
create function public._league_move(p_league text, p_points bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_l   text[] := array['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend'];
  v_i   integer := array_position(array['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend'], p_league);
  v_t   integer[] := public._league_thresholds();
  v_m   integer[] := public._league_maintenance();
begin
  if cardinality(v_t) = 6 and v_i < 6 and p_points >= v_t[v_i + 1] then return 'promoted'; end if;
  if cardinality(v_m) = 6 and v_i > 1 and p_points < v_m[v_i] then return 'relegated'; end if;
  return 'maintained';
end $$;

-- Clôture d'une saison (0015) : résultats figés avec la ligue JOUÉE, mouvements (une ligue au
-- plus par saison), récompenses selon la ligue jouée, notifications. Une seule fois.
create or replace function public._season_close(p_number integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_s   public.seasons;
  r     record;
  v_rw  jsonb := coalesce((select value -> 'league_rewards' from public.app_settings where key = 'season_rules'), '{}');
  v_l   text[] := array['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend'];
  v_mv  text;
  v_new text;
begin
  select * into v_s from public.seasons where number = p_number for update;
  if v_s.closed_at is not null then return; end if;
  insert into public.season_results (season_number, player_id, region_code, points, national_rank, regional_rank, league)
  select p_number, p.player_id, pr.region_code, p.points,
         rank() over (order by p.points desc),
         rank() over (partition by pr.region_code order by p.points desc),
         public._player_league(p.player_id)
  from public._points(v_s.starts_at, v_s.ends_at, null) p join public.profiles pr on pr.id = p.player_id
  on conflict do nothing;
  for r in select x.player_id, coalesce(sr.points, 0) as points, public._player_league(x.player_id) as league
           from (select player_id from public.season_results where season_number = p_number
                 union select player_id from public.player_leagues) x
           left join public.season_results sr on sr.season_number = p_number and sr.player_id = x.player_id loop
    v_mv := public._league_move(r.league, r.points);
    v_new := v_l[array_position(v_l, r.league) + case v_mv when 'promoted' then 1 when 'relegated' then -1 else 0 end];
    insert into public.league_movements (season_number, player_id, from_league, to_league, movement, points)
    values (p_number, r.player_id, r.league, v_new, v_mv, r.points) on conflict do nothing;
    if found then
      insert into public.player_leagues as pl (player_id, league, since_season, updated_at)
      values (r.player_id, v_new, p_number + 1, now())
      on conflict (player_id) do update set
        since_season = case when pl.league = excluded.league then pl.since_season else excluded.since_season end,
        league = excluded.league, updated_at = now();
      if v_mv <> 'maintained' then
        perform public._notify(r.player_id, 'league_changed', jsonb_build_object('season', p_number, 'from', r.league, 'to', v_new, 'movement', v_mv));
      end if;
    end if;
  end loop;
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

create function public._season_theme_json(p_number integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('theme', t.theme, 'category_key', t.category_key,
                            'name', jsonb_build_object('fr', t.name_fr, 'en', t.name_en),
                            'description', jsonb_build_object('fr', t.description_fr, 'en', t.description_en))
  from public.season_themes t where t.season_number = p_number
$$;

create or replace function public.season_status() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me     uuid := public._me();
  v_s      public.seasons := public._season_current();
  v_t      integer[] := public._league_thresholds();
  v_m      integer[] := public._league_maintenance();
  v_l      text[] := array['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend'];
  v_league text := public._player_league(v_me);
  v_i      integer;
  v_pts    bigint;
  v_rank   bigint;
  v_prev   jsonb;
begin
  v_i := array_position(v_l, v_league);
  if v_s.number is null then
    return jsonb_build_object('enabled', false, 'starts_at', public._season_start(), 'length_days', public._season_length(), 'league', v_league);
  end if;
  select points, r into v_pts, v_rank from (
    select player_id, points, rank() over (order by points desc) r from public._points(v_s.starts_at, v_s.ends_at, null)) x
  where player_id = v_me;
  select jsonb_build_object('number', r.season_number, 'points', r.points, 'national_rank', r.national_rank,
                            'regional_rank', r.regional_rank, 'league', r.league,
                            'movement', m.movement, 'to_league', m.to_league) into v_prev
  from public.season_results r left join public.league_movements m on m.season_number = r.season_number and m.player_id = r.player_id
  where r.player_id = v_me and r.season_number = v_s.number - 1;
  return jsonb_build_object(
    'enabled', true, 'number', v_s.number, 'starts_at', v_s.starts_at, 'ends_at', v_s.ends_at, 'server_now', now(),
    'length_days', public._season_length(),
    'points', coalesce(v_pts, 0), 'rank', v_rank, 'league', v_league,
    'promotion_points', case when cardinality(v_t) = 6 and v_i < 6 then v_t[v_i + 1] end,
    'maintenance_points', case when cardinality(v_m) = 6 and v_i > 1 then v_m[v_i] end,
    'projection', public._league_move(v_league, coalesce(v_pts, 0)),
    'movements_enabled', jsonb_build_object('promotion', cardinality(v_t) = 6, 'relegation', cardinality(v_m) = 6),
    'leagues', (select jsonb_agg(jsonb_build_object('key', k,
                  'min_points', case when cardinality(v_t) = 6 then v_t[i] end,
                  'maintenance', case when cardinality(v_m) = 6 and i > 1 then v_m[i] end,
                  'reward', (select value -> 'league_rewards' -> k from public.app_settings where key = 'season_rules')) order by i)
                from unnest(v_l) with ordinality l(k, i)),
    'theme', public._season_theme_json(v_s.number),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'name', jsonb_build_object('fr', t.name_fr, 'en', t.name_en),
                                                            'starts_at', t.starts_at, 'ends_at', t.ends_at, 'state', public._tournament_state(t))
                                         order by t.starts_at)
                        from public.tournaments t
                        where t.is_published and t.starts_at < v_s.ends_at and t.ends_at > v_s.starts_at), '[]'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('season', m.season_number, 'from', m.from_league, 'to', m.to_league,
                                                             'movement', m.movement, 'points', m.points) order by m.season_number desc)
                         from (select * from public.league_movements where player_id = v_me order by season_number desc limit 12) m), '[]'),
    'previous', v_prev);
end $$;

-- Archives : saisons terminées, thème, podium, et résultat du joueur.
create function public.season_archive(p_number integer default null, p_limit integer default 50) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  perform public._season_current();
  if p_number is null then
    return jsonb_build_object('seasons', coalesce((
      select jsonb_agg(jsonb_build_object('number', s.number, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
        'theme', public._season_theme_json(s.number),
        'players', (select count(*) from public.season_results r where r.season_number = s.number),
        'champion', (select jsonb_build_object('pseudonym', p.pseudonym, 'region_code', r.region_code, 'points', r.points)
                     from public.season_results r join public.profiles p on p.id = r.player_id
                     where r.season_number = s.number and r.national_rank = 1 order by p.pseudonym limit 1),
        'mine', (select jsonb_build_object('points', r.points, 'national_rank', r.national_rank, 'regional_rank', r.regional_rank,
                                           'league', r.league, 'movement', m.movement, 'to_league', m.to_league)
                 from public.season_results r left join public.league_movements m on m.season_number = r.season_number and m.player_id = r.player_id
                 where r.season_number = s.number and r.player_id = v_me)) order by s.number desc)
      from public.seasons s where s.closed_at is not null), '[]'));
  end if;
  if not exists (select 1 from public.seasons where number = p_number and closed_at is not null) then
    raise exception 'season_not_found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('number', p_number, 'theme', public._season_theme_json(p_number),
    'entries', coalesce((select jsonb_agg(jsonb_build_object('rank', r.national_rank, 'pseudonym', p.pseudonym, 'region_code', r.region_code,
                                                             'points', r.points, 'league', r.league, 'me', r.player_id = v_me)
                                          order by r.national_rank, p.pseudonym)
                         from (select * from public.season_results where season_number = p_number
                               order by national_rank limit least(greatest(coalesce(p_limit, 50), 1), 200)) r
                         join public.profiles p on p.id = r.player_id), '[]'));
end $$;

-- ---------------------------------------------------------------------------
-- Classements : ligue, progression, régions
-- ---------------------------------------------------------------------------
create or replace function public.leaderboard(p_period text, p_scope text, p_region text default null, p_category text default null, p_limit integer default 50)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me     uuid := public._me();
  v_from   timestamptz;
  v_to     timestamptz;
  v_pfrom  timestamptz;
  v_pto    timestamptz;
  v_key    text;
  v_region text;
  v_league text;
  v_s      public.seasons;
  v_res    jsonb;
  v_mine   jsonb;
  v_total  bigint;
  v_prev   bigint;
begin
  if p_scope not in ('national', 'regional', 'league') or p_period not in ('weekly', 'season', 'all_time') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if p_category is not null and not exists (select 1 from public.quiz_categories where key = p_category) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if p_period = 'weekly' then
    select period_key, starts_at, ends_at into v_key, v_from, v_to from public._period('weekly');
    v_pfrom := v_from - interval '7 days'; v_pto := v_from;
  elsif p_period = 'season' then
    v_s := public._season_current();
    if v_s.number is null then raise exception 'seasons_disabled' using errcode = '55000'; end if;
    v_key := 'S' || v_s.number; v_from := v_s.starts_at; v_to := v_s.ends_at;
    v_pfrom := v_s.starts_at - (v_s.ends_at - v_s.starts_at); v_pto := v_s.starts_at;
  else
    v_key := 'all';
  end if;
  v_region := case when p_scope = 'regional' then coalesce(p_region, (select region_code from public.profiles where id = v_me)) end;
  if v_region is not null and not exists (select 1 from public.regions where code = v_region) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  v_league := case when p_scope = 'league' then public._player_league(v_me) end;

  with ranked as (
    select pr.id, pr.pseudonym, pr.region_code, p.points,
           rank() over (order by p.points desc) as r
    from public._points(v_from, v_to, p_category) p
    join public.profiles pr on pr.id = p.player_id
    left join public.player_leagues pl on pl.player_id = pr.id
    where (v_region is null or pr.region_code = v_region)
      and (v_league is null or coalesce(pl.league, 'bronze') = v_league)
      and not public._blocked_between(pr.id, v_me))
  select coalesce((select jsonb_agg(jsonb_build_object('rank', r, 'pseudonym', pseudonym, 'region_code', region_code,
                                                       'points', points, 'me', id = v_me) order by r, pseudonym)
                   from (select * from ranked order by r, pseudonym limit least(greatest(coalesce(p_limit, 50), 1), 100)) t), '[]'),
         (select jsonb_build_object('rank', r, 'points', points) from ranked where id = v_me),
         (select count(*) from ranked)
    into v_res, v_mine, v_total;

  if v_mine is not null and v_pto is not null then
    select x.r into v_prev from (
      select p.player_id, rank() over (order by p.points desc) as r
      from public._points(v_pfrom, v_pto, p_category) p
      join public.profiles pr on pr.id = p.player_id
      left join public.player_leagues pl on pl.player_id = pr.id
      where (v_region is null or pr.region_code = v_region)
        and (v_league is null or coalesce(pl.league, 'bronze') = v_league)
        and not public._blocked_between(pr.id, v_me)) x
    where x.player_id = v_me;
    v_mine := v_mine || jsonb_build_object('previous_rank', v_prev);
  end if;

  return jsonb_build_object('period', p_period, 'period_key', v_key, 'starts_at', v_from, 'ends_at', v_to,
                            'scope', p_scope, 'region_code', v_region, 'league', v_league, 'category_key', p_category,
                            'total', v_total, 'entries', v_res, 'me', v_mine, 'server_now', now());
end $$;

-- Classement COLLECTIF des 10 régions (règle documentée dans regional_ranking_rules) :
--   score de la région = moyenne des points de ses N meilleurs joueurs sur la période,
--   N identique pour toutes les régions → une région plus peuplée n'est pas avantagée, et la
--   moyenne porte sur les joueurs actifs (au plus N) → une région moins peuplée n'est pas
--   pénalisée. Moins de min_players joueurs actifs : région affichée sans rang.
create function public.region_leaderboard(p_period text, p_category text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me   uuid := public._me();
  v_top  integer := public._rule_int('regional_ranking_rules', 'top_n');
  v_min  integer := coalesce(public._rule_int('regional_ranking_rules', 'min_players'), 1);
  v_from timestamptz;
  v_to   timestamptz;
  v_key  text;
  v_s    public.seasons;
begin
  if p_period not in ('weekly', 'season', 'all_time') then raise exception 'invalid_request' using errcode = '22023'; end if;
  if p_category is not null and not exists (select 1 from public.quiz_categories where key = p_category) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if v_top is null then return jsonb_build_object('enabled', false, 'period', p_period); end if;
  if p_period = 'weekly' then
    select period_key, starts_at, ends_at into v_key, v_from, v_to from public._period('weekly');
  elsif p_period = 'season' then
    v_s := public._season_current();
    if v_s.number is null then raise exception 'seasons_disabled' using errcode = '55000'; end if;
    v_key := 'S' || v_s.number; v_from := v_s.starts_at; v_to := v_s.ends_at;
  else
    v_key := 'all';
  end if;
  return jsonb_build_object(
    'enabled', true, 'period', p_period, 'period_key', v_key, 'starts_at', v_from, 'ends_at', v_to, 'category_key', p_category,
    'top_n', v_top, 'min_players', v_min, 'my_region', (select region_code from public.profiles where id = v_me), 'server_now', now(),
    'regions', (
      select jsonb_agg(jsonb_build_object('rank', rk, 'region_code', code, 'players', players, 'counted', counted,
                                          'points', pts, 'score', score, 'eligible', players >= v_min, 'best', best) order by ord)
      from (
        select rg.code, coalesce(x.players, 0) as players, coalesce(x.counted, 0) as counted, coalesce(x.pts, 0) as pts,
               coalesce(x.score, 0) as score, x.best,
               case when coalesce(x.players, 0) >= v_min and coalesce(x.players, 0) > 0
                    then rank() over (partition by coalesce(x.players, 0) >= v_min and coalesce(x.players, 0) > 0 order by coalesce(x.score, 0) desc) end as rk,
               row_number() over (order by (coalesce(x.players, 0) >= v_min and coalesce(x.players, 0) > 0) desc, coalesce(x.score, 0) desc, rg.code) as ord
        from public.regions rg
        left join (
          select y.region_code, count(*) as players, count(*) filter (where y.rn <= v_top) as counted,
                 sum(y.points) filter (where y.rn <= v_top) as pts,
                 round(avg(y.points) filter (where y.rn <= v_top))::bigint as score,
                 (array_agg(y.pseudonym order by y.points desc, y.pseudonym))[1] as best
          from (select pr.region_code, pr.pseudonym, p.points,
                       row_number() over (partition by pr.region_code order by p.points desc, pr.pseudonym) as rn
                from public._points(v_from, v_to, p_category) p join public.profiles pr on pr.id = p.player_id) y
          group by y.region_code) x on x.region_code = rg.code) z));
end $$;

-- ---------------------------------------------------------------------------
-- Tournois : phase finale à élimination directe
-- ---------------------------------------------------------------------------
create or replace function public._tournament_state(t public.tournaments) returns text
language sql stable set search_path = '' as $$
  select case when not t.is_published then 'draft'
              when t.closed_at is not null then 'closed'
              when now() < t.starts_at then 'upcoming'
              when now() < t.ends_at then 'open'
              when t.format = 'knockout' and t.bracket_started_at is not null then 'knockout'
              else 'finished' end
$$;

-- Format figé dès le premier départ ; dates du tableau écrites par le serveur seulement.
create function public._tournaments_check_format() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_setting('jcc.tournament_internal', true) = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    new.bracket_started_at := null;
    return new;
  end if;
  if old.question_ids is not null and (new.format <> old.format or new.bracket_size is distinct from old.bracket_size) then
    raise exception 'tournament_started' using errcode = '55000';
  end if;
  new.bracket_started_at := old.bracket_started_at;
  return new;
end $$;
create trigger tournaments_check_format before insert or update on public.tournaments
  for each row execute function public._tournaments_check_format();

-- Classement final : tableau d'abord (champion 1, finaliste 2, demi-finalistes 3, quarts 5…),
-- puis les autres participants selon la qualification. Joueur encore en lice : rang null.
create function public._tournament_final_ranking(p_id uuid)
returns table (player_id uuid, region_code text, score integer, correct integer, duration_ms bigint, rank bigint, round_reached integer)
language sql stable security definer set search_path = '' as $$
  with m as (select * from public.tournament_matches where tournament_id = p_id),
  info as (select (count(*) filter (where round = 1) * 2)::integer as size from m),
  full_ as (select size, case when size > 0 then round(ln(size) / ln(2))::integer else 0 end as rounds from info),
  pl as (select z.pid, max(z.round)::integer as last_round,
                bool_or(z.winner_id is not null and z.winner_id <> z.pid) as lost,
                bool_or(z.winner_id = z.pid and z.round = (select rounds from full_)) as champ
         from (select player_a as pid, round, winner_id from m union all select player_b, round, winner_id from m) z
         where z.pid is not null group by z.pid),
  q as (select * from public._tournament_ranking(p_id))
  select q.player_id, q.region_code, q.score, q.correct, q.duration_ms,
         case when pl.pid is null then (select size from full_) + rank() over (partition by pl.pid is null order by q.rank)
              when pl.champ then 1::bigint
              when pl.lost then (power(2, (select rounds from full_) - pl.last_round))::bigint + 1
              end,
         case when pl.pid is null then 0 when pl.champ then pl.last_round + 1 else pl.last_round end
  from q left join pl on pl.pid = q.player_id
$$;

create function public._tournament_bracket_done(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.tournament_matches where tournament_id = p_id)
      or exists (select 1 from public.tournament_matches m
                 where m.tournament_id = p_id and m.winner_id is not null
                   and m.round = round(ln((select count(*) * 2 from public.tournament_matches where tournament_id = p_id and round = 1)) / ln(2)))
$$;

-- Crée un match (duel asynchrone attribué) ; questions identiques pour tous les matchs d'un tour.
create function public._tournament_match_create(p_t public.tournaments, p_round integer, p_slot integer,
                                                p_a uuid, p_b uuid, p_seed_a integer, p_seed_b integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_m   uuid;
  v_ids uuid[];
  v_dl  timestamptz := now() + make_interval(hours => p_t.round_hours);
  v_d   uuid;
begin
  insert into public.tournament_matches (tournament_id, round, slot, player_a, player_b, seed_a, seed_b, deadline)
  values (p_t.id, p_round, p_slot, p_a, p_b, p_seed_a, p_seed_b, v_dl)
  on conflict (tournament_id, round, slot) do nothing returning id into v_m;
  if v_m is null then return; end if;
  if p_b is null then
    update public.tournament_matches set winner_id = p_a where id = v_m;
    return;
  end if;
  select array_agg(id order by k) into v_ids from (
    select q.id, md5(p_t.id::text || ':' || p_round || ':' || q.id::text) as k from public.questions q
    where q.status = 'published' and (p_t.category_key is null or q.category_key = p_t.category_key or q.subcategory_key = p_t.category_key)
      and not (q.id = any (coalesce(p_t.question_ids, '{}')))
    order by 2 limit p_t.question_count) s;
  if coalesce(cardinality(v_ids), 0) < p_t.question_count then
    select array_agg(id order by k) into v_ids from (
      select q.id, md5(p_t.id::text || ':' || p_round || ':' || q.id::text) as k from public.questions q
      where q.status = 'published' and (p_t.category_key is null or q.category_key = p_t.category_key or q.subcategory_key = p_t.category_key)
      order by 2 limit p_t.question_count) s;
  end if;
  if coalesce(cardinality(v_ids), 0) < p_t.question_count then
    -- Aucune question disponible : le mieux classé passe (décision par défaut, tracée).
    update public.tournament_matches set winner_id = p_a where id = v_m;
    return;
  end if;
  insert into public.duels (challenger_id, opponent_id, request_id, status, category_key, question_ids, format,
                            expires_at, accepted_at, tournament_match_id)
  values (p_a, p_b, gen_random_uuid(), 'active', p_t.category_key, v_ids, 'async', v_dl, now(), v_m)
  returning id into v_d;
  update public.tournament_matches set duel_id = v_d where id = v_m;
end $$;

-- Ouvre le tableau après la qualification : les meilleurs qualifiés (puissance de 2, au plus
-- bracket_size), têtes de série dans l'ordre classique (1 et 2 ne se croisent qu'en finale).
create function public._tournament_bracket_start(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t       public.tournaments;
  v_n     integer;
  v_size  integer := 1;
  v_order integer[] := array[1];
  v_ids   uuid[];
  k       integer;
begin
  select * into t from public.tournaments where id = p_id;
  if t.bracket_started_at is not null or t.format <> 'knockout' then return; end if;
  select array_agg(player_id order by rank, score desc, correct desc, duration_ms, player_id) into v_ids
  from public._tournament_ranking(p_id);
  v_n := coalesce(cardinality(v_ids), 0);
  while v_size * 2 <= least(v_n, t.bracket_size) loop v_size := v_size * 2; end loop;
  perform set_config('jcc.tournament_internal', 'on', true);
  update public.tournaments set bracket_started_at = now() where id = p_id;
  perform set_config('jcc.tournament_internal', 'off', true);
  if v_size < 2 then return; end if;
  while cardinality(v_order) < v_size loop
    select array_agg(x order by i, j) into v_order
    from unnest(v_order) with ordinality o(s, i)
    cross join lateral (values (1, s), (2, 2 * cardinality(v_order) + 1 - s)) v(j, x);
  end loop;
  select * into t from public.tournaments where id = p_id;
  for k in 1 .. v_size / 2 loop
    perform public._tournament_match_create(t, 1, k, v_ids[v_order[2 * k - 1]], v_ids[v_order[2 * k]], v_order[2 * k - 1], v_order[2 * k]);
  end loop;
  perform public._tournament_advance(p_id);
end $$;

-- Tour suivant quand tous les matchs du tour sont décidés.
create function public._tournament_advance(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t   public.tournaments;
  v_r integer;
  v_n integer;
  r   record;
begin
  perform pg_advisory_xact_lock(hashtext('tournament_bracket:' || p_id));
  loop
    select max(round) into v_r from public.tournament_matches where tournament_id = p_id;
    if v_r is null then return; end if;
    if exists (select 1 from public.tournament_matches where tournament_id = p_id and round = v_r and winner_id is null) then return; end if;
    select count(*) into v_n from public.tournament_matches where tournament_id = p_id and round = v_r;
    if v_n <= 1 then return; end if;
    select * into t from public.tournaments where id = p_id;
    for r in select a.slot, a.winner_id as wa, b.winner_id as wb,
                    case when a.winner_id = a.player_a then a.seed_a else a.seed_b end as sa,
                    case when b.winner_id = b.player_a then b.seed_a else b.seed_b end as sb
             from public.tournament_matches a
             join public.tournament_matches b on b.tournament_id = a.tournament_id and b.round = a.round and b.slot = a.slot + 1
             where a.tournament_id = p_id and a.round = v_r and a.slot % 2 = 1 order by a.slot loop
      if r.sa <= r.sb then
        perform public._tournament_match_create(t, v_r + 1, (r.slot + 1) / 2, r.wa, r.wb, r.sa, r.sb);
      else
        perform public._tournament_match_create(t, v_r + 1, (r.slot + 1) / 2, r.wb, r.wa, r.sb, r.sa);
      end if;
    end loop;
  end loop;
end $$;

-- Admissibilité (0015) : la qualification à la Coupe lit le classement FINAL des tournois sources.
create or replace function public._tournament_eligible(t public.tournaments, p_player uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case t.kind
    when 'regional_championship' then (select region_code from public.profiles where id = p_player) = t.region_code
    when 'cup' then exists (
      select 1 from unnest(t.qualifier_ids) q(id)
      join public.tournaments src on src.id = q.id and src.closed_at is not null
      cross join lateral public._tournament_final_ranking(src.id) r
      where r.player_id = p_player and r.rank <= t.qualifiers_per_tournament)
    else true end
$$;

-- Clôture (0015) : qualification terminée → tableau (format à élimination) ; récompenses par
-- rang du classement final ; trophée du champion ; titre de champion de la Coupe.
create or replace function public._tournament_close(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t     public.tournaments;
  r     record;
  e     jsonb;
  v_att uuid;
  v_d   uuid;
begin
  select * into t from public.tournaments where id = p_id for update;
  if t.closed_at is not null or now() < t.ends_at or not t.is_published then return; end if;
  for v_att in select id from public.quiz_attempts where tournament_id = p_id and mode = 'tournament' and status = 'in_progress' loop
    perform public._quiz_expire_if_stale(v_att);
  end loop;
  if exists (select 1 from public.quiz_attempts where tournament_id = p_id and mode = 'tournament' and status = 'in_progress') then return; end if;
  if t.format = 'knockout' then
    if t.bracket_started_at is null then perform public._tournament_bracket_start(p_id); end if;
    for v_d in select m.duel_id from public.tournament_matches m join public.duels d on d.id = m.duel_id
               where m.tournament_id = p_id and m.winner_id is null and d.status in ('active', 'tiebreak') loop
      perform public._duel_try_resolve(v_d);
    end loop;
    perform public._tournament_advance(p_id);
    if not public._tournament_bracket_done(p_id) then return; end if;
  end if;
  for r in select * from public._tournament_final_ranking(p_id) where rank is not null loop
    e := null;
    select x into e from jsonb_array_elements(t.rewards) x
    where r.rank between (x ->> 'rank_from')::integer and (x ->> 'rank_to')::integer limit 1;
    if e is not null then
      perform public._grant(r.player_id, coalesce((e ->> 'xp')::integer, 0), coalesce((e ->> 'coins')::integer, 0), e -> 'items',
                            'tournament_reward', 'tournament', p_id::text, 'tournament:' || p_id || ':' || r.player_id);
    end if;
    if r.rank = 1 then
      if t.champion_badge is not null then
        perform public._grant_reward(r.player_id, jsonb_build_object('badge', t.champion_badge), 'tournament_reward', 'tournament', p_id::text,
                                     'tournament_champion:' || p_id || ':' || r.player_id);
      end if;
      if t.kind = 'cup' then
        perform public._title_award(r.player_id, 'cup_champion', 'tournament', p_id::text);
      end if;
    end if;
  end loop;
  perform set_config('jcc.tournament_internal', 'on', true);
  update public.tournaments set closed_at = now() where id = p_id;
  perform set_config('jcc.tournament_internal', 'off', true);
end $$;

create or replace function public._tournament_json(p_id uuid, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id, 'kind', t.kind, 'format', t.format, 'name', jsonb_build_object('fr', t.name_fr, 'en', t.name_en),
    'description', jsonb_build_object('fr', t.description_fr, 'en', t.description_en),
    'region_code', t.region_code, 'category_key', t.category_key, 'question_count', t.question_count,
    'starts_at', t.starts_at, 'ends_at', t.ends_at, 'max_participants', t.max_participants,
    'region_top_n', t.region_top_n, 'qualifiers_per_tournament', t.qualifiers_per_tournament,
    'bracket_size', t.bracket_size, 'round_hours', t.round_hours, 'edition', t.edition,
    'champion_badge', (select jsonb_build_object('key', b.key, 'kind', b.kind, 'name', jsonb_build_object('fr', b.name_fr, 'en', b.name_en))
                       from public.badges b where b.key = t.champion_badge and b.is_active),
    'rewards', t.rewards, 'state', public._tournament_state(t),
    'participants', (select count(*) from public.tournament_entries e where e.tournament_id = t.id),
    'joined', exists (select 1 from public.tournament_entries e where e.tournament_id = t.id and e.player_id = p_me),
    'eligible', public._tournament_eligible(t, p_me),
    'attempt', (select public._quiz_attempt_json(a.id) from public.quiz_attempts a where a.tournament_id = t.id and a.player_id = p_me and a.mode = 'tournament'),
    'my_rank', (select r.rank from public._tournament_final_ranking(t.id) r where r.player_id = p_me),
    'in_bracket', exists (select 1 from public.tournament_matches m where m.tournament_id = t.id and p_me in (m.player_a, m.player_b)),
    'eliminated', exists (select 1 from public.tournament_matches m where m.tournament_id = t.id and p_me in (m.player_a, m.player_b)
                          and m.winner_id is not null and m.winner_id <> p_me),
    'my_match', (select jsonb_build_object('id', m.id, 'round', m.round, 'deadline', m.deadline, 'duel_id', m.duel_id, 'duel_status', d.status,
                                           'opponent', (select pseudonym from public.profiles where id = case when m.player_a = p_me then m.player_b else m.player_a end),
                                           'attempt', (select public._quiz_attempt_json(a.id) from public.quiz_attempts a
                                                       where a.id = case when m.player_a = p_me then d.challenger_attempt else d.opponent_attempt end))
                 from public.tournament_matches m left join public.duels d on d.id = m.duel_id
                 where m.tournament_id = t.id and p_me in (m.player_a, m.player_b) and m.winner_id is null
                 order by m.round desc limit 1))
  from public.tournaments t where t.id = p_id
$$;

-- Joue son match de tableau (une partie ; mêmes questions que l'adversaire).
create function public.tournament_match_play(p_match_id uuid, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_id   uuid := public._quiz_begin(v_uid, p_request_id);
  v_m    public.tournament_matches;
  v_d    public.duels;
  v_mine uuid;
begin
  if v_id is not null then
    return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', true, 'lives', public._lives_json(public._lives_settle(v_uid)));
  end if;
  select * into v_m from public.tournament_matches where id = p_match_id and v_uid in (player_a, player_b);
  if not found or v_m.duel_id is null then raise exception 'match_not_found' using errcode = 'P0002'; end if;
  select * into v_d from public.duels where id = v_m.duel_id for update;
  if v_d.status <> 'active' or now() > v_d.expires_at then
    perform public._duel_try_resolve(v_d.id);
    raise exception 'match_closed' using errcode = '55000';
  end if;
  v_mine := case when v_d.challenger_id = v_uid then v_d.challenger_attempt else v_d.opponent_attempt end;
  if v_mine is not null then
    if (select status from public.quiz_attempts where id = v_mine) = 'in_progress' then
      return jsonb_build_object('attempt', public._quiz_attempt_json(v_mine), 'resumed', true, 'lives', public._lives_json(public._lives_settle(v_uid)));
    end if;
    raise exception 'match_already_played' using errcode = '55000';
  end if;
  if exists (select 1 from public.quiz_attempts where player_id = v_uid and status = 'in_progress') then
    raise exception 'attempt_in_progress' using errcode = '55000';
  end if;
  if exists (select 1 from unnest(v_d.question_ids) x where not exists (select 1 from public.questions q where q.id = x and q.status = 'published')) then
    raise exception 'not_enough_questions' using errcode = 'P0002';
  end if;
  v_id := public._quiz_create_attempt(v_uid, 'duel', p_request_id, v_d.question_ids, 0, v_d.category_key, null, v_d.id);
  update public.quiz_attempts set tournament_id = v_m.tournament_id where id = v_id;
  if v_d.challenger_id = v_uid then
    update public.duels set challenger_attempt = v_id where id = v_d.id;
  else
    update public.duels set opponent_attempt = v_id where id = v_d.id;
  end if;
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_id), 'resumed', false, 'lives', public._lives_json(public._lives_settle(v_uid)));
end $$;

create or replace function public.tournament_standings(p_id uuid, p_limit integer default 50) returns jsonb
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
                                                              'score', r.score, 'correct', r.correct, 'duration_ms', r.duration_ms,
                                                              'round_reached', r.round_reached, 'me', r.player_id = v_me)
                                          order by r.rank nulls first, r.round_reached desc, p.pseudonym)
                         from (select * from public._tournament_final_ranking(p_id) order by rank nulls first, round_reached desc
                               limit least(greatest(coalesce(p_limit, 50), 1), 200)) r
                         join public.profiles p on p.id = r.player_id), '[]'),
    'qualification', case when t.format = 'knockout' then coalesce((
      select jsonb_agg(jsonb_build_object('rank', r.rank, 'pseudonym', p.pseudonym, 'region_code', r.region_code, 'score', r.score,
                                          'correct', r.correct, 'me', r.player_id = v_me) order by r.rank, p.pseudonym)
      from (select * from public._tournament_ranking(p_id) order by rank limit least(greatest(coalesce(p_limit, 50), 1), 200)) r
      join public.profiles p on p.id = r.player_id), '[]') end,
    'rounds', (select round(ln(count(*) * 2) / ln(2))::integer from public.tournament_matches where tournament_id = p_id and round = 1 having count(*) > 0),
    'matches', case when t.format = 'knockout' then coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'round', m.round, 'slot', m.slot, 'deadline', m.deadline,
               'a', (select pseudonym from public.profiles where id = m.player_a), 'b', (select pseudonym from public.profiles where id = m.player_b),
               'seed_a', m.seed_a, 'seed_b', m.seed_b,
               'winner', (select pseudonym from public.profiles where id = m.winner_id),
               'status', d.status, 'decided_by', d.decided_by,
               'score_a', case when d.status = 'completed' then (select score from public.quiz_attempts where id = d.challenger_attempt) end,
               'score_b', case when d.status = 'completed' then (select score from public.quiz_attempts where id = d.opponent_attempt) end,
               'me', v_me in (m.player_a, m.player_b)) order by m.round, m.slot)
      from public.tournament_matches m left join public.duels d on d.id = m.duel_id where m.tournament_id = p_id), '[]') end,
    'regions', case when t.kind = 'interregional' then coalesce((
      select jsonb_agg(jsonb_build_object('rank', rk, 'region_code', region_code, 'points', pts, 'players', n) order by rk)
      from (select region_code, sum(score) filter (where rn <= t.region_top_n) pts, count(*) n,
                   rank() over (order by sum(score) filter (where rn <= t.region_top_n) desc) rk
            from (select r.*, row_number() over (partition by r.region_code order by r.score desc) rn from public._tournament_ranking(p_id) r) x
            group by region_code) y), '[]') end);
end $$;

-- ---------------------------------------------------------------------------
-- Titres honorifiques (critères vérifiables, attribution automatique par le serveur)
-- ---------------------------------------------------------------------------
create function public._title_award(p_player uuid, p_key text, p_source_type text, p_source_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.player_titles (player_id, title_key, source_type, source_id)
  values (p_player, p_key, p_source_type, p_source_id) on conflict do nothing;
  if found then
    perform public._notify(p_player, 'title_earned', (select jsonb_build_object('title', h.key, 'name', jsonb_build_object('fr', h.name_fr, 'en', h.name_en))
                                                      from public.honorary_titles h where h.key = p_key));
  end if;
end $$;

-- Réglage numérique d'un titre : nombre ≥ 0, sinon null (critère non défini).
create function public._title_rule_num(p_key text, p_field text) returns numeric
language sql stable security definer set search_path = '' as $$
  select case when jsonb_typeof(value -> p_key -> p_field) = 'number' and (value -> p_key ->> p_field)::numeric >= 0
              then (value -> p_key ->> p_field)::numeric end
  from public.app_settings where key = 'honorary_title_rules'
$$;

-- Progression d'un joueur pour un titre de catégorie : bonnes réponses et réponses (parties finies).
create function public._title_category_progress(p_player uuid, p_category text, out correct integer, out answered integer)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where aq.is_correct)::integer, count(*)::integer
  from public.quiz_attempt_questions aq
  join public.quiz_attempts a on a.id = aq.attempt_id
  join public.questions q on q.id = aq.question_id
  where a.player_id = p_player and a.status in ('passed', 'failed') and not a.is_tiebreak and aq.answered_at is not null
    and (q.category_key = p_category or q.subcategory_key = p_category)
$$;

create function public._titles_check(p_player uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  h      public.honorary_titles;
  v_min  numeric;
  v_acc  numeric;
  v_cat  text;
  v_p    record;
begin
  for h in select * from public.honorary_titles where criterion = 'category' order by sort_order loop
    v_min := public._title_rule_num(h.key, 'min_correct');
    v_acc := public._title_rule_num(h.key, 'min_accuracy');
    v_cat := (select value -> h.key ->> 'category' from public.app_settings where key = 'honorary_title_rules');
    if v_min is null or v_min < 1 or v_cat is null
       or exists (select 1 from public.player_titles where player_id = p_player and title_key = h.key) then
      continue;
    end if;
    select * into v_p from public._title_category_progress(p_player, v_cat);
    if v_p.correct >= v_min and (v_acc is null or (v_p.answered > 0 and 100.0 * v_p.correct / v_p.answered >= v_acc)) then
      perform public._title_award(p_player, h.key, 'category', v_cat);
    end if;
  end loop;
  v_min := public._title_rule_num('legend', 'min_titles');
  if v_min is not null and v_min >= 1
     and (select count(*) from public.player_titles where player_id = p_player and title_key <> 'legend') >= v_min then
    perform public._title_award(p_player, 'legend', 'titles', null);
  end if;
end $$;

create function public._quiz_attempts_titles() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public._titles_check(new.player_id);
  return null;
end $$;
create trigger quiz_attempts_titles after update of status on public.quiz_attempts
  for each row when (old.status = 'in_progress' and new.status in ('passed', 'failed'))
  execute function public._quiz_attempts_titles();

-- Titres : critères publics, détenteurs (ordre d'attribution = historique) et progression du joueur.
create function public.honorary_titles_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'key', h.key, 'criterion', h.criterion,
             'name', jsonb_build_object('fr', h.name_fr, 'en', h.name_en),
             'description', jsonb_build_object('fr', h.description_fr, 'en', h.description_en),
             'category_key', case when h.criterion = 'category' then (select value -> h.key ->> 'category' from public.app_settings where key = 'honorary_title_rules') end,
             'min_correct', public._title_rule_num(h.key, 'min_correct'),
             'min_accuracy', public._title_rule_num(h.key, 'min_accuracy'),
             'min_titles', public._title_rule_num(h.key, 'min_titles'),
             'enabled', case h.criterion when 'category' then coalesce(public._title_rule_num(h.key, 'min_correct') >= 1, false)
                                         when 'titles' then coalesce(public._title_rule_num(h.key, 'min_titles') >= 1, false)
                                         else true end,
             'holders_count', (select count(*) from public.player_titles t where t.title_key = h.key),
             'holders', coalesce((select jsonb_agg(jsonb_build_object('pseudonym', p.pseudonym, 'region_code', p.region_code, 'awarded_at', t.awarded_at)
                                                   order by t.awarded_at, p.pseudonym)
                                  from (select * from public.player_titles where title_key = h.key order by awarded_at limit 20) t
                                  join public.profiles p on p.id = t.player_id), '[]'),
             'mine', jsonb_build_object(
               'awarded_at', (select awarded_at from public.player_titles where player_id = v_me and title_key = h.key),
               'progress', case h.criterion
                 when 'category' then (select to_jsonb(x) from public._title_category_progress(v_me,
                                         (select value -> h.key ->> 'category' from public.app_settings where key = 'honorary_title_rules')) x)
                 when 'titles' then jsonb_build_object('titles', (select count(*) from public.player_titles where player_id = v_me and title_key <> 'legend'))
                 end))
           order by h.sort_order)
    from public.honorary_titles h), '[]');
end $$;

-- Hall of Fame (0015) : saisons (avec thème), tournois (classement final, édition, format),
-- titres honorifiques et leurs détenteurs.
create or replace function public.hall_of_fame() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_size integer := coalesce(public._rule_int('season_rules', 'hall_of_fame_size'), 3);
begin
  perform public._me();
  perform public._season_current();
  perform public._tournaments_close_due();
  return jsonb_build_object(
    'seasons', coalesce((
      select jsonb_agg(jsonb_build_object('number', s.number, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
        'theme', public._season_theme_json(s.number),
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
      select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'format', t.format, 'edition', t.edition,
        'name', jsonb_build_object('fr', t.name_fr, 'en', t.name_en),
        'ends_at', t.ends_at, 'region_code', t.region_code,
        'champions', (select jsonb_agg(jsonb_build_object('rank', r.rank, 'pseudonym', p.pseudonym, 'region_code', r.region_code, 'score', r.score)
                                       order by r.rank, p.pseudonym)
                      from public._tournament_final_ranking(t.id) r join public.profiles p on p.id = r.player_id where r.rank <= v_size))
        order by t.ends_at desc)
      from public.tournaments t where t.is_published and t.closed_at is not null), '[]'),
    'titles', coalesce((
      select jsonb_agg(jsonb_build_object('key', h.key, 'name', jsonb_build_object('fr', h.name_fr, 'en', h.name_en),
        'holders', (select jsonb_agg(jsonb_build_object('pseudonym', p.pseudonym, 'region_code', p.region_code, 'awarded_at', t.awarded_at)
                                     order by t.awarded_at, p.pseudonym)
                    from public.player_titles t join public.profiles p on p.id = t.player_id where t.title_key = h.key)) order by h.sort_order)
      from public.honorary_titles h where exists (select 1 from public.player_titles t where t.title_key = h.key)), '[]'));
end $$;

-- Back-office : état complet (lecture seule, modérateur et plus).
create or replace function public.admin_competition_status() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_s public.seasons;
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  v_s := public._season_current();
  perform public._tournaments_close_due();
  return jsonb_build_object(
    'season_rules', (select value from public.app_settings where key = 'season_rules'),
    'league_rules', (select value from public.app_settings where key = 'league_rules'),
    'regional_ranking_rules', (select value from public.app_settings where key = 'regional_ranking_rules'),
    'live_duel_rules', (select value from public.app_settings where key = 'live_duel_rules'),
    'honorary_title_rules', (select value from public.app_settings where key = 'honorary_title_rules'),
    'leagues_defined', cardinality(public._league_thresholds()) = 6,
    'relegation_defined', cardinality(public._league_maintenance()) = 6,
    'live_duels_enabled', public._live_duels_enabled(),
    'current_season', case when v_s.number is not null then jsonb_build_object('number', v_s.number, 'starts_at', v_s.starts_at, 'ends_at', v_s.ends_at) end,
    'closed_seasons', (select count(*) from public.seasons where closed_at is not null),
    'league_counts', (select jsonb_object_agg(league, n) from (select league, count(*) n from public.player_leagues group by league) x),
    'themes', coalesce((select jsonb_agg(jsonb_build_object('season_number', season_number, 'theme', theme, 'category_key', category_key,
                                                            'name_fr', name_fr, 'name_en', name_en, 'description_fr', description_fr,
                                                            'description_en', description_en) order by season_number)
                        from public.season_themes), '[]'),
    'titles', coalesce((select jsonb_agg(jsonb_build_object('key', h.key, 'name_fr', h.name_fr, 'criterion', h.criterion,
                                                            'holders', (select count(*) from public.player_titles t where t.title_key = h.key))
                                         order by h.sort_order) from public.honorary_titles h), '[]'),
    'tournaments', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'state', public._tournament_state(t), 'format', t.format,
                                                                  'participants', (select count(*) from public.tournament_entries e where e.tournament_id = t.id),
                                                                  'played', (select count(*) from public.quiz_attempts a where a.tournament_id = t.id and a.mode = 'tournament' and a.status in ('passed', 'failed')),
                                                                  'matches', (select count(*) from public.tournament_matches m where m.tournament_id = t.id),
                                                                  'matches_done', (select count(*) from public.tournament_matches m where m.tournament_id = t.id and m.winner_id is not null)))
                             from public.tournaments t), '[]'));
end $$;

-- Thème d'une saison (administrateur) : écriture contrôlée.
create function public.admin_season_theme_save(p_number integer, p_theme text, p_category text, p_name_fr text, p_name_en text,
                                               p_description_fr text default null, p_description_en text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_admin_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_number is null or p_number < 1 then raise exception 'invalid_request' using errcode = '22023'; end if;
  if exists (select 1 from public.seasons where number = p_number and closed_at is not null) then
    raise exception 'season_closed' using errcode = '55000';
  end if;
  insert into public.season_themes as s (season_number, theme, category_key, name_fr, name_en, description_fr, description_en)
  values (p_number, p_theme, nullif(p_category, ''), btrim(p_name_fr), btrim(p_name_en), nullif(btrim(coalesce(p_description_fr, '')), ''),
          nullif(btrim(coalesce(p_description_en, '')), ''))
  on conflict (season_number) do update set theme = excluded.theme, category_key = excluded.category_key, name_fr = excluded.name_fr,
    name_en = excluded.name_en, description_fr = excluded.description_fr, description_en = excluded.description_en;
  return public._season_theme_json(p_number);
end $$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
alter table public.tournament_matches enable row level security;
alter table public.player_leagues enable row level security;
alter table public.league_movements enable row level security;
alter table public.season_themes enable row level security;
alter table public.honorary_titles enable row level security;
alter table public.player_titles enable row level security;
grant select on public.tournament_matches, public.player_leagues, public.league_movements, public.season_themes,
                public.honorary_titles, public.player_titles to authenticated;
create policy tournament_matches_read on public.tournament_matches for select to authenticated
  using ((select auth.uid()) in (player_a, player_b) or (select public.has_admin_role('moderator')));
create policy player_leagues_read on public.player_leagues for select to authenticated
  using (player_id = (select auth.uid()) or (select public.has_admin_role('moderator')));
create policy league_movements_read on public.league_movements for select to authenticated
  using (player_id = (select auth.uid()) or (select public.has_admin_role('moderator')));
create policy season_themes_read on public.season_themes for select to authenticated using (true);
create policy honorary_titles_read on public.honorary_titles for select to authenticated using (true);
create policy player_titles_read on public.player_titles for select to authenticated
  using (player_id = (select auth.uid()) or (select public.has_admin_role('moderator')));

do $$
declare f text;
begin
  foreach f in array array[
    '_attempt_is_live(public.quiz_attempts)', '_quiz_force_expire(uuid)', '_daily_ranking(date)',
    '_quiz_select_pool_level(uuid, text, text, integer)', '_live_duels_enabled()', '_duel_complete(uuid, text, text)',
    '_duel_tiebreak_question(public.duels)', '_league_maintenance()', '_player_league(uuid)', '_league_move(text, bigint)',
    '_season_theme_json(integer)', '_tournaments_check_format()', '_tournament_final_ranking(uuid)', '_tournament_bracket_done(uuid)',
    '_tournament_match_create(public.tournaments, integer, integer, uuid, uuid, integer, integer)', '_tournament_bracket_start(uuid)',
    '_tournament_advance(uuid)', '_title_award(uuid, text, text, text)', '_title_rule_num(text, text)',
    '_title_category_progress(uuid, text)', '_titles_check(uuid)', '_quiz_attempts_titles()']
  loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'daily_challenge_ranking(date, integer)', 'daily_challenge_history(integer)', 'quiz_start_category_level(text, text, uuid)',
    'category_stats()', 'duel_challenge(text, text, text, uuid)', 'duel_tiebreak_start(uuid, uuid)', 'duel_live_state(uuid)',
    'duel_stats()', 'season_archive(integer, integer)', 'region_leaderboard(text, text)',
    'tournament_match_play(uuid, uuid)', 'honorary_titles_overview()',
    'admin_season_theme_save(integer, text, text, text, text, text, text)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
