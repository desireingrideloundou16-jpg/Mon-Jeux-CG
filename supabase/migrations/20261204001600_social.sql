-- =============================================================================
-- Migration 0016 — Social : profils publics, amis, présence, blocage, messages privés
-- et réactions, notifications, signalements et modération, commentaires, notes et
-- suggestions de questions, classement entre amis, invitations de duel entre amis.
--
-- - Messagerie privée : DÉSACTIVÉE par défaut (social_rules.messaging_enabled = false).
--   La protection des mineurs (cadre juridique) reste à étudier avant publication ;
--   seul le porteur du projet peut l'activer.
-- - Aucun accès direct aux tables : tout passe par des fonctions serveur.
-- - Un modérateur ne lit jamais une conversation : seulement l'extrait signalé, figé
--   au moment du signalement.
-- - Commentaires et notes d'une question : réservés aux joueurs qui y ont déjà répondu
--   (aucune fuite de réponse avant de jouer).
-- - Une suggestion ne modifie jamais une question : l'équipe éditoriale l'applique à la main.
-- - Pas de clans, d'équipes ni de forum (hors périmètre V1.0).
--
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

insert into public.app_settings (key, value, description) values
  ('social_rules', '{"messaging_enabled": false}',
   'Social. messaging_enabled : messagerie privée entre amis, DÉSACTIVÉE tant que le cadre de protection des mineurs n''est pas validé.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.friend_requests (
  id           uuid primary key default gen_random_uuid(),
  from_id      uuid not null references public.profiles (id) on delete cascade,
  to_id        uuid not null references public.profiles (id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled', 'removed')),
  created_at   timestamptz not null default now(),
  responded_at timestamptz,
  constraint friend_requests_distinct check (from_id <> to_id)
);
-- Une seule relation active (demande en attente ou amitié) par paire de joueurs.
create unique index friend_requests_active_pair on public.friend_requests (least(from_id, to_id), greatest(from_id, to_id))
  where status in ('pending', 'accepted');
create index friend_requests_to_idx on public.friend_requests (to_id, status);
create index friend_requests_from_idx on public.friend_requests (from_id, status);

create table public.player_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint player_blocks_distinct check (blocker_id <> blocked_id)
);
create index player_blocks_blocked_idx on public.player_blocks (blocked_id);

create table public.player_presence (
  player_id    uuid primary key references public.profiles (id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

create table public.direct_messages (
  id                uuid primary key default gen_random_uuid(),
  sender_id         uuid not null references public.profiles (id) on delete cascade,
  recipient_id      uuid not null references public.profiles (id) on delete cascade,
  body              text not null check (char_length(btrim(body)) between 1 and 500),
  created_at        timestamptz not null default now(),
  read_at           timestamptz,
  moderation_status text not null default 'visible' check (moderation_status in ('visible', 'hidden')),
  constraint direct_messages_distinct check (sender_id <> recipient_id)
);
create index direct_messages_pair_idx on public.direct_messages (least(sender_id, recipient_id), greatest(sender_id, recipient_id), created_at desc);
create index direct_messages_recipient_unread_idx on public.direct_messages (recipient_id) where read_at is null;

-- Réactions : un emoji par joueur et par message, dans une liste fermée.
create table public.message_reactions (
  message_id uuid not null references public.direct_messages (id) on delete cascade,
  player_id  uuid not null references public.profiles (id) on delete cascade,
  emoji      text not null check (emoji in ('👍', '❤️', '😂', '😮', '🎉', '🔥')),
  created_at timestamptz not null default now(),
  primary key (message_id, player_id)
);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  player_id  uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('friend_request', 'friend_accepted', 'message', 'duel_challenge',
                                           'report_resolved', 'content_hidden', 'social_restricted', 'suggestion_reviewed')),
  data       jsonb not null default '{}',
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index notifications_player_idx on public.notifications (player_id, created_at desc);

create table public.question_comments (
  id         uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  player_id  uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 500),
  status     text not null default 'visible' check (status in ('visible', 'hidden')),
  created_at timestamptz not null default now()
);
create index question_comments_question_idx on public.question_comments (question_id, created_at desc);

create table public.question_ratings (
  question_id uuid not null references public.questions (id) on delete cascade,
  player_id   uuid not null references public.profiles (id) on delete cascade,
  rating      smallint not null check (rating between 1 and 5),
  updated_at  timestamptz not null default now(),
  primary key (question_id, player_id)
);

