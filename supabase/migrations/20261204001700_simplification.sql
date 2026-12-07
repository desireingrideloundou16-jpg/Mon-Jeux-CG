-- =============================================================================
-- Migration 0017 — Simplification du périmètre (décision du porteur du projet, 2026-12-07).
--
-- 1. Système d'amitié retiré : demandes et listes d'amis, statut en ligne, messagerie
--    privée et réactions, classement « amis », notifications liées aux amitiés.
--    CONSERVÉS : duels (tout joueur, par pseudonyme), tournois, classements national et
--    régional, blocage, signalements et modération, commentaires/notes/suggestions de
--    questions, notifications de duel et de modération.
-- 2. Personnages et avatars retirés : catalogue des personnages, choix et changement de
--    personnage, colonne profiles.avatar_key. Le profil garde pseudonyme, région, langue,
--    progression (rien d'autre n'est supprimé du compte).
--    Les fichiers déjà déposés dans le compartiment Storage « avatars » ne sont PAS effacés
--    (seules les autorisations d'écriture sont retirées).
-- 3. Quiz Coins : uniquement des vies et les aides en partie (50/50, indice). Garde-fous en
--    base : catalogue d'objets limité à ces deux aides ; aucun débit de Quiz Coins pour une
--    autre raison qu'un achat de vie ou d'aide.
--
-- La présence (player_presence) devient une date d'activité PRIVÉE (player_activity),
-- jamais montrée aux autres joueurs : elle sert seulement à la récompense de retour (0018).
-- Les migrations 0001 à 0016 ne sont pas modifiées.
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Amitiés, présence, messagerie
-- ---------------------------------------------------------------------------
create or replace function public._player_card(p uuid, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pseudonym', pr.pseudonym, 'region_code', pr.region_code,
    'level', public._level_of((select coalesce(sum(amount), 0) from public.reward_ledger where player_id = pr.id and kind = 'xp')))
  from public.profiles pr where pr.id = p
$$;

create or replace function public.public_profile(p_pseudonym text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me  uuid := public._me();
  v_id  uuid;
  v_xp  bigint;
begin
  select id into v_id from public.profiles where lower(pseudonym) = lower(btrim(coalesce(p_pseudonym, '')));
  if v_id is null or public._blocked_between(v_me, v_id) then raise exception 'player_not_found' using errcode = 'P0002'; end if;
  v_xp := (select coalesce(sum(amount), 0) from public.reward_ledger where player_id = v_id and kind = 'xp');
  return public._player_card(v_id, v_me) || jsonb_build_object(
    'is_me', v_id = v_me,
    'xp', v_xp,
    'title', public._level_title(public._level_of(v_xp)),
    'member_since', (select created_at from public.profiles where id = v_id),
    'completed_destinations', (select count(*) from public.player_destination_progress where player_id = v_id and completed_at is not null),
    'stats', (select jsonb_build_object('answered', coalesce(sum(questions_answered), 0), 'correct', coalesce(sum(correct_answers), 0))
              from public.player_quiz_stats where player_id = v_id),
    'duels_won', (select count(*) from public.duels d where d.status = 'completed'
                  and ((d.result = 'challenger' and d.challenger_id = v_id) or (d.result = 'opponent' and d.opponent_id = v_id))),
    'hall_of_fame', (select count(*) from public.season_results where player_id = v_id and national_rank <= 3));
end $$;

create or replace function public._duels_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public._notify(new.opponent_id, 'duel_challenge', jsonb_build_object(
    'duel_id', new.id, 'pseudonym', (select pseudonym from public.profiles where id = new.challenger_id),
    'expires_at', new.expires_at));
  return null;
end $$;

create or replace function public.report_create(p_kind text, p_target text, p_reason text, p_details text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me      uuid := public._me();
  v_id      uuid;
  v_player  uuid;
  v_excerpt text;
  v_report  uuid;
begin
  if p_reason not in ('insult', 'harassment', 'spam', 'inappropriate', 'cheating', 'other')
     or char_length(coalesce(p_details, '')) > 500 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if p_kind = 'player' then
    select id, id, pseudonym into v_id, v_player, v_excerpt from public.profiles where lower(pseudonym) = lower(btrim(coalesce(p_target, '')));
  elsif p_kind = 'question_comment' then
    select c.id, c.player_id, c.body into v_id, v_player, v_excerpt from public.question_comments c
    where c.id = (case when p_target ~* '^[0-9a-f-]{36}$' then p_target::uuid end) and c.status = 'visible'
      and public._has_answered(v_me, c.question_id);
  else
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if v_id is null or v_player = v_me then raise exception 'target_not_found' using errcode = 'P0002'; end if;
  if (select count(*) from public.reports where reporter_id = v_me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'rate_limited' using errcode = '55000';
  end if;
  insert into public.reports (reporter_id, target_kind, target_id, target_player_id, reason, details, excerpt)
  values (v_me, p_kind, v_id, v_player, p_reason, nullif(btrim(coalesce(p_details, '')), ''), left(v_excerpt, 500))
  on conflict (reporter_id, target_kind, target_id) where status = 'open' do nothing
  returning id into v_report;
  if v_report is null then raise exception 'already_reported' using errcode = '55000'; end if;
  return jsonb_build_object('id', v_report, 'status', 'open');
end $$;

create or replace function public.leaderboard(p_period text, p_scope text, p_region text default null, p_category text default null, p_limit integer default 50)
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
    where (v_region is null or pr.region_code = v_region)
      and not public._blocked_between(pr.id, v_me))
  select coalesce((select jsonb_agg(jsonb_build_object('rank', r, 'pseudonym', pseudonym, 'region_code', region_code,
                                                       'points', points, 'me', id = v_me) order by r, pseudonym)
                   from (select * from ranked order by r, pseudonym limit least(greatest(coalesce(p_limit, 50), 1), 100)) t), '[]'),
         (select jsonb_build_object('rank', r, 'points', points) from ranked where id = v_me)
    into v_res, v_mine;

  return jsonb_build_object('period', p_period, 'period_key', v_key, 'starts_at', v_from, 'ends_at', v_to,
                            'scope', p_scope, 'region_code', v_region, 'category_key', p_category,
                            'entries', v_res, 'me', v_mine, 'server_now', now());
end $$;

create or replace function public.admin_social_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'open_suggestions', (select count(*) from public.question_suggestions where status = 'open'),
    'active_restrictions', (select count(*) from public.social_restrictions where until > now()),
    'hidden_comments', (select count(*) from public.question_comments where status = 'hidden'));
end $$;

create or replace function public.admin_reports_list(p_status text default 'open') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status not in ('open', 'actioned', 'dismissed') then raise exception 'invalid_request' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id, 'target_kind', r.target_kind, 'target_id', r.target_id, 'reason', r.reason, 'details', r.details,
             'excerpt', r.excerpt, 'status', r.status, 'decision', r.decision, 'resolution_note', r.resolution_note,
             'created_at', r.created_at, 'handled_at', r.handled_at,
             'reporter', (select pseudonym from public.profiles where id = r.reporter_id),
             'target_player', (select pseudonym from public.profiles where id = r.target_player_id),
             'target_reports', (select count(*) from public.reports x where x.target_player_id = r.target_player_id),
             'target_restricted_until', (select until from public.social_restrictions s where s.player_id = r.target_player_id and s.until > now()),
             'content_hidden', case r.target_kind
                                 when 'question_comment' then (select status = 'hidden' from public.question_comments where id = r.target_id) end)
           order by r.created_at)
    from (select * from public.reports where status = p_status order by created_at limit 200) r), '[]');
