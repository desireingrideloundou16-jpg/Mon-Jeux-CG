-- Migration complémentaire 0026 : cadre publicitaire indépendant de la régie.
--
-- Principes (aucun fournisseur n'est choisi ici) :
--   * TOUT est désactivé tant que ad_rules.provider est vide ET que l'emplacement n'a pas de
--     plafond défini : aucune publicité ne peut être proposée ni récompensée ;
--   * le joueur ne déclare JAMAIS lui-même avoir vu une publicité : la récompense exige une
--     vérification enregistrée par le serveur (rappel signé de la régie, reçu par une fonction
--     Edge qui seule détient la clé service_role) ;
--   * une séance publicitaire (identifiant à usage unique transmis à la régie) relie le rappel
--     au joueur : un rappel sans séance valide, expirée, d'une autre régie ou déjà utilisé est
--     refusé ; un même rappel rejoué ne crée rien de plus ;
--   * une récompense au plus par séance (clé d'idempotence), plafonds quotidiens par emplacement,
--     intervalle minimal entre deux interstitielles ;
--   * journal : séances (proposées), vérifications (vues), récompenses (grand livre existant).
-- Le flux existant « vie contre publicité » (ad_life_claim) est conservé tel quel.

insert into public.app_settings (key, value, description) values
  ('ad_placements', '{
     "rewarded_life":  {"daily_cap": null},
     "rewarded_coins": {"daily_cap": null, "coins": null},
     "rewarded_aid":   {"daily_cap": null, "item": null},
     "interstitial":   {"daily_cap": null, "min_interval_seconds": null},
     "native":         {"slots": []}
   }',
   'Emplacements publicitaires : valeurs NON DÉFINIES (null = emplacement fermé). Actifs seulement si ad_rules.provider est renseigné. Récompenses : vie, Quiz Coins, aide (fifty_fifty ou hint).')
on conflict (key) do nothing;

create table public.ad_sessions (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references public.profiles (id) on delete cascade,
  placement   text not null check (placement in ('rewarded_life', 'rewarded_coins', 'rewarded_aid', 'interstitial')),
  provider    text not null check (char_length(provider) between 2 and 40),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '30 minutes',
  rewarded_at timestamptz
);
create index ad_sessions_player_idx on public.ad_sessions (player_id, placement, created_at desc);
alter table public.ad_sessions enable row level security;
comment on table public.ad_sessions is
  'Séances publicitaires (publicité proposée au joueur). Aucune lecture directe : fonctions uniquement.';

alter table public.ad_verifications add column session_id uuid unique references public.ad_sessions (id) on delete cascade;

-- Configuration d'un emplacement s'il est réellement ouvert (null sinon).
create function public._ad_placement(p_placement text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c jsonb := (select value -> p_placement from public.app_settings where key = 'ad_placements');
begin
  if public._ad_provider() is null or c is null then return null; end if;
  if p_placement = 'interstitial' then
    if jsonb_typeof(c -> 'daily_cap') <> 'number' or (c ->> 'daily_cap')::integer <= 0
       or jsonb_typeof(c -> 'min_interval_seconds') <> 'number' then return null; end if;
  elsif p_placement in ('rewarded_life', 'rewarded_coins', 'rewarded_aid') then
    if jsonb_typeof(c -> 'daily_cap') <> 'number' or (c ->> 'daily_cap')::integer <= 0 then return null; end if;
    if p_placement = 'rewarded_coins' and (jsonb_typeof(c -> 'coins') <> 'number' or (c ->> 'coins')::integer <= 0) then return null; end if;
    if p_placement = 'rewarded_aid' and coalesce(c ->> 'item', '') not in (select key from public.item_catalog) then return null; end if;
  else
    return null;
  end if;
  return c;
end $$;

-- Utilisations du jour (récompenses accordées, ou interstitielles affichées).
create function public._ad_used_today(p_player uuid, p_placement text) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.ad_sessions
  where player_id = p_player and placement = p_placement and created_at > now() - interval '1 day'
    and (p_placement = 'interstitial' or rewarded_at is not null)
$$;

-- État des emplacements pour le joueur (rien n'est ouvert sans régie).
create function public.ad_placements_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
  p    text;
  c    jsonb;
  out  jsonb := '{}';
begin
  foreach p in array array['rewarded_life', 'rewarded_coins', 'rewarded_aid', 'interstitial'] loop
    c := public._ad_placement(p);
    out := out || jsonb_build_object(p, jsonb_build_object(
      'enabled', c is not null,
      'daily_cap', (c ->> 'daily_cap')::integer,
      'used_today', public._ad_used_today(v_me, p),
      'reward', case p when 'rewarded_life' then jsonb_build_object('lives', 1)
                       when 'rewarded_coins' then jsonb_build_object('coins', (c ->> 'coins')::integer)
                       when 'rewarded_aid' then jsonb_build_object('item', c ->> 'item') end));
  end loop;
  return jsonb_build_object('provider', public._ad_provider(), 'placements', out,
    'native_slots', case when public._ad_provider() is null then '[]'::jsonb
                         else coalesce((select value -> 'native' -> 'slots' from public.app_settings where key = 'ad_placements'), '[]') end);
end $$;

-- Ouverture d'une séance (avant d'afficher la publicité) : plafonds et intervalle vérifiés ici.
create function public.ad_session_start(p_placement text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me   uuid := public._me();
  c      jsonb := public._ad_placement(p_placement);
  v_last timestamptz;
  v_id   uuid;
begin
  if c is null then raise exception 'ads_disabled' using errcode = '55000'; end if;
  perform pg_advisory_xact_lock(hashtext('ads:' || v_me));
  if public._ad_used_today(v_me, p_placement) >= (c ->> 'daily_cap')::integer then
    raise exception 'ad_daily_cap' using errcode = '55000';
  end if;
  -- Anti-abus : au plus 10 séances ouvertes par heure et par emplacement.
  if (select count(*) from public.ad_sessions where player_id = v_me and placement = p_placement
        and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'rate_limited' using errcode = '55000';
  end if;
  if p_placement = 'interstitial' then
    select max(created_at) into v_last from public.ad_sessions where player_id = v_me and placement = 'interstitial';
    if v_last is not null and v_last > now() - make_interval(secs => (c ->> 'min_interval_seconds')::integer) then
      raise exception 'ad_too_soon' using errcode = '55000';
    end if;
  end if;
  insert into public.ad_sessions (player_id, placement, provider) values (v_me, p_placement, public._ad_provider())
  returning id into v_id;
  return jsonb_build_object('session_id', v_id, 'provider', public._ad_provider(), 'placement', p_placement);
end $$;

-- Rappel de la régie, vérifié (signature) par la fonction Edge : SERVICE_ROLE UNIQUEMENT.
-- Idempotent : un même événement rejoué renvoie la même vérification.
create function public.ad_record_verification(p_provider text, p_event_id text, p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_s  public.ad_sessions;
  v_id uuid;
begin
  if public._ad_provider() is null or p_provider is distinct from public._ad_provider() then
    raise exception 'ads_disabled' using errcode = '55000';
  end if;
  if p_event_id is null or char_length(p_event_id) not between 1 and 200 then
    raise exception 'invalid_event' using errcode = '22023';
  end if;
  select id into v_id from public.ad_verifications where provider = p_provider and provider_event_id = p_event_id;
  if v_id is not null then
    return jsonb_build_object('verification_id', v_id, 'duplicate', true);
  end if;
  select * into v_s from public.ad_sessions where id = p_session_id for update;
  if v_s.id is null or v_s.provider <> p_provider or v_s.placement = 'interstitial' then
    raise exception 'ad_session_invalid' using errcode = 'P0002';
  end if;
  if v_s.expires_at < now() then raise exception 'ad_session_expired' using errcode = '55000'; end if;
  if exists (select 1 from public.ad_verifications where session_id = v_s.id) then
    raise exception 'ad_already_used' using errcode = '55000';
  end if;
  insert into public.ad_verifications (player_id, provider, provider_event_id, session_id)
  values (v_s.player_id, p_provider, p_event_id, v_s.id) returning id into v_id;
  return jsonb_build_object('verification_id', v_id, 'duplicate', false);
end $$;

-- Récompense d'une séance vérifiée (une seule fois, quel que soit le nombre d'appels).
create function public.ad_reward_claim(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public._me();
  v_s     public.ad_sessions;
  v_v     public.ad_verifications;
  c       jsonb;
  v_lives public.player_lives;
begin
  perform pg_advisory_xact_lock(hashtext('ads:' || v_me));
  select * into v_s from public.ad_sessions where id = p_session_id and player_id = v_me for update;
  if v_s.id is null then raise exception 'ad_session_invalid' using errcode = 'P0002'; end if;
  if v_s.rewarded_at is not null then raise exception 'ad_already_used' using errcode = '55000'; end if;
  c := public._ad_placement(v_s.placement);
  if c is null then raise exception 'ads_disabled' using errcode = '55000'; end if;
  select * into v_v from public.ad_verifications where session_id = v_s.id and consumed_at is null for update;
  if v_v.id is null then raise exception 'ad_not_verified' using errcode = 'P0002'; end if;
  if public._ad_used_today(v_me, v_s.placement) >= (c ->> 'daily_cap')::integer then
    raise exception 'ad_daily_cap' using errcode = '55000';
  end if;
  if v_s.placement = 'rewarded_life' then
    v_lives := public._lives_settle(v_me);
    if v_lives.lives >= public._cfg_int('lives_rules', 'max', 3) then raise exception 'lives_full' using errcode = '55000'; end if;
    update public.player_lives set lives = lives + 1, updated_at = now() where player_id = v_me;
  elsif v_s.placement = 'rewarded_coins' then
    perform public._grant(v_me, 0, (c ->> 'coins')::integer, null, 'ad_reward', 'ad_session', v_s.id::text, 'ad:' || v_s.id);
  elsif v_s.placement = 'rewarded_aid' then
    perform public._grant(v_me, 0, 0, jsonb_build_object(c ->> 'item', 1), 'ad_reward', 'ad_session', v_s.id::text, 'ad:' || v_s.id);
  end if;
  update public.ad_verifications set consumed_at = now() where id = v_v.id;
  update public.ad_sessions set rewarded_at = now() where id = v_s.id;
  return jsonb_build_object('status', 'ok', 'placement', v_s.placement,
    'lives', public._lives_json(public._lives_settle(v_me)));
end $$;

do $$
declare f text;
begin
  foreach f in array array['_ad_placement(text)', '_ad_used_today(uuid, text)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['ad_placements_status()', 'ad_session_start(text)', 'ad_reward_claim(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
-- Le rappel de la régie n'est JAMAIS appelable par un client.
revoke execute on function public.ad_record_verification(text, text, uuid) from public, anon, authenticated;
grant execute on function public.ad_record_verification(text, text, uuid) to service_role;
