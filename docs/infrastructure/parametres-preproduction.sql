-- =============================================================================
-- CONFIGURATION DES 18 PARAMÈTRES DE JEU VALIDÉS — PRÉPRODUCTION
--
-- Décisions du porteur du projet du 08/12/2026 : docs/lancement/decisions-blocages.md (section 1).
-- Ce script N'A JAMAIS ÉTÉ EXÉCUTÉ sur un projet distant. Il est testé uniquement sur une base
-- locale temporaire (supabase/tests/parametres_preproduction.test.ts).
--
-- QUI / QUAND
--   Une personne autorisée, APRÈS relecture et accord écrit du porteur du projet, dans l'éditeur SQL
--   du projet de PRÉPRODUCTION (étape 4 bis de docs/infrastructure/mise-en-production.md), une fois
--   les 29 migrations appliquées. Jamais par `db push`, jamais en production sans nouvelle décision.
--
-- AVANT D'EXÉCUTER : renseigner le bloc « À RENSEIGNER » ci-dessous.
--   - c_lancement_beta : date officielle de lancement de la bêta. Le début de la saison 1 est
--     calculé : le lundi de cette date, ou le lundi suivant si ce n'est pas un lundi, à 00:00
--     (Africa/Douala). Sans date, le script REFUSE de s'exécuter (aucune date n'est inventée).
--   - c_sans_saison : à passer à true SEULEMENT pour configurer les 17 autres paramètres avant de
--     connaître la date. Les saisons restent alors désactivées (start_at null) ; relancer ensuite le
--     script avec la date et c_sans_saison = false.
--   - c_remplacer_valeurs_differentes : laisser à false. Le script refuse d'écraser un paramètre dont
--     la valeur n'est ni « en attente » (base neuve) ni déjà la valeur validée : une décision prise
--     entre-temps par l'équipe n'est jamais remplacée sans le savoir.
--
-- GARANTIES
--   - Un seul bloc : la moindre erreur annule TOUT (aucune configuration partielle).
--   - Refus si : clé app_settings absente, référence « DÉMO », badge / trophée / carte / objet absent
--     du catalogue, montant négatif, nombre de questions nul, seuils incohérents, répartition
--     éditoriale différente de 10 000, date de saison absente ou passée.
--   - Contrôle final par les fonctions du serveur elles-mêmes (le format lu par le jeu est vérifié).
--   - Ré-exécutable : une seconde exécution ne change rien.
--   - Compte rendu : la dernière requête liste les valeurs configurées.
--
-- Ne contient AUCUNE copie de scripts/local-backend/local-settings.json.
-- =============================================================================

begin;