create table public.question_suggestions (
  id           uuid primary key default gen_random_uuid(),
  player_id    uuid not null references public.profiles (id) on delete cascade,
  kind         text not null check (kind in ('correction', 'new_question')),
  question_id  uuid references public.questions (id) on delete set null,
  category_key text references public.quiz_categories (key) on delete set null,
  body         text not null check (char_length(btrim(body)) between 10 and 1000),
  status       text not null default 'open' check (status in ('open', 'accepted', 'rejected')),
  review_note  text check (review_note is null or char_length(review_note) <= 500),
  reviewed_by  uuid references auth.users (id) on delete set null,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now(),
  constraint question_suggestions_target check ((kind = 'correction') = (question_id is not null) or status <> 'open')
);
create index question_suggestions_status_idx on public.question_suggestions (status, created_at);

create table public.reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid not null references public.profiles (id) on delete cascade,
  target_kind      text not null check (target_kind in ('player', 'message', 'question_comment')),
  target_id        uuid not null,
  target_player_id uuid references public.profiles (id) on delete cascade,
  reason           text not null check (reason in ('insult', 'harassment', 'spam', 'inappropriate', 'cheating', 'other')),
  details          text check (details is null or char_length(details) <= 500),
  -- Extrait figé au moment du signalement (le modérateur ne lit pas la conversation).
  excerpt          text,
  status           text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  decision         text check (decision in ('dismiss', 'hide_content', 'restrict')),
  resolution_note  text check (resolution_note is null or char_length(resolution_note) <= 500),
  handled_by       uuid references auth.users (id) on delete set null,
  handled_at       timestamptz,
  created_at       timestamptz not null default now()
);
create unique index reports_open_once on public.reports (reporter_id, target_kind, target_id) where status = 'open';
create index reports_status_idx on public.reports (status, created_at);

-- Restriction sociale : plus de messages, commentaires, suggestions ni demandes d'ami.
create table public.social_restrictions (
  player_id  uuid primary key references public.profiles (id) on delete cascade,
  until      timestamptz not null,
  reason     text not null check (char_length(reason) between 1 and 500),
  report_id  uuid references public.reports (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['friend_requests', 'player_blocks', 'player_presence', 'direct_messages', 'message_reactions',
                           'notifications', 'question_comments', 'question_ratings', 'question_suggestions', 'reports',
                           'social_restrictions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

create trigger reports_audit after update on public.reports for each row execute function public._audit_content_change();
create trigger social_restrictions_audit after insert or update or delete on public.social_restrictions
  for each row execute function public._audit_content_change();
create trigger question_suggestions_audit after update on public.question_suggestions
  for each row execute function public._audit_content_change();

-- ---------------------------------------------------------------------------
-- Aides
-- ---------------------------------------------------------------------------
create function public._messaging_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value ->> 'messaging_enabled')::boolean from public.app_settings where key = 'social_rules'), false)
$$;

create function public._are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friend_requests where status = 'accepted'
                 and least(from_id, to_id) = least(a, b) and greatest(from_id, to_id) = greatest(a, b))
$$;

create function public._blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.player_blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
$$;

create function public._online(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select last_seen_at > now() - interval '2 minutes' from public.player_presence where player_id = p), false)
$$;

