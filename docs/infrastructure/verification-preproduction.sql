-- =============================================================================
-- CONTRÔLE DE SÉCURITÉ ET D'INSTALLATION — PROJET SUPABASE DE PRÉPRODUCTION
--
-- LECTURE SEULE : ne modifie rien. À exécuter dans l'éditeur SQL du projet, après l'application des
-- 30 migrations (étape 3 de docs/infrastructure/preproduction-supabase.md), puis de nouveau après
-- `bootstrap_super_admin` et le script des paramètres.
-- Testé sur des bases locales temporaires (supabase/tests/verification_preproduction.test.ts).
--
-- Résultat : une ligne par contrôle. `ok = false` sur une ligne « bloquant » : ne pas continuer.
-- Les lignes « information » décrivent l'avancement (administrateur, paramètres).
-- =============================================================================
with
tables as (
  select c.relname, c.relrowsecurity
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
),
definer as (
  select p.oid, p.proname, p.oid::regprocedure::text as signature
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and p.prokind = 'f'
),
anon_definer as (
  select coalesce(string_agg(signature, ', ' order by signature), '') as list
  from definer where has_function_privilege('anon', oid, 'execute')
),
buckets as (
  select coalesce(string_agg(id || '=' || case when public then 'public' else 'privé' end, ', ' order by id), '') as list
  from storage.buckets
),
policies as (
  select coalesce(string_agg(policyname, ', ' order by policyname), '') as list, count(*) as n
  from pg_policies where schemaname = 'storage' and tablename = 'objects'
),
checks (ordre, niveau, controle, ok, detail) as (
  select 1, 'bloquant', 'Tables publiques protégées par la RLS',
         not exists (select 1 from tables where not relrowsecurity),
         (select count(*) || ' tables ; sans RLS : ' || coalesce(string_agg(relname, ', '), 'aucune') from tables where not relrowsecurity)
  union all
  select 2, 'bloquant', 'Fonctions privilégiées ouvertes aux visiteurs : uniquement les 3 prévues',
         (select list from anon_definer) = 'featured_photos(text), media_is_public(text,text), quiz_rules()',
         (select list from anon_definer)
  union all
  select 3, 'bloquant', 'Aucune fonction interne (préfixe _) exécutable par un joueur',
         not exists (select 1 from definer where left(proname, 1) = '_' and has_function_privilege('authenticated', oid, 'execute')),
         (select coalesce(string_agg(signature, ', '), 'aucune') from definer where left(proname, 1) = '_' and has_function_privilege('authenticated', oid, 'execute'))
  union all
  select 4, 'bloquant', 'bootstrap_super_admin réservé à l''éditeur SQL',
         not (has_function_privilege('anon', 'public.bootstrap_super_admin(text)', 'execute')
           or has_function_privilege('authenticated', 'public.bootstrap_super_admin(text)', 'execute')
           or has_function_privilege('service_role', 'public.bootstrap_super_admin(text)', 'execute')),
         'anon, authenticated, service_role'
  union all
  select 5, 'bloquant', 'Compartiments Storage : avatars public, médias privés',
         (select list from buckets) = 'avatars=public, collections=privé, destinations=privé, questions=privé',
         (select list from buckets)
  union all
  select 6, 'bloquant', 'Politiques Storage (11, dont media_staff_read et media_published_read)',
         (select n from policies) = 11 and (select list from policies) like '%media_published_read%' and (select list from policies) like '%media_staff_read%',
         (select n || ' : ' || list from policies)
  union all
  select 7, 'bloquant', 'Aucune question « DÉMO » (données de développement)',
         not exists (select 1 from public.questions where prompt_fr like '[DÉMO]%' or prompt_en like '[DEMO]%'),
         (select count(*) || ' question(s) marquée(s) DÉMO' from public.questions where prompt_fr like '[DÉMO]%' or prompt_en like '[DEMO]%')
  union all
  select 8, 'information', 'Super-administrateur créé (bootstrap_super_admin)',
         exists (select 1 from public.admin_members where role = 'super_admin'),
         (select count(*) || ' super-administrateur(s)' from public.admin_members where role = 'super_admin')
  union all
  select 9, 'information', 'Paramètres de jeu présents (18 clés validées)',
         (select count(*) from public.app_settings where key in ('calendar_rules', 'shop_rules', 'quiz_reward_rules', 'progression_rules',
           'daily_rules', 'streak_rules', 'daily_challenge_rules', 'category_quiz_rules', 'duel_rules', 'live_duel_rules', 'minigame_rules',
           'level_rewards', 'comeback_rules', 'season_rules', 'league_rules', 'regional_ranking_rules', 'honorary_title_rules', 'content_targets')) = 18,
         'valeurs écrites par docs/infrastructure/parametres-preproduction.sql (compte rendu de ce script)'
)
select ordre, niveau, controle, ok, detail from checks order by ordre;