do $parametres$
declare
  -- ======================== À RENSEIGNER ========================
  c_lancement_beta                date    := null;   -- ex. : date '2027-01-11'
  c_sans_saison                   boolean := false;
  c_remplacer_valeurs_differentes boolean := false;
  -- ==============================================================

  -- Décisions validées le 08/12/2026 (une entrée par paramètre).
  v jsonb := jsonb_build_object(
    -- 1. Calendrier : remise à zéro quotidienne à minuit, heure du Cameroun ; semaine du lundi.
    'calendar_rules', '{"timezone": "Africa/Douala", "week_starts_on": 1}'::jsonb,
    -- 2. Boutique : seulement les vies et les deux aides.
    'shop_rules', '{"life_price_coins": 100, "item_prices": {"fifty_fifty": 50, "hint": 30}}'::jsonb,
    -- 3. Première réussite d'une destination (une seule fois par destination).
    'quiz_reward_rules', '{"destination_first_pass_xp": 100, "destination_first_pass_coins": 50}'::jsonb,
    -- 4. 50 seuils d'XP (niveau 1 à 50).
    'progression_rules', '{"level_xp_thresholds": [0, 80, 180, 320, 480, 680, 900, 1160, 1440, 1760,
       2100, 2480, 2880, 3320, 3780, 4280, 4800, 5360, 5940, 6560,
       7200, 7880, 8580, 9320, 10080, 10880, 11700, 12560, 13440, 14360,
       15300, 16280, 17280, 18320, 19380, 20480, 21600, 22760, 23940, 25160,
       26400, 27680, 28980, 30320, 31680, 33080, 34500, 35960, 37440, 38960]}'::jsonb,
    -- 5. Calendrier de 7 jours, cycle qui recommence au jour 1 ; aucune carte.
    'daily_rules', '{"streak_rewards": [{"coins": 10}, {"coins": 15}, {"coins": 20}, {"coins": 25},
       {"coins": 30}, {"coins": 40}, {"coins": 50, "items": {"hint": 1}}], "after_last": "restart"}'::jsonb,
    -- 6. Paliers de série : vrais badges et trophée (migration 0029).
    'streak_rules', '{"milestones": [
       {"day": 2, "coins": 20},
       {"day": 7, "coins": 50, "badge": "serie_7_jours"},
       {"day": 15, "badge": "serie_15_jours"},
       {"day": 30, "coins": 200, "items": {"hint": 2, "fifty_fifty": 2}, "badge": "serie_30_jours"}]}'::jsonb,
    -- 7. Défi du jour (ouvert seulement avec au moins 5 questions publiées).
    'daily_challenge_rules', '{"question_count": 5, "reward_xp": 50, "reward_coins": 20}'::jsonb,
    -- 8. Quiz par catégorie : 5 questions, aucun seuil éliminatoire.
    'category_quiz_rules', '{"question_count": 5, "pass_threshold": null}'::jsonb,
    -- 9. Duels différés.
    'duel_rules', '{"question_count": 5, "expiry_hours": 48, "max_pending": 5, "win_xp": 50, "win_coins": 20}'::jsonb,
    -- 10. Duels en direct : bonus de rapidité plafonné à 25 %.
    'live_duel_rules', '{"invite_seconds": 300, "countdown_seconds": 10, "max_duration_seconds": 240, "speed_max_ratio": 0.25}'::jsonb,
    -- 11. Six mini-jeux : 3 questions, 20 XP, 5 Quiz Coins, une récompense par jour et par mini-jeu.
    'minigame_rules', '{
       "mystery_map":   {"question_count": 3, "reward_xp": 20, "reward_coins": 5},
       "who_am_i":      {"question_count": 3, "reward_xp": 20, "reward_coins": 5},
       "chronology":    {"question_count": 3, "reward_xp": 20, "reward_coins": 5},
       "flags_symbols": {"question_count": 3, "reward_xp": 20, "reward_coins": 5},
       "photo":         {"question_count": 3, "reward_xp": 20, "reward_coins": 5},
       "true_false":    {"question_count": 3, "reward_xp": 20, "reward_coins": 5}}'::jsonb,
    -- 12. Tous les 5 niveaux : 50 × (niveau / 5) Quiz Coins + 1 indice.
    'level_rewards', '{"levels": [
       {"level": 5, "coins": 50, "items": {"hint": 1}},   {"level": 10, "coins": 100, "items": {"hint": 1}},
       {"level": 15, "coins": 150, "items": {"hint": 1}}, {"level": 20, "coins": 200, "items": {"hint": 1}},
       {"level": 25, "coins": 250, "items": {"hint": 1}}, {"level": 30, "coins": 300, "items": {"hint": 1}},
       {"level": 35, "coins": 350, "items": {"hint": 1}}, {"level": 40, "coins": 400, "items": {"hint": 1}},
       {"level": 45, "coins": 450, "items": {"hint": 1}}, {"level": 50, "coins": 500, "items": {"hint": 1}}]}'::jsonb,
    -- 13. Retour après 7 jours complets d'absence, réclamable pendant 7 jours.
    'comeback_rules', '{"inactive_days": 7, "xp": 30, "coins": 50, "items": {"hint": 1}, "claim_days": 7}'::jsonb,
    -- 14. Saisons de 30 jours ; start_at calculé plus bas à partir de c_lancement_beta.
    'season_rules', '{"start_at": null, "length_days": 30,
       "league_thresholds": [0, 500, 1500, 3000, 6000, 10000],
       "league_rewards": {"bronze": {"coins": 10}, "silver": {"coins": 25}, "gold": {"coins": 50},
                          "platinum": {"coins": 100, "items": {"hint": 1}},
                          "diamond": {"coins": 200, "items": {"hint": 1, "fifty_fifty": 1}},
                          "legend": {"coins": 400, "items": {"hint": 2, "fifty_fifty": 2}}},
       "hall_of_fame_size": 3}'::jsonb,
    -- 15. Points de maintien en ligue (Bronze → Légende).
    'league_rules', '{"maintenance_points": [0, 250, 750, 1500, 3000, 5000]}'::jsonb,
    -- 16. Classement régional : moyenne des 10 meilleurs, au moins 3 joueurs.
    'regional_ranking_rules', '{"top_n": 10, "min_players": 3}'::jsonb,
    -- 17. Titres honorifiques : 50 bonnes réponses à 70 % dans la catégorie ; Légende = 6 autres titres.
    'honorary_title_rules', '{
       "historian":           {"category": "history",   "min_correct": 50, "min_accuracy": 70},
       "geography_master":    {"category": "geography", "min_correct": 50, "min_accuracy": 70},
       "sport_expert":        {"category": "sport",     "min_correct": 50, "min_accuracy": 70},
       "music_memory":        {"category": "music",     "min_correct": 50, "min_accuracy": 70},
       "cultural_ambassador": {"category": "culture",   "min_correct": 50, "min_accuracy": 70},
       "film_buff":           {"category": "cinema",    "min_correct": 50, "min_accuracy": 70},
       "legend":              {"min_titles": 6}}'::jsonb,
    -- 18. Cibles éditoriales (pilotage seulement ; une paire FR/EN = une question).
    'content_targets', '{"questions_total": 10000, "destinations_total": 170,
       "by_category": {"geography": 1100, "history": 1100, "culture": 1100, "tourism": 900, "environment": 900,
                       "science": 800, "music": 700, "sport": 700, "personalities": 700, "politics": 600,
                       "arts": 600, "religion": 400, "cinema": 400},
       "by_region": {"AD": 700, "CE": 700, "ES": 700, "EN": 700, "LT": 700,
                     "NO": 700, "NW": 700, "OU": 700, "SU": 700, "SW": 700},
       "national": 3000}'::jsonb);

  -- Valeurs « en attente » posées par les migrations sur une base neuve (relevées le 08/12/2026).
  v_attente jsonb := jsonb_build_object(
    'calendar_rules', '{"timezone": null, "week_starts_on": 1}'::jsonb,
    'shop_rules', '{"life_price_coins": null, "item_prices": {"fifty_fifty": null, "hint": null}}'::jsonb,
    'quiz_reward_rules', '{"destination_first_pass_xp": 0, "destination_first_pass_coins": 0}'::jsonb,
    'progression_rules', '{"level_xp_thresholds": []}'::jsonb,
    'daily_rules', '{"streak_rewards": []}'::jsonb,
    'streak_rules', '{"milestones": []}'::jsonb,
    'daily_challenge_rules', '{"question_count": null, "reward_xp": 0, "reward_coins": 0}'::jsonb,
    'category_quiz_rules', '{"question_count": null, "pass_threshold": null}'::jsonb,
    'duel_rules', '{"question_count": null, "expiry_hours": null, "max_pending": null, "win_xp": 0, "win_coins": 0}'::jsonb,
    'live_duel_rules', '{"invite_seconds": null, "countdown_seconds": null, "max_duration_seconds": null, "speed_max_ratio": 0}'::jsonb,
    'minigame_rules', '{
       "mystery_map":   {"question_count": null, "reward_xp": 0, "reward_coins": 0},
       "who_am_i":      {"question_count": null, "reward_xp": 0, "reward_coins": 0},
       "chronology":    {"question_count": null, "reward_xp": 0, "reward_coins": 0},
       "flags_symbols": {"question_count": null, "reward_xp": 0, "reward_coins": 0},
       "photo":         {"question_count": null, "reward_xp": 0, "reward_coins": 0},
       "true_false":    {"question_count": null, "reward_xp": 0, "reward_coins": 0}}'::jsonb,
    'level_rewards', '{"levels": []}'::jsonb,
    'comeback_rules', '{"inactive_days": null, "xp": 0, "coins": 0, "items": {}, "claim_days": 7}'::jsonb,
    'season_rules', '{"start_at": null, "length_days": 30, "league_thresholds": [], "league_rewards": {}, "hall_of_fame_size": 3}'::jsonb,
    'league_rules', '{"maintenance_points": []}'::jsonb,
    'regional_ranking_rules', '{"top_n": null, "min_players": null}'::jsonb,
    'honorary_title_rules', '{
       "historian":           {"category": "history",   "min_correct": null, "min_accuracy": null},
       "geography_master":    {"category": "geography", "min_correct": null, "min_accuracy": null},
       "sport_expert":        {"category": "sport",     "min_correct": null, "min_accuracy": null},
       "music_memory":        {"category": "music",     "min_correct": null, "min_accuracy": null},
       "cultural_ambassador": {"category": "culture",   "min_correct": null, "min_accuracy": null},
       "film_buff":           {"category": "cinema",    "min_correct": null, "min_accuracy": null},
       "legend":              {"min_titles": null}}'::jsonb,
    'content_targets', '{"questions_total": 10000, "destinations_total": 170, "by_category": {}, "by_region": {}}'::jsonb);

  c_badges_serie constant jsonb := '{"serie_7_jours": "badge", "serie_15_jours": "trophy", "serie_30_jours": "badge"}';
  c_mini_jeux    constant text[] := array['mystery_map', 'who_am_i', 'chronology', 'flags_symbols', 'photo', 'true_false'];
  c_ligues       constant text[] := array['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend'];

  e        text[] := '{}';   -- problèmes détectés (tous listés avant l'arrêt)
  k        text;
  x        jsonb;
  n        integer;
  t        integer[];
  m        integer[];
  v_cur    jsonb;
  v_debut  date;
  v_auj    date := (now() at time zone 'Africa/Douala')::date;
begin
  -- -------------------------------------------------------------------------
  -- A. Prérequis : 18 clés, catalogues et fonctions du serveur (29 migrations appliquées).
  -- -------------------------------------------------------------------------
  for k in select jsonb_object_keys(v) loop
    if not exists (select 1 from public.app_settings s where s.key = k) then e := e || format('clé app_settings absente : %s', k); end if;
  end loop;
  if (select count(*) from jsonb_object_keys(v)) <> 18 then e := e || 'le script doit contenir exactement 18 paramètres'::text; end if;
  foreach k in array array['public._calendar_tz()', 'public._level_of(bigint)', 'public._level_rewards()', 'public._streak_milestones()',
                           'public._minigame_count(text)', 'public._minigame_reward(text)', 'public._rule_int(text,text)',
                           'public._cfg_num(text,text,numeric)', 'public._comeback_days()', 'public._league_thresholds()',
                           'public._league_maintenance()', 'public._season_start()', 'public._title_rule_num(text,text)'] loop
    if to_regprocedure(k) is null then e := e || format('fonction serveur absente : %s (migrations incomplètes)', k); end if;
  end loop;
  if array_length(e, 1) > 0 then
    raise exception 'parametres_refuses : %', array_to_string(e, ' | ');
  end if;

  -- -------------------------------------------------------------------------
  -- B. Date de début de saison : jamais inventée, jamais passée.
  -- -------------------------------------------------------------------------
  if c_lancement_beta is null then
    if not c_sans_saison then
      e := e || 'date de lancement de la bêta absente (c_lancement_beta) : saison non configurable'::text;
    end if;
  else
    if c_sans_saison then e := e || 'c_sans_saison = true alors qu''une date de lancement est renseignée'::text; end if;
    v_debut := c_lancement_beta + ((8 - extract(isodow from c_lancement_beta)::integer) % 7);
    if v_debut < v_auj then
      e := e || format('début de saison calculé (%s) déjà passé : vérifier la date de lancement', v_debut);
    end if;
    v := jsonb_set(v, '{season_rules,start_at}', to_jsonb(to_char(v_debut, 'YYYY-MM-DD') || 'T00:00:00+01:00'));
  end if;

  -- -------------------------------------------------------------------------
  -- C. Contrôle des valeurs du script lui-même.
  -- -------------------------------------------------------------------------
  -- Aucune référence de démonstration, aucun montant négatif.
  if v::text ~* 'd[eé]mo' then e := e || 'référence « DÉMO » présente dans les valeurs'::text; end if;
  if jsonb_path_exists(v, '$.** ? (@.type() == "number" && @ < 0)') then e := e || 'valeur numérique négative'::text; end if;

  -- Nombres de questions : jamais nuls.
  foreach k in array array['daily_challenge_rules', 'category_quiz_rules', 'duel_rules'] loop
    if coalesce((v -> k ->> 'question_count')::integer, 0) < 1 then e := e || format('%s : nombre de questions nul', k); end if;
  end loop;
  foreach k in array c_mini_jeux loop
    if coalesce((v -> 'minigame_rules' -> k ->> 'question_count')::integer, 0) < 1 then e := e || format('mini-jeu %s : nombre de questions nul', k); end if;
  end loop;
  if (select count(*) from jsonb_object_keys(v -> 'minigame_rules')) <> 6 then e := e || 'minigame_rules : 6 mini-jeux attendus'::text; end if;

  -- Boutique : uniquement la vie et les aides du catalogue, prix > 0.
  if coalesce((v -> 'shop_rules' ->> 'life_price_coins')::integer, 0) < 1 then e := e || 'prix de la vie nul'::text; end if;
  for k, x in select * from jsonb_each(v -> 'shop_rules' -> 'item_prices') loop
    if not exists (select 1 from public.item_catalog c where c.key = k and c.is_active) then e := e || format('boutique : objet inconnu %s', k); end if;
    if coalesce((x #>> '{}')::integer, 0) < 1 then e := e || format('boutique : prix nul pour %s', k); end if;
  end loop;

  -- Progression : 50 seuils, 0 au départ, strictement croissants, repères 80 et 38 960.
  select array_agg(z::integer order by i) into t from jsonb_array_elements_text(v -> 'progression_rules' -> 'level_xp_thresholds') with ordinality a(z, i);
  if cardinality(t) <> 50 or t[1] <> 0 or t[2] <> 80 or t[50] <> 38960
     or exists (select 1 from generate_series(2, cardinality(t)) i where t[i] <= t[i - 1]) then
    e := e || 'progression_rules : 50 seuils strictement croissants attendus (0, 80 … 38 960)'::text;
  end if;

  -- Calendrier de 7 jours, cycle, sans carte.
  if jsonb_array_length(v -> 'daily_rules' -> 'streak_rewards') <> 7 or v -> 'daily_rules' ->> 'after_last' <> 'restart' then
    e := e || 'daily_rules : 7 jours et after_last = restart attendus'::text;
  end if;
  if jsonb_path_exists(v -> 'daily_rules', '$.**.cards') then e := e || 'daily_rules : aucune carte ne doit être offerte'::text; end if;

  -- Paliers de série : jours 2, 7, 15, 30 ; badges réels, du bon type.
  if (select array_agg((z ->> 'day')::integer order by i) from jsonb_array_elements(v -> 'streak_rules' -> 'milestones') with ordinality a(z, i))
     is distinct from array[2, 7, 15, 30] then
    e := e || 'streak_rules : paliers 2, 7, 15 et 30 jours attendus'::text;
  end if;
  for k, x in select * from jsonb_each(c_badges_serie) loop
    if not jsonb_path_exists(v -> 'streak_rules', '$.milestones[*] ? (@.badge == $b)', jsonb_build_object('b', k)) then
      e := e || format('streak_rules : badge %s non référencé', k);
    end if;
  end loop;

  -- Toute référence de badge, de carte ou d'objet doit exister dans le catalogue réel.
  for k in select distinct z #>> '{}' from jsonb_path_query(v, '$.**.badge') z loop
    if not exists (select 1 from public.badges b where b.key = k and b.kind = coalesce(c_badges_serie ->> k, b.kind)
                     and b.name_fr not like '[DÉMO]%' and b.name_en not like '[DEMO]%') then
      e := e || format('badge ou trophée absent du catalogue (ou de mauvais type) : %s', k);
    end if;
  end loop;
  for k in select distinct z #>> '{}' from jsonb_path_query(v, '$.**.cards[*]') z loop
    if not exists (select 1 from public.collection_cards c where c.key = k and c.unlock_kind = 'reward_granted') then
      e := e || format('carte absente du catalogue : %s', k);
    end if;
  end loop;
  for k in select distinct jsonb_object_keys(z) from jsonb_path_query(v, '$.**.items') z where jsonb_typeof(z) = 'object' loop
    if not exists (select 1 from public.item_catalog c where c.key = k and c.is_active) then e := e || format('objet absent du catalogue : %s', k); end if;
  end loop;

  -- Récompenses de niveau : niveaux 5 à 50, 50 × (niveau / 5) Quiz Coins + 1 indice.
  if (select count(*) from jsonb_array_elements(v -> 'level_rewards' -> 'levels') z
      where (z ->> 'level')::integer % 5 = 0 and (z ->> 'coins')::integer = 50 * (z ->> 'level')::integer / 5
        and z -> 'items' = '{"hint": 1}'::jsonb) <> 10
     or (select array_agg((z ->> 'level')::integer order by 1) from jsonb_array_elements(v -> 'level_rewards' -> 'levels') z)
        is distinct from array[5, 10, 15, 20, 25, 30, 35, 40, 45, 50] then
    e := e || 'level_rewards : 10 paliers (5 à 50) de 50 × (niveau / 5) Quiz Coins + 1 indice attendus'::text;
  end if;

  -- Duel en direct : bonus de rapidité entre 0 et 25 %.
  if (v -> 'live_duel_rules' ->> 'speed_max_ratio')::numeric > 0.25 then e := e || 'live_duel_rules : bonus de rapidité supérieur à 25 %'::text; end if;

  -- Ligues : 6 seuils saisonniers strictement croissants ; 6 points de maintien croissants, chacun
  -- inférieur au seuil d'accès de sa ligue (sinon un joueur promu serait aussitôt relégable).
  select array_agg(z::integer order by i) into t from jsonb_array_elements_text(v -> 'season_rules' -> 'league_thresholds') with ordinality a(z, i);
  select array_agg(z::integer order by i) into m from jsonb_array_elements_text(v -> 'league_rules' -> 'maintenance_points') with ordinality a(z, i);
  if cardinality(t) <> 6 or t[1] <> 0 or exists (select 1 from generate_series(2, 6) i where t[i] <= t[i - 1]) then
    e := e || 'season_rules : 6 seuils de ligue strictement croissants attendus'::text;
  end if;
  if cardinality(m) <> 6 or m[1] <> 0 or exists (select 1 from generate_series(2, 6) i where m[i] < m[i - 1] or m[i] >= t[i]) then
    e := e || 'league_rules : 6 points de maintien croissants, inférieurs aux seuils d''accès, attendus'::text;
  end if;
  if (select array_agg(z order by z) from jsonb_object_keys(v -> 'season_rules' -> 'league_rewards') z)
     is distinct from (select array_agg(z order by z) from unnest(c_ligues) z) then
    e := e || 'season_rules : une récompense par ligue attendue'::text;
  end if;
  if coalesce((v -> 'season_rules' ->> 'length_days')::integer, 0) <> 30 then e := e || 'season_rules : durée de 30 jours attendue'::text; end if;

  -- Classement régional.
  if coalesce((v -> 'regional_ranking_rules' ->> 'top_n')::integer, 0) < 1 or coalesce((v -> 'regional_ranking_rules' ->> 'min_players')::integer, 0) < 1 then
    e := e || 'regional_ranking_rules : top_n et min_players attendus'::text;
  end if;

  -- Titres : exactement les titres « catégorie » du catalogue + Légende ; catégories existantes ;
  -- Légende atteignable (6 ≤ nombre des autres titres du catalogue, Coupe comprise).
  if (select array_agg(z order by z) from jsonb_object_keys(v -> 'honorary_title_rules') z)
     is distinct from (select array_agg(h.key order by h.key) from public.honorary_titles h where h.criterion in ('category', 'titles')) then
    e := e || 'honorary_title_rules : les clés ne correspondent pas au catalogue des titres'::text;
  end if;
  for k, x in select * from jsonb_each(v -> 'honorary_title_rules') where key <> 'legend' loop
    if not exists (select 1 from public.quiz_categories c where c.key = x ->> 'category') then e := e || format('titre %s : catégorie inconnue', k); end if;
    if coalesce((x ->> 'min_correct')::integer, 0) < 1 or (x ->> 'min_accuracy')::numeric not between 1 and 100 then
      e := e || format('titre %s : critères incomplets', k);
    end if;
  end loop;
  if coalesce((v -> 'honorary_title_rules' -> 'legend' ->> 'min_titles')::integer, 0)
     not between 1 and (select count(*) from public.honorary_titles where key <> 'legend') then
    e := e || 'titre Légende : nombre de titres requis impossible'::text;
  end if;

  -- Cibles éditoriales : catégories et régions du catalogue, totaux exacts.
  if (select array_agg(z order by z) from jsonb_object_keys(v -> 'content_targets' -> 'by_category') z)
     is distinct from (select array_agg(c.key order by c.key) from public.quiz_categories c where c.parent_key is null) then
    e := e || 'content_targets : les catégories ne correspondent pas au catalogue'::text;
  end if;
  if (select array_agg(z order by z) from jsonb_object_keys(v -> 'content_targets' -> 'by_region') z)
     is distinct from (select array_agg(r.code order by r.code) from public.regions r) then
    e := e || 'content_targets : les régions ne correspondent pas au catalogue'::text;
  end if;
  if (select sum(z::integer) from jsonb_each_text(v -> 'content_targets' -> 'by_category') a(y, z)) <> (v -> 'content_targets' ->> 'questions_total')::integer
     or (v -> 'content_targets' ->> 'questions_total')::integer <> 10000 then
    e := e || 'content_targets : la répartition par catégorie doit totaliser 10 000'::text;
  end if;
  if (select sum(z::integer) from jsonb_each_text(v -> 'content_targets' -> 'by_region') a(y, z)) + (v -> 'content_targets' ->> 'national')::integer <> 10000 then
    e := e || 'content_targets : régions + national doivent totaliser 10 000'::text;
  end if;

  -- -------------------------------------------------------------------------
  -- D. Valeurs en base : on ne remplace que « en attente » ou la valeur déjà validée.
  -- -------------------------------------------------------------------------
  for k in select jsonb_object_keys(v) loop
    select s.value into v_cur from public.app_settings s where s.key = k;
    -- (saison : la valeur posée par un passage précédent avec c_sans_saison = true est aussi acceptée)
    if v_cur is distinct from v_attente -> k and v_cur is distinct from v -> k
       and (k <> 'season_rules' or v_cur is distinct from jsonb_set(v -> k, '{start_at}', 'null'))
       and not c_remplacer_valeurs_differentes then
      e := e || format('%s : valeur actuelle différente de « en attente » et de la valeur validée (%s)', k, v_cur::text);
    end if;
  end loop;

  if array_length(e, 1) > 0 then
    raise exception 'parametres_refuses : %', array_to_string(e, ' | ');
  end if;

  -- -------------------------------------------------------------------------
  -- E. Application (même transaction).
  -- -------------------------------------------------------------------------
  update public.badges b set is_active = true
   where b.key in (select distinct z #>> '{}' from jsonb_path_query(v, '$.**.badge') z) and not b.is_active;
  for k in select jsonb_object_keys(v) loop
    update public.app_settings s set value = v -> k where s.key = k and s.value is distinct from v -> k;
  end loop;

  -- -------------------------------------------------------------------------
  -- F. Contrôle par les fonctions du serveur (format réellement lu par le jeu).
  -- -------------------------------------------------------------------------
  if public._calendar_tz() is distinct from 'Africa/Douala' then e := e || 'contrôle : fuseau horaire'::text; end if;
  if public._level_of(0) <> 1 or public._level_of(79) <> 1 or public._level_of(80) <> 2 or public._level_of(38959) <> 49 or public._level_of(38960) <> 50 then
    e := e || 'contrôle : calcul du niveau'::text;
  end if;
  if (select count(*) from public._level_rewards()) <> 10 or (select coins from public._level_rewards() where level = 50) <> 500 then
    e := e || 'contrôle : récompenses de niveau'::text;
  end if;
  if (select count(*) from public._streak_milestones()) <> 4
     or (select count(*) from public.badges where key in (select jsonb_object_keys(c_badges_serie)) and is_active) <> 3 then
    e := e || 'contrôle : paliers de série ou badges inactifs'::text;
  end if;
  foreach k in array c_mini_jeux loop
    if public._minigame_count(k) is distinct from 3 or public._minigame_reward(k) <> '{"xp": 20, "coins": 5}'::jsonb then
      e := e || format('contrôle : mini-jeu %s', k);
    end if;
  end loop;
  if public._rule_int('daily_challenge_rules', 'question_count') is distinct from 5
     or public._rule_int('category_quiz_rules', 'question_count') is distinct from 5
     or public._rule_int('duel_rules', 'question_count') is distinct from 5
     or public._rule_int('duel_rules', 'expiry_hours') is distinct from 48
     or public._rule_int('duel_rules', 'max_pending') is distinct from 5
     or public._rule_int('live_duel_rules', 'invite_seconds') is distinct from 300
     or public._rule_int('live_duel_rules', 'countdown_seconds') is distinct from 10
     or public._rule_int('live_duel_rules', 'max_duration_seconds') is distinct from 240
     or public._cfg_num('live_duel_rules', 'speed_max_ratio', 0) <> 0.25
     or public._rule_int('regional_ranking_rules', 'top_n') is distinct from 10
     or public._rule_int('regional_ranking_rules', 'min_players') is distinct from 3 then
    e := e || 'contrôle : modes de jeu (défi, catégorie, duels, classement régional)'::text;
  end if;
  if public._comeback_days() is distinct from 7 then e := e || 'contrôle : récompense de retour'::text; end if;
  if cardinality(public._league_thresholds()) <> 6 or cardinality(public._league_maintenance()) <> 6 then e := e || 'contrôle : ligues'::text; end if;
  if public._title_rule_num('legend', 'min_titles') is distinct from 6 or public._title_rule_num('historian', 'min_accuracy') is distinct from 70 then
    e := e || 'contrôle : titres honorifiques'::text;
  end if;
  if v_debut is not null and public._season_start() is distinct from (v_debut::timestamp at time zone 'Africa/Douala') then
    e := e || 'contrôle : début de saison'::text;
  end if;
  if v_debut is null and public._season_start() is not null then e := e || 'contrôle : la saison devait rester désactivée'::text; end if;

  if array_length(e, 1) > 0 then
    raise exception 'parametres_refuses : %', array_to_string(e, ' | ');
  end if;

  raise notice 'Paramètres configurés : 18. Début de la saison 1 : %.',
    coalesce(to_char(v_debut, 'YYYY-MM-DD') || ' à 00:00 (Africa/Douala)', 'NON CONFIGURÉ (saisons désactivées)');
end
$parametres$;

-- Compte rendu des valeurs configurées.
select 'app_settings' as objet, s.key as cle, s.value::text as valeur, s.updated_at
  from public.app_settings s
 where s.key in ('calendar_rules', 'shop_rules', 'quiz_reward_rules', 'progression_rules', 'daily_rules', 'streak_rules',
                 'daily_challenge_rules', 'category_quiz_rules', 'duel_rules', 'live_duel_rules', 'minigame_rules',
                 'level_rewards', 'comeback_rules', 'season_rules', 'league_rules', 'regional_ranking_rules',
                 'honorary_title_rules', 'content_targets')
union all
select 'badges', b.key, jsonb_build_object('type', b.kind, 'rarete', b.rarity, 'actif', b.is_active, 'nom_fr', b.name_fr, 'nom_en', b.name_en)::text, b.updated_at
  from public.badges b
 where b.key in ('serie_7_jours', 'serie_15_jours', 'serie_30_jours')
order by 1, 2;

commit;