create function public._notify(p_player uuid, p_kind text, p_data jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (player_id, kind, data) values (p_player, p_kind, coalesce(p_data, '{}'));
$$;

-- Le joueur connecté, s'il n'est pas sous restriction sociale.
create function public._me_social() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public._me();
begin
  if exists (select 1 from public.social_restrictions where player_id = v and until > now()) then
    raise exception 'social_restricted' using errcode = '42501';
  end if;
  return v;
end $$;

-- Joueur visible par le joueur connecté (pseudonyme, insensible à la casse ; jamais un joueur bloqué).
create function public._player_by_pseudonym(p_me uuid, p_pseudonym text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select id into v from public.profiles where lower(pseudonym) = lower(btrim(coalesce(p_pseudonym, '')));
  if v is null or public._blocked_between(p_me, v) then raise exception 'player_not_found' using errcode = 'P0002'; end if;
  if v = p_me then raise exception 'invalid_request' using errcode = '22023'; end if;
  return v;
end $$;

-- A déjà répondu à la question dans une partie.
create function public._has_answered(p_player uuid, p_question uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.quiz_attempt_questions aq join public.quiz_attempts a on a.id = aq.attempt_id
                 where a.player_id = p_player and aq.question_id = p_question and aq.answered_at is not null)
$$;

create function public._player_card(p uuid, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pseudonym', pr.pseudonym, 'region_code', pr.region_code, 'avatar_key', pr.avatar_key,
    'level', public._level_of((select coalesce(sum(amount), 0) from public.reward_ledger where player_id = pr.id and kind = 'xp')),
    'online', case when public._are_friends(pr.id, p_me) then public._online(pr.id) end)
  from public.profiles pr where pr.id = p
$$;

-- ---------------------------------------------------------------------------
-- Présence, recherche, profil public
-- ---------------------------------------------------------------------------
create function public.presence_ping() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := public._me();
begin
  insert into public.player_presence (player_id, last_seen_at) values (v, now())
  on conflict (player_id) do update set last_seen_at = now();
  return jsonb_build_object('unread_notifications', (select count(*) from public.notifications where player_id = v and read_at is null),
                            'unread_messages', (select count(*) from public.direct_messages where recipient_id = v and read_at is null
                                                and moderation_status = 'visible'),
                            'server_now', now());
end $$;

create function public.players_search(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  v_q  text := lower(btrim(coalesce(p_query, '')));
begin
  if char_length(v_q) < 2 then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(public._player_card(p.id, v_me) order by lower(p.pseudonym))
    from (select id, pseudonym from public.profiles
          where lower(pseudonym) like replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
            and id <> v_me and not public._blocked_between(v_me, id)
          order by lower(pseudonym) limit 20) p), '[]');
end $$;

create function public.public_profile(p_pseudonym text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me  uuid := public._me();
  v_id  uuid;
  v_xp  bigint;
  v_rel text;
  v_req uuid;
begin
  select id into v_id from public.profiles where lower(pseudonym) = lower(btrim(coalesce(p_pseudonym, '')));
  if v_id is null or public._blocked_between(v_me, v_id) then raise exception 'player_not_found' using errcode = 'P0002'; end if;
  v_xp := (select coalesce(sum(amount), 0) from public.reward_ledger where player_id = v_id and kind = 'xp');
  select case when f.status = 'accepted' then 'friend' when f.from_id = v_me then 'request_sent' else 'request_received' end, f.id
    into v_rel, v_req
  from public.friend_requests f
  where f.status in ('pending', 'accepted') and least(f.from_id, f.to_id) = least(v_me, v_id) and greatest(f.from_id, f.to_id) = greatest(v_me, v_id);
  return public._player_card(v_id, v_me) || jsonb_build_object(
    'is_me', v_id = v_me,
    'relation', case when v_id = v_me then 'self' else coalesce(v_rel, 'none') end,
    'request_id', v_req,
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

-- ---------------------------------------------------------------------------
-- Amis et blocage
-- ---------------------------------------------------------------------------
create function public.friends_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  return jsonb_build_object(
    'friends', coalesce((select jsonb_agg(public._player_card(o, v_me) || jsonb_build_object('since', f.responded_at)
                                          order by public._online(o) desc, lower((select pseudonym from public.profiles where id = o)))
                         from public.friend_requests f, lateral (select case when f.from_id = v_me then f.to_id else f.from_id end as o) x
                         where f.status = 'accepted' and v_me in (f.from_id, f.to_id)), '[]'),
    'incoming', coalesce((select jsonb_agg(public._player_card(f.from_id, v_me) || jsonb_build_object('request_id', f.id, 'created_at', f.created_at)
                                           order by f.created_at desc)
                          from public.friend_requests f where f.to_id = v_me and f.status = 'pending'), '[]'),
    'outgoing', coalesce((select jsonb_agg(public._player_card(f.to_id, v_me) || jsonb_build_object('request_id', f.id, 'created_at', f.created_at)
                                           order by f.created_at desc)
                          from public.friend_requests f where f.from_id = v_me and f.status = 'pending'), '[]'),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('pseudonym', p.pseudonym, 'since', b.created_at) order by lower(p.pseudonym))
                         from public.player_blocks b join public.profiles p on p.id = b.blocked_id where b.blocker_id = v_me), '[]'),
    'restricted_until', (select until from public.social_restrictions where player_id = v_me and until > now()));
end $$;