end $$;

create or replace function public.admin_report_resolve(p_id uuid, p_decision text, p_note text default null, p_restrict_days integer default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_r public.reports;
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_r from public.reports where id = p_id for update;
  if v_r.id is null then raise exception 'report_not_found' using errcode = 'P0002'; end if;
  if v_r.status <> 'open' then raise exception 'report_closed' using errcode = '55000'; end if;
  if p_decision not in ('dismiss', 'hide_content', 'restrict') or char_length(coalesce(p_note, '')) > 500
     or (p_decision = 'hide_content' and v_r.target_kind = 'player')
     or (p_decision = 'restrict' and (p_restrict_days is null or p_restrict_days not between 1 and 365 or v_r.target_player_id is null)) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if p_decision in ('hide_content', 'restrict') then
    -- Signalement d'un ancien message privé : le message n'existe plus (messagerie retirée, 0017).
    if v_r.target_kind = 'question_comment' then
      update public.question_comments set status = 'hidden' where id = v_r.target_id;
    end if;
    if v_r.target_kind <> 'player' then
      perform public._notify(v_r.target_player_id, 'content_hidden', jsonb_build_object('kind', v_r.target_kind, 'reason', v_r.reason));
    end if;
  end if;
  if p_decision = 'restrict' then
    insert into public.social_restrictions (player_id, until, reason, report_id, created_by)
    values (v_r.target_player_id, now() + make_interval(days => p_restrict_days), coalesce(nullif(btrim(p_note), ''), v_r.reason), v_r.id, auth.uid())
    on conflict (player_id) do update set until = greatest(public.social_restrictions.until, excluded.until),
      reason = excluded.reason, report_id = excluded.report_id, created_by = excluded.created_by, created_at = now();
    perform public._notify(v_r.target_player_id, 'social_restricted',
                           jsonb_build_object('until', (select until from public.social_restrictions where player_id = v_r.target_player_id)));
  end if;
  -- Toutes les signalements ouverts sur la même cible sont traités ensemble.
  update public.reports set status = case when p_decision = 'dismiss' then 'dismissed' else 'actioned' end,
         decision = p_decision, resolution_note = nullif(btrim(coalesce(p_note, '')), ''), handled_by = auth.uid(), handled_at = now()
  where status = 'open' and target_kind = v_r.target_kind and target_id = v_r.target_id;
  perform public._notify(r.reporter_id, 'report_resolved', jsonb_build_object('actioned', p_decision <> 'dismiss'))
  from public.reports r where r.target_kind = v_r.target_kind and r.target_id = v_r.target_id and r.handled_at = now();
  return jsonb_build_object('id', v_r.id, 'status', case when p_decision = 'dismiss' then 'dismissed' else 'actioned' end);
end $$;

-- Blocage : conservé (sécurité), sans la fin d'amitié.
create or replace function public.player_block(p_pseudonym text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  v_o  uuid := public._player_by_pseudonym(v_me, p_pseudonym);
begin
  insert into public.player_blocks (blocker_id, blocked_id) values (v_me, v_o) on conflict do nothing;
  update public.duels set status = 'declined', resolved_at = now()
  where status = 'pending' and ((challenger_id = v_me and opponent_id = v_o) or (challenger_id = v_o and opponent_id = v_me));
  return jsonb_build_object('status', 'blocked');
end $$;

-- Joueurs bloqués et restriction en cours (remplace la partie « blocage » de friends_overview).
create function public.my_blocks() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  return jsonb_build_object(
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('pseudonym', p.pseudonym, 'since', b.created_at) order by lower(p.pseudonym))
                         from public.player_blocks b join public.profiles p on p.id = b.blocked_id where b.blocker_id = v_me), '[]'),
    'restricted_until', (select until from public.social_restrictions where player_id = v_me and until > now()));
