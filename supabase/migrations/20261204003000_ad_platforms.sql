-- =============================================================================
-- 0030 — Publicité : deux plateformes (jeu web, application Android), audience et
-- protection des enfants, formats bannière / natif, journal publicitaire et revenus.
--
-- Complète 0018, 0026 et 0028 sans les modifier ; même système de récompenses (séances,
-- rappel signé de la régie, ad_reward_claim, grand livre). Rien n'est activé :
--   * ad_platforms : une régie PAR PLATEFORME, vide → plateforme fermée. Le web garde aussi
--     l'ancien réglage ad_rules.provider (compatibilité 0026) ;
--   * ad_audience_rules.audience vide → AUCUNE publicité, quelle que soit la plateforme :
--     l'audience déclarée sur Google Play (enfants, mixte, adultes) doit être décidée avant ;
--   * audience mixte : écran d'âge neutre obligatoire avant toute séance ; âge inconnu ou
--     enfant → traitement « enfant » (publicités non personnalisées, contenu tous publics) ;
--   * mode « test » par défaut sur chaque plateforme : identifiants de test côté client ;
--     le passage en « production » est un réglage distinct, décidé par une personne.
-- Le serveur reste seul juge : régie de la plateforme, audience, plafonds, délais, moment
-- (jamais pendant une partie ni un duel en direct), récompense annoncée puis créditée une
-- seule fois après vérification. Le journal des événements déclarés par l'appareil sert
-- UNIQUEMENT aux statistiques, jamais à une récompense. Aucun revenu n'est calculé : seuls
-- les relevés importés de la régie (service_role) sont affichés.
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

insert into public.app_settings (key, value, description) values
  ('ad_platforms', '{"web": {"provider": null, "mode": "test"}, "android": {"provider": null, "mode": "test"}}',
   'Régie publicitaire par plateforme (web, android) : provider vide = plateforme fermée. mode = test (identifiants de test, '
   'par défaut) ou production (décision explicite). Web : ad_rules.provider reste accepté (compatibilité).'),
  ('ad_audience_rules', '{"audience": null, "max_content_rating": "T", "personalized_min_age_band": null}',
   'Audience déclarée sur Google Play : children, mixed ou adults ; vide = AUCUNE publicité. mixed : écran d''âge neutre '
   'obligatoire. Enfant ou âge inconnu : non personnalisé, contenu G. max_content_rating (G, PG, T, MA) pour les autres. '
   'personalized_min_age_band (16_17 ou 18_plus) : tranche minimale pour une publicité personnalisée ; vide = jamais.')
on conflict (key) do nothing;

-- Nouveaux réglages d'emplacements, ajoutés sans toucher aux valeurs existantes.
update public.app_settings set value =
  jsonb_build_object('banner', '{"screens": []}'::jsonb) || value
  || jsonb_build_object('rewarded_aid', coalesce(value -> 'rewarded_aid', '{}') || jsonb_build_object('items', coalesce(value -> 'rewarded_aid' -> 'items', '[]')))
  || jsonb_build_object('interstitial', coalesce(value -> 'interstitial', '{}')
       || jsonb_build_object('every_n_transitions', coalesce(value -> 'interstitial' -> 'every_n_transitions', 'null'::jsonb)))
 where key = 'ad_placements';
update public.app_settings set description =
  'Emplacements publicitaires : valeurs NON DÉFINIES (null ou vide = fermé). Récompensées : vie (sans dépasser le maximum), '
  'Quiz Coins (coins), aides (items : fifty_fifty, hint ; item = ancien réglage). Interstitielle : daily_cap, '
  'min_interval_seconds, every_n_transitions (appliqué par le client). Bannière (banner.screens) et native (native.slots) : '
  'écrans autorisés parmi home, menu, map, shop, results ; jamais pendant une question ni un duel.'
 where key = 'ad_placements';

-- Tranche d'âge déclarée par le joueur (écran d'âge neutre ; une seule déclaration).
create table public.player_ad_profiles (
  player_id   uuid primary key references public.profiles (id) on delete cascade,
  age_band    text not null check (age_band in ('under_13', '13_15', '16_17', '18_plus')),
  declared_at timestamptz not null default now()
);
alter table public.player_ad_profiles enable row level security;
comment on table public.player_ad_profiles is
  'Tranche d''âge déclarée pour la publicité (écran neutre). Aucune lecture directe : fonctions uniquement.';