create function public.friend_request(p_pseudonym text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me  uuid := public._me_social();
  v_to  uuid := public._player_by_pseudonym(v_me, p_pseudonym);
  v_row public.friend_requests;
begin
  perform pg_advisory_xact_lock(hashtext('friend:' || least(v_me, v_to) || greatest(v_me, v_to)));
  select * into v_row from public.friend_requests
  where status in ('pending', 'accepted') and least(from_id, to_id) = least(v_me, v_to) and greatest(from_id, to_id) = greatest(v_me, v_to);
  if v_row.status = 'accepted' then raise exception 'already_friends' using errcode = '55000'; end if;
  if v_row.from_id = v_me then raise exception 'request_already_sent' using errcode = '55000'; end if;
  if v_row.to_id = v_me then
    -- Demande croisée : on accepte celle de l'autre joueur.
    update public.friend_requests set status = 'accepted', responded_at = now() where id = v_row.id;
    perform public._notify(v_to, 'friend_accepted', jsonb_build_object('pseudonym', (select pseudonym from public.profiles where id = v_me)));
    return jsonb_build_object('status', 'accepted');
  end if;
  if (select count(*) from public.friend_requests where from_id = v_me and status = 'pending') >= 50 then
    raise exception 'too_many_requests' using errcode = '55000';
  end if;
  insert into public.friend_requests (from_id, to_id) values (v_me, v_to) returning * into v_row;
  perform public._notify(v_to, 'friend_request', jsonb_build_object('pseudonym', (select pseudonym from public.profiles where id = v_me),
                                                                    'request_id', v_row.id));
  return jsonb_build_object('status', 'pending', 'request_id', v_row.id);
end $$;

create function public.friend_respond(p_request_id uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me  uuid := public._me();
  v_row public.friend_requests;
begin
  select * into v_row from public.friend_requests where id = p_request_id and to_id = v_me and status = 'pending' for update;
  if v_row.id is null then raise exception 'request_not_found' using errcode = 'P0002'; end if;
  update public.friend_requests set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now() where id = v_row.id;
  if p_accept then
    perform public._notify(v_row.from_id, 'friend_accepted', jsonb_build_object('pseudonym', (select pseudonym from public.profiles where id = v_me)));
  end if;
  return jsonb_build_object('status', case when p_accept then 'accepted' else 'declined' end);
end $$;

create function public.friend_cancel(p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  update public.friend_requests set status = 'cancelled', responded_at = now()
  where id = p_request_id and from_id = v_me and status = 'pending';
  if not found then raise exception 'request_not_found' using errcode = 'P0002'; end if;
  return jsonb_build_object('status', 'cancelled');
end $$;

create function public.friend_remove(p_pseudonym text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  v_o  uuid := (select id from public.profiles where lower(pseudonym) = lower(btrim(coalesce(p_pseudonym, ''))));
begin
  update public.friend_requests set status = 'removed', responded_at = now()
  where status = 'accepted' and least(from_id, to_id) = least(v_me, v_o) and greatest(from_id, to_id) = greatest(v_me, v_o);
  if not found then raise exception 'not_friends' using errcode = 'P0002'; end if;
  return jsonb_build_object('status', 'removed');
end $$;

-- Bloquer : met fin à l'amitié et aux demandes ; plus aucun message, duel ni visibilité mutuelle.
create function public.player_block(p_pseudonym text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  v_o  uuid := public._player_by_pseudonym(v_me, p_pseudonym);
begin
  insert into public.player_blocks (blocker_id, blocked_id) values (v_me, v_o) on conflict do nothing;
  update public.friend_requests set status = case when status = 'accepted' then 'removed' else 'cancelled' end, responded_at = now()
  where status in ('pending', 'accepted') and least(from_id, to_id) = least(v_me, v_o) and greatest(from_id, to_id) = greatest(v_me, v_o);
  update public.duels set status = 'declined', resolved_at = now()
  where status = 'pending' and ((challenger_id = v_me and opponent_id = v_o) or (challenger_id = v_o and opponent_id = v_me));
  return jsonb_build_object('status', 'blocked');
end $$;

create function public.player_unblock(p_pseudonym text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  delete from public.player_blocks b using public.profiles p
  where b.blocker_id = v_me and p.id = b.blocked_id and lower(p.pseudonym) = lower(btrim(coalesce(p_pseudonym, '')));
  if not found then raise exception 'player_not_found' using errcode = 'P0002'; end if;
  return jsonb_build_object('status', 'unblocked');
end $$;

-- Duels : jamais entre joueurs bloqués ; l'adversaire est notifié (invitation de duel).
create function public._duels_social() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public._blocked_between(new.challenger_id, new.opponent_id) then
    raise exception 'opponent_not_found' using errcode = 'P0002';
  end if;
  return new;
end $$;
create trigger duels_social before insert on public.duels for each row execute function public._duels_social();

create function public._duels_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public._notify(new.opponent_id, 'duel_challenge', jsonb_build_object(
    'duel_id', new.id, 'pseudonym', (select pseudonym from public.profiles where id = new.challenger_id),
    'friend', public._are_friends(new.challenger_id, new.opponent_id), 'expires_at', new.expires_at));
  return null;
end $$;
create trigger duels_notify after insert on public.duels for each row execute function public._duels_notify();

-- ---------------------------------------------------------------------------
-- Messages privés (entre amis) et réactions
-- ---------------------------------------------------------------------------
create function public._message_json(m public.direct_messages, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'mine', m.sender_id = p_me, 'created_at', m.created_at, 'read_at', m.read_at,
    'hidden', m.moderation_status = 'hidden',
    'body', case when m.moderation_status = 'visible' then m.body end,
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('emoji', r.emoji, 'mine', r.player_id = p_me) order by r.created_at)
                           from public.message_reactions r where r.message_id = m.id), '[]'))
$$;

create function public.messages_conversations() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  return jsonb_build_object('enabled', public._messaging_enabled(), 'conversations', coalesce((
    select jsonb_agg(public._player_card(o, v_me) || jsonb_build_object(
             'friend', public._are_friends(o, v_me),
             'last', public._message_json(last_m, v_me),
             'unread', (select count(*) from public.direct_messages where sender_id = o and recipient_id = v_me and read_at is null
                        and moderation_status = 'visible'))
           order by (last_m).created_at desc)
    from (select distinct on (o) o, m as last_m
          from public.direct_messages m, lateral (select case when m.sender_id = v_me then m.recipient_id else m.sender_id end as o) x
          where v_me in (m.sender_id, m.recipient_id) and not public._blocked_between(v_me, o)
          order by o, m.created_at desc) c), '[]'));
end $$;

create function public.messages_thread(p_pseudonym text, p_limit integer default 50) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  v_o  uuid := public._player_by_pseudonym(v_me, p_pseudonym);
begin
  update public.direct_messages set read_at = now() where sender_id = v_o and recipient_id = v_me and read_at is null;
  update public.notifications set read_at = now()
  where player_id = v_me and kind = 'message' and read_at is null and data ->> 'pseudonym' = (select pseudonym from public.profiles where id = v_o);
  return jsonb_build_object(
    'enabled', public._messaging_enabled(),
    'player', public._player_card(v_o, v_me),
    'friend', public._are_friends(v_me, v_o),
    'messages', coalesce((select jsonb_agg(public._message_json(m, v_me) order by m.created_at)
                          from (select * from public.direct_messages
                                where least(sender_id, recipient_id) = least(v_me, v_o) and greatest(sender_id, recipient_id) = greatest(v_me, v_o)
                                order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) m), '[]'));
end $$;

create function public.message_send(p_pseudonym text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me  uuid := public._me_social();
  v_o   uuid;
  v_msg public.direct_messages;
begin
  if not public._messaging_enabled() then raise exception 'messaging_disabled' using errcode = '55000'; end if;
  v_o := public._player_by_pseudonym(v_me, p_pseudonym);
  if not public._are_friends(v_me, v_o) then raise exception 'not_friends' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 500 then raise exception 'invalid_request' using errcode = '22023'; end if;
  -- Anti-abus (technique) : 20 messages par minute au plus.
  if (select count(*) from public.direct_messages where sender_id = v_me and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'rate_limited' using errcode = '55000';
  end if;
  insert into public.direct_messages (sender_id, recipient_id, body) values (v_me, v_o, btrim(p_body)) returning * into v_msg;
  -- Une seule notification non lue par conversation.
  if not exists (select 1 from public.notifications where player_id = v_o and kind = 'message' and read_at is null
                 and data ->> 'pseudonym' = (select pseudonym from public.profiles where id = v_me)) then
    perform public._notify(v_o, 'message', jsonb_build_object('pseudonym', (select pseudonym from public.profiles where id = v_me)));
  end if;
  return public._message_json(v_msg, v_me);
end $$;

create function public.message_react(p_message_id uuid, p_emoji text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  v_m  public.direct_messages;
begin
  select * into v_m from public.direct_messages where id = p_message_id and v_me in (sender_id, recipient_id);
  if v_m.id is null or v_m.moderation_status <> 'visible'
     or public._blocked_between(v_m.sender_id, v_m.recipient_id) then
    raise exception 'message_not_found' using errcode = 'P0002';
  end if;
  if p_emoji is null then
    delete from public.message_reactions where message_id = v_m.id and player_id = v_me;
  else
    if p_emoji not in ('👍', '❤️', '😂', '😮', '🎉', '🔥') then raise exception 'invalid_request' using errcode = '22023'; end if;
    insert into public.message_reactions (message_id, player_id, emoji) values (v_m.id, v_me, p_emoji)
    on conflict (message_id, player_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
  return public._message_json(v_m, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
create function public.notifications_list(p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  return jsonb_build_object(
    'unread', (select count(*) from public.notifications where player_id = v_me and read_at is null),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'data', data, 'created_at', created_at, 'read', read_at is not null)
                                        order by created_at desc)
                       from (select * from public.notifications where player_id = v_me
                             order by created_at desc limit least(greatest(coalesce(p_limit, 30), 1), 100)) n), '[]'));
end $$;

create function public.notifications_mark_read(p_ids uuid[] default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  update public.notifications set read_at = now()
  where player_id = v_me and read_at is null and (p_ids is null or id = any (p_ids));
  return jsonb_build_object('unread', (select count(*) from public.notifications where player_id = v_me and read_at is null));
end $$;

-- ---------------------------------------------------------------------------
-- Signalements
-- ---------------------------------------------------------------------------
create function public.report_create(p_kind text, p_target text, p_reason text, p_details text default null) returns jsonb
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
  elsif p_kind = 'message' then
    select id, sender_id, body into v_id, v_player, v_excerpt from public.direct_messages
    where id = (case when p_target ~* '^[0-9a-f-]{36}$' then p_target::uuid end) and recipient_id = v_me;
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

-- ---------------------------------------------------------------------------
-- Questions : commentaires, notes, suggestions
-- ---------------------------------------------------------------------------
create function public.question_feedback(p_question_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  if not public._has_answered(v_me, p_question_id) then raise exception 'question_not_answered' using errcode = '42501'; end if;
  return jsonb_build_object(
    'question_id', p_question_id,
    'my_rating', (select rating from public.question_ratings where question_id = p_question_id and player_id = v_me),
    'rating_avg', (select round(avg(rating), 1) from public.question_ratings where question_id = p_question_id),
    'rating_count', (select count(*) from public.question_ratings where question_id = p_question_id),
    'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'pseudonym', p.pseudonym, 'body', c.body,
                                                              'created_at', c.created_at, 'mine', c.player_id = v_me) order by c.created_at desc)
                          from (select * from public.question_comments where question_id = p_question_id and status = 'visible'
                                order by created_at desc limit 50) c
                          join public.profiles p on p.id = c.player_id
                          where not public._blocked_between(v_me, c.player_id)), '[]'),
    'my_open_suggestions', (select count(*) from public.question_suggestions where player_id = v_me and question_id = p_question_id and status = 'open'));
end $$;

-- Questions d'une partie terminée (pour noter, commenter ou suggérer une correction).
create function public.quiz_attempt_review(p_attempt_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  if not exists (select 1 from public.quiz_attempts where id = p_attempt_id and player_id = v_me and status <> 'in_progress') then
    raise exception 'attempt_not_found' using errcode = 'P0002';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'position', aq.position, 'question_id', aq.question_id,
             'prompt', jsonb_build_object('fr', q.prompt_fr, 'en', q.prompt_en),
             'is_correct', aq.is_correct,
             'my_rating', (select rating from public.question_ratings r where r.question_id = aq.question_id and r.player_id = v_me))
           order by aq.position)
    from public.quiz_attempt_questions aq join public.questions q on q.id = aq.question_id
    where aq.attempt_id = p_attempt_id and aq.answered_at is not null), '[]');