end $$;
revoke execute on function public.my_blocks() from public, anon;
grant execute on function public.my_blocks() to authenticated;

drop function public.presence_ping();
drop function public.friends_overview();
drop function public.friend_request(text);
drop function public.friend_respond(uuid, boolean);
drop function public.friend_cancel(uuid);
drop function public.friend_remove(text);
drop function public.messages_conversations();
drop function public.messages_thread(text, integer);
drop function public.message_send(text, text);
drop function public.message_react(uuid, text);
drop function public._message_json(public.direct_messages, uuid);
drop function public._are_friends(uuid, uuid);
drop function public._online(uuid);
drop function public._messaging_enabled();

drop table public.message_reactions;
drop table public.direct_messages;
drop table public.friend_requests;

-- Date d'activité privée (aucun accès client ; lue seulement par le serveur).
alter table public.player_presence rename to player_activity;
alter table public.player_activity rename constraint player_presence_pkey to player_activity_pkey;
alter table public.player_activity rename constraint player_presence_player_id_fkey to player_activity_player_id_fkey;
comment on table public.player_activity is 'Dernière activité du joueur. Privée : jamais exposée aux autres joueurs (pas de statut en ligne).';

-- Notifications : celles des amitiés et des messages privés n'ont plus d'objet.
delete from public.notifications where kind in ('friend_request', 'friend_accepted', 'message');
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('duel_challenge', 'report_resolved', 'content_hidden', 'social_restricted', 'suggestion_reviewed'));

