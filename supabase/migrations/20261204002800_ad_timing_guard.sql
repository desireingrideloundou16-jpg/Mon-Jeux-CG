-- =============================================================================
-- 0028 — Publicités : jamais pendant une partie ni pendant un duel en direct
-- =============================================================================
-- Complète 0026 (fonction remplacée, même signature, mêmes contrôles) :
--   * interstitielle : refusée tant que le joueur a une partie en cours (quelle qu'elle soit)
--     ou un duel EN DIRECT actif ;
--   * récompensée (vie, Quiz Coins, aide) : refusée pendant un duel en direct actif. Elle reste
--     possible quand une partie est en pause faute de vies : c'est l'usage prévu (facultatif).
-- Erreur : `ad_not_now`. Les emplacements natifs n'ouvrent pas de séance : l'interface ne les
-- affiche jamais dans les écrans de quiz ou de duel.

create or replace function public.ad_session_start(p_placement text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me   uuid := public._me();
  c      jsonb := public._ad_placement(p_placement);
  v_last timestamptz;
  v_id   uuid;
begin
  if c is null then raise exception 'ads_disabled' using errcode = '55000'; end if;
  perform pg_advisory_xact_lock(hashtext('ads:' || v_me));
  -- Jamais pendant un duel en direct.
  if exists (select 1 from public.duels d
             where d.format = 'live' and d.status in ('active', 'tiebreak')
               and v_me in (d.challenger_id, d.opponent_id)) then
    raise exception 'ad_not_now' using errcode = '55000';
  end if;
  -- Interstitielle : jamais pendant une partie (questions en cours).
  if p_placement = 'interstitial'
     and exists (select 1 from public.quiz_attempts a where a.player_id = v_me and a.status = 'in_progress') then
    raise exception 'ad_not_now' using errcode = '55000';
  end if;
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
revoke execute on function public.ad_session_start(text) from public, anon;
grant execute on function public.ad_session_start(text) to authenticated;