end $$;

create function public.question_rate(p_question_id uuid, p_rating integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  if not public._has_answered(v_me, p_question_id) then raise exception 'question_not_answered' using errcode = '42501'; end if;
  if p_rating not between 1 and 5 then raise exception 'invalid_request' using errcode = '22023'; end if;
  insert into public.question_ratings (question_id, player_id, rating) values (p_question_id, v_me, p_rating)
  on conflict (question_id, player_id) do update set rating = excluded.rating, updated_at = now();
  return public.question_feedback(p_question_id);
end $$;

create function public.question_comment_add(p_question_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public._me_social();
begin
  if not public._has_answered(v_me, p_question_id) then raise exception 'question_not_answered' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 500 then raise exception 'invalid_request' using errcode = '22023'; end if;
  if (select count(*) from public.question_comments where player_id = v_me and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'rate_limited' using errcode = '55000';
  end if;
  insert into public.question_comments (question_id, player_id, body) values (p_question_id, v_me, btrim(p_body));
  return public.question_feedback(p_question_id);
end $$;

create function public.question_comment_delete(p_comment_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  v_q  uuid;
begin
  delete from public.question_comments where id = p_comment_id and player_id = v_me returning question_id into v_q;
  if v_q is null then raise exception 'comment_not_found' using errcode = 'P0002'; end if;
  return public.question_feedback(v_q);
end $$;

create function public.suggestion_create(p_kind text, p_question_id uuid, p_category_key text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public._me_social();
  v_id uuid;
begin
  if p_kind = 'correction' then
    if p_question_id is null or not public._has_answered(v_me, p_question_id) then
      raise exception 'question_not_answered' using errcode = '42501';
    end if;
  elsif p_kind = 'new_question' then
    if p_category_key is not null and not exists (select 1 from public.quiz_categories where key = p_category_key) then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
  else
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 10 and 1000 then raise exception 'invalid_request' using errcode = '22023'; end if;
  if (select count(*) from public.question_suggestions where player_id = v_me and status = 'open') >= 10 then
    raise exception 'too_many_suggestions' using errcode = '55000';
  end if;
  insert into public.question_suggestions (player_id, kind, question_id, category_key, body)
  values (v_me, p_kind, case when p_kind = 'correction' then p_question_id end, case when p_kind = 'new_question' then p_category_key end, btrim(p_body))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'status', 'open');
end $$;

create function public.my_suggestions() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._me();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'question_id', question_id, 'category_key', category_key,
                                                       'body', body, 'status', status, 'review_note', review_note,
                                                       'created_at', created_at, 'reviewed_at', reviewed_at) order by created_at desc)
                   from public.question_suggestions where player_id = v_me), '[]');