alter table public.ad_sessions
  add column platform text not null default 'web' check (platform in ('web', 'android')),
  add column reward_item text references public.item_catalog (key),
  add column trigger text check (trigger in ('results', 'between_destinations', 'sequence_end'));

-- Journal publicitaire déclaré par l'appareil (statistiques seulement, jamais une récompense).
create table public.ad_events (
  id         bigint generated always as identity primary key,
  player_id  uuid not null references public.profiles (id) on delete cascade,
  platform   text not null check (platform in ('web', 'android')),
  provider   text not null,
  placement  text not null check (placement in ('rewarded_life', 'rewarded_coins', 'rewarded_aid', 'interstitial', 'banner', 'native')),
  event      text not null check (event in ('impression', 'video_started', 'video_completed', 'interstitial_shown', 'error')),
  session_id uuid references public.ad_sessions (id) on delete set null,
  screen     text check (screen in ('home', 'menu', 'map', 'shop', 'results')),
  code       text check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  day        date not null,
  created_at timestamptz not null default now()
);
create index ad_events_day_idx on public.ad_events (day, platform, event);
create index ad_events_player_day_idx on public.ad_events (player_id, day);
alter table public.ad_events enable row level security;
comment on table public.ad_events is
  'Événements publicitaires DÉCLARÉS par l''appareil (impressions, vidéos commencées / terminées, erreurs) : statistiques '
  'seulement. Les récompenses ne dépendent que des rappels signés de la régie (ad_verifications).';

-- Relevés de revenus fournis par la régie (import service_role) : jamais calculés ni estimés ici.
create table public.ad_revenue_reports (
  id                bigint generated always as identity primary key,
  provider          text not null check (char_length(provider) between 2 and 40),
  platform          text not null check (platform in ('web', 'android')),
  day               date not null,
  ad_format         text not null check (ad_format in ('rewarded', 'interstitial', 'banner', 'native', 'all')),
  impressions       bigint check (impressions >= 0),
  earnings_micros   bigint not null check (earnings_micros >= 0),
  currency          text not null check (currency ~ '^[A-Z]{3}$'),
  source            text not null check (char_length(source) between 2 and 80),
  imported_at       timestamptz not null default now(),
  unique (provider, platform, day, ad_format, currency)
);
alter table public.ad_revenue_reports enable row level security;

-- ---------------------------------------------------------------------------
-- Réglages
-- ---------------------------------------------------------------------------
create function public._ad_platform_ok(p_platform text) returns boolean
language sql immutable set search_path = '' as $$
  select p_platform in ('web', 'android')
$$;

-- Régie de la plateforme (web : aussi l'ancien ad_rules.provider).
create function public._ad_platform_provider(p_platform text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select nullif(btrim(value -> p_platform ->> 'provider'), '') from public.app_settings where key = 'ad_platforms'),
    case when p_platform = 'web' then public._ad_provider() end)
$$;

create function public._ad_platform_mode(p_platform text) returns text
language sql stable security definer set search_path = '' as $$
  select case when (select value -> p_platform ->> 'mode' from public.app_settings where key = 'ad_platforms') = 'production'
              then 'production' else 'test' end
$$;

create function public._ad_audience() returns text
language sql stable security definer set search_path = '' as $$
  select case when value ->> 'audience' in ('children', 'mixed', 'adults') then value ->> 'audience' end
  from public.app_settings where key = 'ad_audience_rules'
$$;

-- Écrans où une bannière ou une publicité native peut apparaître (jamais quiz ni duel).
create function public._ad_display_screens() returns text[]
language sql immutable set search_path = '' as $$
  select array['home', 'menu', 'map', 'shop', 'results']
$$;

