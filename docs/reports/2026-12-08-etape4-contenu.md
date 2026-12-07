# Étape 4/8 — Constitution du contenu camerounais : état au 08/12/2026

Chiffres réels de la base locale (backend local, après application de la migration 0022). Une paire FR/EN compte pour **une** question ; les données de démonstration sont exclues (18 questions et 2 destinations de démonstration, comptées à part).

## 1. Ce qui a été construit

| Élément | Fichier | Rôle |
|---|---|---|
| Migration 0022 (complémentaire) | `supabase/migrations/20261204002200_content_production.sql` | Lots, identifiants stables (`content_key`), import contrôlé avec aperçu, contrôles de qualité, actions groupées **sans validation groupée**, tableau de suivi, catalogue de planification (`destination_plan`), objectifs `content_targets` (10 000 / 170) |
| Registre des sources | `content/sources/registry.json` | Seules les sources réellement consultées (hdx, unesco-cm, prc-constitution) |
| Catalogue des destinations | `content/catalog/destinations.json` (généré par `scripts/content/build-catalog.mjs`) | 173 candidates, jamais jouables |
| Lots de questions | `content/questions/batches/*.json` | Format d'import du back-office |
| Chargeur | `scripts/content/library.mjs` + `scripts/local-backend/bootstrap.mjs` | Validation des fichiers, chargement idempotent en local, import des lots par la même fonction contrôlée que le back-office |
| Back-office | `apps/admin/src/content/*` (route `/contenu`, FR/EN) | Suivi, qualité, import (aperçu obligatoire), actions groupées, catalogue (rattacher / écarter) |
| Proposition de répartition | `scripts/local-backend/local-settings.json` (`content_targets`) | **Non décidée** : appliquée en local uniquement ; la base garde des répartitions vides |

## 2. Catalogue des destinations

173 candidates (objectif ~170), sans doublon (clé unique ; nom unique par région) :

| Région | AD | CE | ES | EN | LT | NO | NW | OU | SU | SW |
|---|---|---|---|---|---|---|---|---|---|---|
| Candidates | 14 | 22 | 14 | 19 | 16 | 14 | 18 | 22 | 16 | 18 |

- Types : 10 chefs-lieux de région, 49 chefs-lieux de département, 60 villes, 8 villages, 20 sites naturels, 16 aires protégées, 10 sites patrimoniaux.
- Vagues : 12 (vague 1 = Centre), 31, 58, 72.
- **Justification sourcée : 79** (59 → HDX/OCHA COD-AB, 20 → page UNESCO du Cameroun). **94 sont marquées « à sourcer »** (villes secondaires, sites naturels, aires protégées).
- **Destinations documentées : 1 sur 173** (Yaoundé : 12 rubriques FR/EN remplies, en brouillon). **Destinations jouables : 0.** Aucune destination n'a été créée ni publiée par le catalogue.

## 3. Questions

| | Total | Bilingues | Brouillons | Validées | Publiées | Origine humaine | Origine IA |
|---|---|---|---|---|---|---|---|
| Questions distinctes | **26** | 26 | 26 | **0** | **0** | 0 | 26 |

- Avant cette étape : 5 (Yaoundé). Nouveaux lots : `unesco-patrimoine-2026-12` (18) et `constitution-1996-2026-12` (3).
- Par catégorie : environnement 7, histoire 6, politique 4, culture 3, tourisme 3, géographie 2, arts 1 ; musique, sport, religion, cinéma, personnalités et sciences : 0.
- Par région : Centre 5 ; nationales 21 ; autres régions 0.
- Progression vers 10 000 : 0,3 % (préparées) ; **0 % publiées**.
- Toutes les questions des lots ont été rédigées avec l'aide de l'IA : origine `ai_generated` déclarée et immuable. Elles **ne peuvent être ni validées ni publiées** dans le système actuel (vérifié par les tests : la base refuse la validation et le changement d'origine).
- Contrôle de qualité sur la base locale : 26 questions, 0 doublon exact, 0 erreur de structure ; 6 signalements « question très proche » (faux positifs lexicaux : formulation commune « liste indicative du Cameroun », faits différents) ; 26 « origine IA ».

## 4. Sources utilisées (consultées)

- UNESCO World Heritage Centre, page État partie Cameroun — https://whc.unesco.org/en/statesparties/cm (07/12/2026).
- Présidence de la République, page Constitution — https://www.prc.cm/fr/le-cameroun/constitution (07/12/2026, intitulé et préambule seulement).
- HDX / OCHA, COD-AB Cameroun (source INC) — https://data.humdata.org/dataset/cod-ab-cmr (04/12/2026).
- Sources de la fiche Yaoundé (MINAT, ARC, Conseil régional, INS, Universalis, GCatholic), inchangées.

## 5. Images

Aucune image téléchargée ni ajoutée à cette étape. Aucune question photo dans les lots (l'import refuse le format `photo_id` : passage obligatoire par l'éditeur, qui exige des droits vérifiés).

## 6. Tests et vérifications

- Nouveaux tests : `supabase/tests/content_production.test.ts` (6), `supabase/tests/content_library.test.ts` (6), `apps/admin/src/content/content.test.tsx` (4) — tous réussis. `local_backend.test.ts` adapté (5 questions Yaoundé + lots).
- Suite complète : 654 réussis, **1 échec hors périmètre** : `progression.test.ts` (calendrier de 7 jours) compare `current_date` (UTC) au jour du jeu (fuseau Africa/Douala) ; il échoue seulement entre 23 h et minuit UTC. Non modifié.
- `npm run typecheck` et `npm run build` : réussis (vérification du bundle de production comprise).
- Navigateur (backend local, compte admin de test) : page `/contenu` à 375 px et 1280 px, sans débordement ni erreur console ; contrôles de qualité lancés.

## 7. Blocages restants

1. **Validation humaine** : 0 question validable. Toutes les questions préparées sont d'origine IA ; atteindre 10 000 questions publiées exige une rédaction ou une réécriture humaine réelle, par une personne autorisée.
2. **« Chef-lieu » à confirmer** : le jeu COD-AB (HDX) établit les départements et leurs limites ; la désignation des chefs-lieux doit être confirmée sur un texte officiel (MINAT, décrets) avant d'être utilisée en question.
3. **94 candidates sans justification sourcée**, et plusieurs départements ou régions « à confirmer » (Njock, Diy-Gid-Biy, Bidzar, Shum Laka, Campo-Ma'an, Ekom-Nkam, Métché, Mbam et Djérem, Dja).
4. **Pages UNESCO des biens inaccessibles** (403) : aucun détail sur les biens eux-mêmes (pays du Trinational de la Sangha, descriptions).
5. **Yaoundé** : coordonnées à vérifier par une personne ; population actuelle, normales climatiques, décrets municipaux, dates de monuments, altitude du mont Fébé, langues parlées : non sourcés (liste `toVerify` de la fiche).
6. **Répartition par catégorie et par région** : proposition locale uniquement, à décider par l'équipe éditoriale.
7. Catégories sans aucune question : musique, sport, religion, cinéma, personnalités, sciences.

Rien n'a été déployé, poussé ni envoyé vers Supabase distant.