end $$;

-- ---------------------------------------------------------------------------
-- Classement entre amis : portée « friends » (le joueur et ses amis).
-- ---------------------------------------------------------------------------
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
  if p_scope not in ('national', 'regional', 'friends') or p_period not in ('weekly', 'season', 'all_time') then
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
      and (p_scope <> 'friends' or pr.id = v_me or public._are_friends(pr.id, v_me))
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

-- ---------------------------------------------------------------------------
-- Back-office : modération
-- ---------------------------------------------------------------------------
create function public.admin_social_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'messaging_enabled', public._messaging_enabled(),
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'open_suggestions', (select count(*) from public.question_suggestions where status = 'open'),
    'active_restrictions', (select count(*) from public.social_restrictions where until > now()),
    'hidden_comments', (select count(*) from public.question_comments where status = 'hidden'));
end $$;

create function public.admin_reports_list(p_status text default 'open') returns jsonb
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
                                 when 'message' then (select moderation_status = 'hidden' from public.direct_messages where id = r.target_id)
                                 when 'question_comment' then (select status = 'hidden' from public.question_comments where id = r.target_id) end)
           order by r.created_at)
    from (select * from public.reports where status = p_status order by created_at limit 200) r), '[]');
end $$;

create function public.admin_report_resolve(p_id uuid, p_decision text, p_note text default null, p_restrict_days integer default null)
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
    if v_r.target_kind = 'message' then
      update public.direct_messages set moderation_status = 'hidden' where id = v_r.target_id;
    elsif v_r.target_kind = 'question_comment' then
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