-- Configuration d'un emplacement pour une plateforme, s'il est réellement ouvert (null sinon).
create function public._ad_placement_for(p_placement text, p_platform text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c jsonb := (select value -> p_placement from public.app_settings where key = 'ad_placements');
begin
  if not public._ad_platform_ok(p_platform) or public._ad_platform_provider(p_platform) is null
     or public._ad_audience() is null or c is null then
    return null;
  end if;
  if p_placement = 'interstitial' then
    if jsonb_typeof(c -> 'daily_cap') <> 'number' or (c ->> 'daily_cap')::integer <= 0
       or jsonb_typeof(c -> 'min_interval_seconds') <> 'number' then return null; end if;
  elsif p_placement in ('rewarded_life', 'rewarded_coins', 'rewarded_aid') then
    if jsonb_typeof(c -> 'daily_cap') <> 'number' or (c ->> 'daily_cap')::integer <= 0 then return null; end if;
    if p_placement = 'rewarded_coins' and (jsonb_typeof(c -> 'coins') <> 'number' or (c ->> 'coins')::integer <= 0) then return null; end if;
    if p_placement = 'rewarded_aid' and cardinality(public._ad_aid_items(c)) = 0 then return null; end if;
  elsif p_placement in ('banner', 'native') then
    if cardinality(public._ad_screens(c, p_placement)) = 0 then return null; end if;
  else
    return null;
  end if;
  return c;
end $$;

-- Aides proposables : items (liste) ou ancien item, limités au catalogue actif.
create function public._ad_aid_items(c jsonb) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct k order by k), '{}') from (
    select jsonb_array_elements_text(case when jsonb_typeof(c -> 'items') = 'array' then c -> 'items' else '[]' end) k
    union select c ->> 'item' where c ->> 'item' is not null) x
  where k in (select key from public.item_catalog where is_active)
$$;

-- Écrans configurés pour une bannière (screens) ou une native (slots), filtrés par la liste autorisée.
create function public._ad_screens(c jsonb, p_placement text) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct s order by s), '{}')
  from jsonb_array_elements_text(case when jsonb_typeof(c -> case p_placement when 'banner' then 'screens' else 'slots' end) = 'array'
                                      then c -> case p_placement when 'banner' then 'screens' else 'slots' end else '[]' end) s
  where s = any (public._ad_display_screens())
$$;

