-- =============================================================================
-- Migration 0029 — Badges et trophée réels des paliers de série quotidienne.
--
-- Décision du porteur du projet (08/12/2026, docs/lancement/decisions-blocages.md, paramètre 6) :
--   série de 7 jours  → 50 Quiz Coins et un badge ;
--   série de 15 jours → un trophée ;
--   série de 30 jours → 200 Quiz Coins, 2 indices, 2 bonus 50/50 et un badge rare.
--
-- Cette migration ajoute seulement les trois entrées du catalogue (aucune image : la table
-- n'en contient pas). Elles sont créées INACTIVES : invisibles pour les joueurs et jamais
-- attribuées tant qu'une personne autorisée ne les active pas. C'est ce que fait le script
-- relu docs/infrastructure/parametres-preproduction.sql, en même temps que streak_rules.
-- Les paramètres de jeu (app_settings) restent « en attente » : aucune valeur n'est posée ici.
--
-- Critère d'obtention : le palier de streak_rules qui référence la clé (série de jours
-- consécutifs où le joueur réclame sa récompense quotidienne). Noms et descriptions
-- modifiables dans le back-office (Contenus annexes → Badges) ; les clés restent stables.
--
-- Complète la migration 0020 sans la modifier. Idempotente : ne remplace aucune ligne existante.
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

insert into public.badges (key, kind, rarity, name_fr, name_en, description_fr, description_en, is_active, sort_order) values
  ('serie_7_jours', 'badge', 'common', 'Semaine assidue', 'Dedicated week',
   'Réclamer sa récompense quotidienne 7 jours de suite.',
   'Claim the daily reward 7 days in a row.', false, 107),
  ('serie_15_jours', 'trophy', 'rare', 'Trophée de la quinzaine', 'Fortnight trophy',
   'Réclamer sa récompense quotidienne 15 jours de suite.',
   'Claim the daily reward 15 days in a row.', false, 115),
  ('serie_30_jours', 'badge', 'rare', 'Fidèle du mois', 'Loyal for a month',
   'Réclamer sa récompense quotidienne 30 jours de suite. Badge rare.',
   'Claim the daily reward 30 days in a row. Rare badge.', false, 130)
on conflict (key) do nothing;