create function public.admin_restrictions_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('pseudonym', p.pseudonym, 'until', s.until, 'reason', s.reason, 'created_at', s.created_at)
                                    order by s.until desc)
                   from public.social_restrictions s join public.profiles p on p.id = s.player_id where s.until > now()), '[]');
end $$;

create function public.admin_restriction_lift(p_pseudonym text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.social_restrictions s using public.profiles p
  where p.id = s.player_id and lower(p.pseudonym) = lower(btrim(coalesce(p_pseudonym, '')));
  if not found then raise exception 'player_not_found' using errcode = 'P0002'; end if;
  return jsonb_build_object('status', 'lifted');
end $$;

create function public.admin_question_comments(p_status text default 'visible', p_question_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status not in ('visible', 'hidden') then raise exception 'invalid_request' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'question_id', c.question_id, 'prompt_fr', q.prompt_fr, 'pseudonym', p.pseudonym,
                                        'body', c.body, 'status', c.status, 'created_at', c.created_at) order by c.created_at desc)
    from (select * from public.question_comments where status = p_status and (p_question_id is null or question_id = p_question_id)
          order by created_at desc limit 200) c
    join public.questions q on q.id = c.question_id join public.profiles p on p.id = c.player_id), '[]');
end $$;

create function public.admin_question_comment_set_status(p_id uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c public.question_comments;
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status not in ('visible', 'hidden') then raise exception 'invalid_request' using errcode = '22023'; end if;
  update public.question_comments set status = p_status where id = p_id returning * into v_c;
  if v_c.id is null then raise exception 'comment_not_found' using errcode = 'P0002'; end if;
  perform public._audit('question_comments.' || p_status, 'question_comments', p_id::text, jsonb_build_object('question_id', v_c.question_id));
  if p_status = 'hidden' then
    perform public._notify(v_c.player_id, 'content_hidden', jsonb_build_object('kind', 'question_comment'));
  end if;
  return jsonb_build_object('id', p_id, 'status', p_status);
end $$;

create function public.admin_suggestions_list(p_status text default 'open') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status not in ('open', 'accepted', 'rejected') then raise exception 'invalid_request' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'question_id', s.question_id, 'prompt_fr', q.prompt_fr,
                                        'category_key', s.category_key, 'body', s.body, 'status', s.status, 'review_note', s.review_note,
                                        'pseudonym', p.pseudonym, 'created_at', s.created_at, 'reviewed_at', s.reviewed_at)
                     order by s.created_at)
    from (select * from public.question_suggestions where status = p_status order by created_at limit 200) s
    join public.profiles p on p.id = s.player_id left join public.questions q on q.id = s.question_id), '[]');