-- Compatibilité 0026 : emplacement du web.
create or replace function public._ad_placement(p_placement text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._ad_placement_for(p_placement, 'web')
$$;

-- Traitement publicitaire du joueur (paramètres à transmettre au SDK de la plateforme).
create function public._ad_treatment(p_player uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_aud    text := public._ad_audience();
  v_rules  jsonb := (select value from public.app_settings where key = 'ad_audience_rules');
  v_band   text := (select age_band from public.player_ad_profiles where player_id = p_player);
  v_bands  text[] := array['under_13', '13_15', '16_17', '18_plus'];
  v_child  boolean;
  v_minor  boolean;
  v_min    text := v_rules ->> 'personalized_min_age_band';
begin
  -- Enfant : audience « enfants », ou âge inconnu / moins de 13 ans dans une audience mixte.
  v_child := v_aud = 'children' or (v_aud = 'mixed' and (v_band is null or v_band = 'under_13'));
  v_minor := v_child or v_band in ('13_15', '16_17');
  return jsonb_build_object(
    'audience', v_aud,
    'age_band', v_band,
    'age_gate_required', v_aud = 'mixed' and v_band is null,
    'child_directed', v_child,
    'under_age_of_consent', not v_child and v_band in ('13_15', '16_17'),
    'max_ad_content_rating', case when v_minor then 'G'
                                  when v_rules ->> 'max_content_rating' in ('G', 'PG', 'T', 'MA') then v_rules ->> 'max_content_rating'
                                  else 'G' end,
    -- Personnalisé seulement hors enfants, si la tranche le permet ; le consentement (CMP) reste exigé côté appareil.
    'personalized_allowed', coalesce(not v_child and v_aud is not null and v_min = any (v_bands) and v_band is not null
                                     and array_position(v_bands, v_band) >= array_position(v_bands, v_min), false));
end $$;

-- ---------------------------------------------------------------------------
-- Fonctions du joueur
-- ---------------------------------------------------------------------------
-- Écran d'âge neutre : une seule déclaration (aucune réponse « attendue » n'est suggérée).
create function public.ad_declare_age(p_age_band text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public._me();
begin
  if p_age_band is null or p_age_band not in ('under_13', '13_15', '16_17', '18_plus') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  insert into public.player_ad_profiles (player_id, age_band) values (v_me, p_age_band) on conflict (player_id) do nothing;
  if not found then raise exception 'age_already_declared' using errcode = '55000'; end if;
  return public._ad_treatment(v_me);
end $$;

-- État publicitaire complet pour une plateforme : récompenses ANNONCÉES avant le visionnage.
create function public.ad_platform_status(p_platform text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me  uuid := public._me();
  p     text;
  c     jsonb;
  v_pl  jsonb := '{}';
  v_max integer := public._cfg_int('lives_rules', 'max', 3);
begin
  if not public._ad_platform_ok(p_platform) then raise exception 'invalid_request' using errcode = '22023'; end if;
  foreach p in array array['rewarded_life', 'rewarded_coins', 'rewarded_aid', 'interstitial'] loop
    c := public._ad_placement_for(p, p_platform);
    v_pl := v_pl || jsonb_build_object(p, jsonb_build_object(
      'enabled', c is not null,
      'daily_cap', (c ->> 'daily_cap')::integer,
      'used_today', public._ad_used_today(v_me, p),
      'reward', case when c is null then null
                     when p = 'rewarded_life' then jsonb_build_object('lives', 1, 'max_lives', v_max)
                     when p = 'rewarded_coins' then jsonb_build_object('coins', (c ->> 'coins')::integer)
                     when p = 'rewarded_aid' then jsonb_build_object('items', to_jsonb(public._ad_aid_items(c))) end,
      'min_interval_seconds', case when p = 'interstitial' then (c ->> 'min_interval_seconds')::integer end,
      'every_n_transitions', case when p = 'interstitial' and jsonb_typeof(c -> 'every_n_transitions') = 'number'
                                  then greatest((c ->> 'every_n_transitions')::integer, 1) end));
  end loop;
  return jsonb_build_object(
    'platform', p_platform,
    'enabled', public._ad_platform_provider(p_platform) is not null and public._ad_audience() is not null,
    'provider', public._ad_platform_provider(p_platform),
    'mode', public._ad_platform_mode(p_platform),
    'treatment', public._ad_treatment(v_me),
    'lives', public._lives_json(public._lives_settle(v_me)),
    'placements', v_pl,
    'banner_screens', to_jsonb(coalesce(public._ad_screens(public._ad_placement_for('banner', p_platform), 'banner'), '{}')),
    'native_screens', to_jsonb(coalesce(public._ad_screens(public._ad_placement_for('native', p_platform), 'native'), '{}')),
    'server_now', now());
end $$;

-- Ouverture d'une séance pour une plateforme (contrôles de 0026 et 0028, plus audience,
-- aide choisie, vie déjà pleine et moment de l'interstitielle).
create function public.ad_session_start(p_placement text, p_platform text, p_item text default null, p_trigger text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public._me();
  c       jsonb := public._ad_placement_for(p_placement, p_platform);
  v_last  timestamptz;
  v_id    uuid;
  v_item  text;
  v_prov  text := public._ad_platform_provider(p_platform);
begin
  if p_placement not in ('rewarded_life', 'rewarded_coins', 'rewarded_aid', 'interstitial') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if c is null then raise exception 'ads_disabled' using errcode = '55000'; end if;
  if (public._ad_treatment(v_me) ->> 'age_gate_required')::boolean then
    raise exception 'ad_age_required' using errcode = '55000';
  end if;
  perform pg_advisory_xact_lock(hashtext('ads:' || v_me));
  if exists (select 1 from public.duels d
             where d.format = 'live' and d.status in ('active', 'tiebreak')
               and v_me in (d.challenger_id, d.opponent_id)) then
    raise exception 'ad_not_now' using errcode = '55000';
  end if;
  if p_placement = 'interstitial' then
    if p_trigger is null or p_trigger not in ('results', 'between_destinations', 'sequence_end') then
      raise exception 'ad_trigger_invalid' using errcode = '22023';
    end if;
    if exists (select 1 from public.quiz_attempts a where a.player_id = v_me and a.status = 'in_progress') then
      raise exception 'ad_not_now' using errcode = '55000';
    end if;
  end if;
  if p_placement = 'rewarded_aid' then
    v_item := coalesce(p_item, case when cardinality(public._ad_aid_items(c)) = 1 then (public._ad_aid_items(c))[1] end);
    if v_item is null or not v_item = any (public._ad_aid_items(c)) then
      raise exception 'ad_item_invalid' using errcode = '22023';
    end if;
  end if;
  -- Vie : refusée d'emblée si le maximum est atteint (la récompense ne dépasserait jamais 3 vies).
  if p_placement = 'rewarded_life' and (public._lives_settle(v_me)).lives >= public._cfg_int('lives_rules', 'max', 3) then
    raise exception 'lives_full' using errcode = '55000';
  end if;
  if public._ad_used_today(v_me, p_placement) >= (c ->> 'daily_cap')::integer then
    raise exception 'ad_daily_cap' using errcode = '55000';
  end if;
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
  insert into public.ad_sessions (player_id, placement, provider, platform, reward_item, trigger)
  values (v_me, p_placement, v_prov, p_platform, v_item, p_trigger)
  returning id into v_id;
  return jsonb_build_object('session_id', v_id, 'provider', v_prov, 'platform', p_platform, 'placement', p_placement,
    'mode', public._ad_platform_mode(p_platform), 'treatment', public._ad_treatment(v_me),
    'reward', case p_placement when 'rewarded_life' then jsonb_build_object('lives', 1)
                               when 'rewarded_coins' then jsonb_build_object('coins', (c ->> 'coins')::integer)
                               when 'rewarded_aid' then jsonb_build_object('items', jsonb_build_object(v_item, 1)) end);
end $$;

-- Ancienne signature (0026/0028) : séance web, mêmes contrôles (aide : réglage unique `item`).
create or replace function public.ad_session_start(p_placement text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return public.ad_session_start(p_placement, 'web', null,
                                 case when p_placement = 'interstitial' then 'results' end);
end $$;

-- Rappel signé de la régie : la régie doit être celle de la plateforme de la séance.
create or replace function public.ad_record_verification(p_provider text, p_event_id text, p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_s  public.ad_sessions;
  v_id uuid;
begin
  if p_event_id is null or char_length(p_event_id) not between 1 and 200 then
    raise exception 'invalid_event' using errcode = '22023';
  end if;
  select id into v_id from public.ad_verifications where provider = p_provider and provider_event_id = p_event_id;
  if v_id is not null then
    return jsonb_build_object('verification_id', v_id, 'duplicate', true);
  end if;
  select * into v_s from public.ad_sessions where id = p_session_id for update;
  if v_s.id is null or v_s.placement = 'interstitial' then
    raise exception 'ad_session_invalid' using errcode = 'P0002';
  end if;
  if public._ad_platform_provider(v_s.platform) is null or p_provider is distinct from public._ad_platform_provider(v_s.platform) then
    raise exception 'ads_disabled' using errcode = '55000';
  end if;
  if v_s.provider <> p_provider then raise exception 'ad_session_invalid' using errcode = 'P0002'; end if;
  if v_s.expires_at < now() then raise exception 'ad_session_expired' using errcode = '55000'; end if;
  if exists (select 1 from public.ad_verifications where session_id = v_s.id) then
    raise exception 'ad_already_used' using errcode = '55000';
  end if;
  insert into public.ad_verifications (player_id, provider, provider_event_id, session_id)
  values (v_s.player_id, p_provider, p_event_id, v_s.id) returning id into v_id;
  return jsonb_build_object('verification_id', v_id, 'duplicate', false);
end $$;

-- Récompense d'une séance vérifiée : plateforme et aide de la séance ; une seule fois.
create or replace function public.ad_reward_claim(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public._me();
  v_s     public.ad_sessions;
  v_v     public.ad_verifications;
  c       jsonb;
  v_lives public.player_lives;
  v_item  text;
  v_rw    jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('ads:' || v_me));
  select * into v_s from public.ad_sessions where id = p_session_id and player_id = v_me for update;
  if v_s.id is null or v_s.placement = 'interstitial' then raise exception 'ad_session_invalid' using errcode = 'P0002'; end if;
  if v_s.rewarded_at is not null then raise exception 'ad_already_used' using errcode = '55000'; end if;
  c := public._ad_placement_for(v_s.placement, v_s.platform);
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
    v_rw := jsonb_build_object('lives', 1);
  elsif v_s.placement = 'rewarded_coins' then
    perform public._grant(v_me, 0, (c ->> 'coins')::integer, null, 'ad_reward', 'ad_session', v_s.id::text, 'ad:' || v_s.id);
    v_rw := jsonb_build_object('coins', (c ->> 'coins')::integer);
  elsif v_s.placement = 'rewarded_aid' then
    v_item := coalesce(v_s.reward_item, c ->> 'item');
    if v_item is null or not v_item = any (public._ad_aid_items(c)) then raise exception 'ad_item_invalid' using errcode = '22023'; end if;
    perform public._grant(v_me, 0, 0, jsonb_build_object(v_item, 1), 'ad_reward', 'ad_session', v_s.id::text, 'ad:' || v_s.id);
    v_rw := jsonb_build_object('items', jsonb_build_object(v_item, 1));
  end if;
  update public.ad_verifications set consumed_at = now() where id = v_v.id;
  update public.ad_sessions set rewarded_at = now() where id = v_s.id;
  return jsonb_build_object('status', 'ok', 'placement', v_s.placement, 'reward', v_rw,
    'lives', public._lives_json(public._lives_settle(v_me)));
end $$;

-- Ancien flux « vie contre publicité » (0018) : il n'accepte plus qu'une vérification SANS séance
-- (une vérification de séance ne peut pas être détournée vers une vie) et exige l'audience déclarée.
-- Les vies par publicité passent désormais par l'emplacement rewarded_life.
create or replace function public.ad_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me  uuid := public._me();
  v_cap integer := public._rule_int('ad_rules', 'daily_cap');
begin
  return jsonb_build_object(
    'enabled', public._ad_provider() is not null and public._ad_audience() is not null and v_cap is not null and v_cap > 0,
    'provider', public._ad_provider(), 'daily_cap', v_cap,
    'used_today', (select count(*) from public.ad_verifications where player_id = v_me and consumed_at > now() - interval '1 day'));
end $$;

create or replace function public.ad_life_claim(p_verification_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public._me();
  v_cap   integer := public._rule_int('ad_rules', 'daily_cap');
  v_v     public.ad_verifications;
  v_lives public.player_lives;
begin
  if public._ad_provider() is null or public._ad_audience() is null or v_cap is null or v_cap <= 0 then
    raise exception 'ads_disabled' using errcode = '55000';
  end if;
  perform pg_advisory_xact_lock(hashtext('ads:' || v_me));
  select * into v_v from public.ad_verifications
   where id = p_verification_id and player_id = v_me and provider = public._ad_provider() and session_id is null for update;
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

-- Événement déclaré par l'appareil (statistiques). Refusé si la plateforme est fermée : aucune
-- impression ne peut être enregistrée sans régie. Au plus 300 événements par joueur et par jour.
create function public.ad_event_log(p_platform text, p_placement text, p_event text, p_session_id uuid default null,
                                    p_screen text default null, p_code text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_me   uuid := public._me();
  v_prov text := public._ad_platform_provider(p_platform);
  v_s    public.ad_sessions;
  v_day  date := (now() at time zone coalesce(public._calendar_tz(), 'UTC'))::date;
begin
  if not public._ad_platform_ok(p_platform) or p_placement is null or p_event is null then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if v_prov is null or public._ad_audience() is null then raise exception 'ads_disabled' using errcode = '55000'; end if;
  if p_session_id is not null then
    select * into v_s from public.ad_sessions where id = p_session_id and player_id = v_me;
    if v_s.id is null or v_s.placement <> p_placement or v_s.platform <> p_platform then
      raise exception 'ad_session_invalid' using errcode = 'P0002';
    end if;
  end if;
  -- Cohérence : vidéos = séance récompensée ; interstitielle affichée = séance interstitielle ;
  -- bannière / native = écran autorisé, sans séance.
  if (p_event in ('video_started', 'video_completed') and (p_session_id is null or p_placement not like 'rewarded_%'))
     or (p_event = 'interstitial_shown' and (p_session_id is null or p_placement <> 'interstitial'))
     or (p_placement in ('banner', 'native') and (p_session_id is not null or p_screen is null
         or not p_screen = any (coalesce(public._ad_screens(public._ad_placement_for(p_placement, p_platform), p_placement), '{}'))))
     or (p_event = 'error' and p_code is null) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if (select count(*) from public.ad_events where player_id = v_me and day = v_day) >= 300 then
    raise exception 'rate_limited' using errcode = '55000';
  end if;
  insert into public.ad_events (player_id, platform, provider, placement, event, session_id, screen, code, day)
  values (v_me, p_platform, v_prov, p_placement, p_event, p_session_id, p_screen, p_code, v_day);
  return true;
end $$;

-- Import d'un relevé de revenus de la régie (SERVICE_ROLE UNIQUEMENT ; idempotent par jour et format).
create function public.ad_revenue_import(p_provider text, p_platform text, p_day date, p_format text,
                                         p_impressions bigint, p_earnings_micros bigint, p_currency text, p_source text)
returns void
language sql security definer set search_path = '' as $$
  insert into public.ad_revenue_reports (provider, platform, day, ad_format, impressions, earnings_micros, currency, source)
  values (p_provider, p_platform, p_day, p_format, p_impressions, p_earnings_micros, p_currency, p_source)
  on conflict (provider, platform, day, ad_format, currency) do update
    set impressions = excluded.impressions, earnings_micros = excluded.earnings_micros,
        source = excluded.source, imported_at = now()
$$;

-- Statistiques publicitaires par plateforme (administrateur). Vérifié par le serveur ≠ déclaré
-- par l'appareil ; revenus : uniquement les relevés importés, sinon null (jamais estimés).
create function public.admin_ad_analytics(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 365);
  v_from timestamptz := now() - make_interval(days => v_days);
  v_dfrom date := (now() - make_interval(days => v_days))::date;
  p      text;
  v_out  jsonb := '{}';
begin
  perform public._require_role('admin');
  foreach p in array array['web', 'android'] loop
    v_out := v_out || jsonb_build_object(p, jsonb_build_object(
      'provider', public._ad_platform_provider(p),
      'mode', public._ad_platform_mode(p),
      'verified', jsonb_build_object(
        'sessions', (select coalesce(jsonb_object_agg(placement, n), '{}') from (
                       select placement, count(*) n from public.ad_sessions where platform = p and created_at >= v_from group by placement) s),
        'verifications', (select count(*) from public.ad_verifications v join public.ad_sessions s on s.id = v.session_id
                          where s.platform = p and v.verified_at >= v_from),
        'rewards', (select coalesce(jsonb_object_agg(placement, n), '{}') from (
                      select placement, count(*) n from public.ad_sessions where platform = p and rewarded_at >= v_from group by placement) s)),
      'declared', jsonb_build_object(
        'impressions', (select count(*) from public.ad_events where platform = p and event = 'impression' and day >= v_dfrom),
        'video_started', (select count(*) from public.ad_events where platform = p and event = 'video_started' and day >= v_dfrom),
        'video_completed', (select count(*) from public.ad_events where platform = p and event = 'video_completed' and day >= v_dfrom),
        'interstitial_shown', (select count(*) from public.ad_events where platform = p and event = 'interstitial_shown' and day >= v_dfrom),
        'errors', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'count', n) order by n desc, code), '[]') from (
                     select code, count(*) n from public.ad_events where platform = p and event = 'error' and day >= v_dfrom
                     group by code order by count(*) desc limit 10) e)),
      'revenue', (select case when count(*) = 0 then null else jsonb_agg(jsonb_build_object(
                    'currency', currency, 'earnings_micros', earnings, 'impressions', imps) order by currency) end
                  from (select currency, sum(earnings_micros) earnings, sum(impressions) imps from public.ad_revenue_reports
                        where platform = p and day >= v_dfrom group by currency) r)));
  end loop;
  return jsonb_build_object('days', v_days, 'audience', public._ad_audience(),
    'age_declarations', (select coalesce(jsonb_object_agg(age_band, n), '{}') from (
                           select age_band, count(*) n from public.player_ad_profiles group by age_band) a),
    'platforms', v_out);
end $$;

do $$
declare f text;
begin
  foreach f in array array['_ad_platform_ok(text)', '_ad_platform_provider(text)', '_ad_platform_mode(text)', '_ad_audience()',
                           '_ad_display_screens()', '_ad_placement_for(text, text)', '_ad_aid_items(jsonb)',
                           '_ad_screens(jsonb, text)', '_ad_placement(text)', '_ad_treatment(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['ad_declare_age(text)', 'ad_platform_status(text)', 'ad_session_start(text, text, text, text)',
                           'ad_session_start(text)', 'ad_reward_claim(uuid)',
                           'ad_event_log(text, text, text, uuid, text, text)', 'admin_ad_analytics(integer)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
-- Rappels et relevés de la régie : JAMAIS appelables par un client.
revoke execute on function public.ad_record_verification(text, text, uuid) from public, anon, authenticated;
grant execute on function public.ad_record_verification(text, text, uuid) to service_role;
revoke execute on function public.ad_revenue_import(text, text, date, text, bigint, bigint, text, text) from public, anon, authenticated;
grant execute on function public.ad_revenue_import(text, text, date, text, bigint, bigint, text, text) to service_role;