-- Nouveaux signalements : joueur ou commentaire (les anciens signalements de message restent
-- dans l'historique de modération).
delete from public.app_settings where key = 'social_rules';

-- ---------------------------------------------------------------------------
-- 2. Personnages et avatars
-- ---------------------------------------------------------------------------
drop function public.create_my_profile(text, text, text, text);
create function public.create_my_profile(
  p_pseudonym text, p_region_code text, p_locale text
) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid        uuid := auth.uid();
  v_pseudo     text := btrim(p_pseudonym);
  v_profile    public.profiles;
  v_constraint text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'profile_already_exists' using errcode = '23505';
  end if;
  perform public._assert_pseudonym_allowed(v_pseudo, v_uid);
  if p_region_code is null or not exists (select 1 from public.regions where code = p_region_code) then
    raise exception 'invalid_region' using errcode = '22023';
  end if;
  if p_locale is null or p_locale not in ('fr', 'en') then
    raise exception 'invalid_locale' using errcode = '22023';
  end if;

  begin
    insert into public.profiles (id, pseudonym, region_code, locale, welcome_pack_granted_at)
    values (v_uid, v_pseudo, p_region_code, p_locale, now())
    returning * into v_profile;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'profiles_pkey' then
      raise exception 'profile_already_exists' using errcode = '23505';
    end if;
    raise exception 'pseudonym_taken' using errcode = '23505';
  end;
  return v_profile;
end $$;
revoke execute on function public.create_my_profile(text, text, text) from public, anon;
grant execute on function public.create_my_profile(text, text, text) to authenticated;

drop function public.change_my_avatar(text);
drop function public.admin_create_avatar(text, text, text, text, text, text, text, text, boolean, integer);
drop function public.admin_update_avatar(text, text, text, text, text, text, text, text, boolean, integer);
drop function public.admin_set_avatar_status(text, text);
drop function public._assert_active_starter_remains();
drop function public._avatar_validate(text, text, text, text, text, text, text, integer);
drop function public._avatar_clean(text);
alter table public.profiles drop column avatar_key;
drop table public.avatar_catalog;
drop function public._avatar_catalog_sync_status();
drop function public._avatar_catalog_key_immutable();

do $storage$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'Schéma storage absent : rien à retirer (environnement de test).';
    return;
  end if;
  drop policy if exists avatars_admin_insert on storage.objects;
  drop policy if exists avatars_admin_update on storage.objects;
  drop policy if exists avatars_admin_delete on storage.objects;
end
$storage$;

-- ---------------------------------------------------------------------------
-- 3. Quiz Coins : vies et aides uniquement
-- ---------------------------------------------------------------------------
alter table public.item_catalog add constraint item_catalog_aids_only
  check (kind = 'quiz_bonus' and key in ('fifty_fifty', 'hint'));
alter table public.reward_ledger add constraint reward_ledger_coins_spend
  check (kind <> 'coins' or amount > 0 or reason in ('life_purchase', 'shop_purchase'));