end $$;

create function public.admin_suggestion_review(p_id uuid, p_status text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_s public.question_suggestions;
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status not in ('accepted', 'rejected') or char_length(coalesce(p_note, '')) > 500 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  update public.question_suggestions set status = p_status, review_note = nullif(btrim(coalesce(p_note, '')), ''),
         reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_id and status = 'open' returning * into v_s;
  if v_s.id is null then raise exception 'suggestion_not_found' using errcode = 'P0002'; end if;
  perform public._notify(v_s.player_id, 'suggestion_reviewed', jsonb_build_object('status', p_status, 'kind', v_s.kind, 'note', v_s.review_note));
  return jsonb_build_object('id', p_id, 'status', p_status);
end $$;

-- Retours des joueurs par question (notes et commentaires), les moins bien notées d'abord.
create function public.admin_question_feedback() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x order by (x ->> 'rating_avg')::numeric nulls last, (x ->> 'rating_count')::int desc)
    from (select jsonb_build_object('question_id', q.id, 'prompt_fr', q.prompt_fr, 'category_key', q.category_key,
                                    'rating_avg', (select round(avg(rating), 2) from public.question_ratings where question_id = q.id),
                                    'rating_count', (select count(*) from public.question_ratings where question_id = q.id),
                                    'comment_count', (select count(*) from public.question_comments where question_id = q.id and status = 'visible'),
                                    'open_corrections', (select count(*) from public.question_suggestions where question_id = q.id and status = 'open')) x
          from public.questions q
          where exists (select 1 from public.question_ratings where question_id = q.id)
             or exists (select 1 from public.question_comments where question_id = q.id)
             or exists (select 1 from public.question_suggestions where question_id = q.id and status = 'open')
          limit 500) t), '[]');
end $$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['_messaging_enabled()', '_are_friends(uuid, uuid)', '_blocked_between(uuid, uuid)', '_online(uuid)',
                           '_notify(uuid, text, jsonb)', '_me_social()', '_player_by_pseudonym(uuid, text)', '_has_answered(uuid, uuid)',
                           '_player_card(uuid, uuid)', '_duels_social()', '_duels_notify()', '_message_json(public.direct_messages, uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['presence_ping()', 'players_search(text)', 'public_profile(text)', 'friends_overview()', 'friend_request(text)',
                           'friend_respond(uuid, boolean)', 'friend_cancel(uuid)', 'friend_remove(text)', 'player_block(text)',
                           'player_unblock(text)', 'messages_conversations()', 'messages_thread(text, integer)', 'message_send(text, text)',
                           'message_react(uuid, text)', 'notifications_list(integer)', 'notifications_mark_read(uuid[])',
                           'report_create(text, text, text, text)', 'question_feedback(uuid)', 'question_rate(uuid, integer)',
                           'question_comment_add(uuid, text)', 'question_comment_delete(uuid)', 'suggestion_create(text, uuid, text, text)',
                           'my_suggestions()', 'quiz_attempt_review(uuid)', 'admin_social_status()', 'admin_reports_list(text)', 'admin_report_resolve(uuid, text, text, integer)',
                           'admin_restrictions_list()', 'admin_restriction_lift(text)', 'admin_question_comments(text, uuid)',
                           'admin_question_comment_set_status(uuid, text)', 'admin_suggestions_list(text)', 'admin_suggestion_review(uuid, text, text)',
                           'admin_question_feedback()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
