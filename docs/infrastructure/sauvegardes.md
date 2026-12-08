# Sauvegardes, restauration et reprise après incident

> Aucune sauvegarde de production n'est créée, déplacée ou supprimée sans autorisation.
>
> **Une sauvegarde n'est jamais considérée comme fiable tant qu'une restauration d'essai n'a pas réussi.**

## Ce qui est sauvegardé

| Données | Où | Couverture |
|---|---|---|
| Comptes (Auth), profils, progression, récompenses, grand livre, classements, compétitions, questions, destinations, sources, statistiques | Base PostgreSQL du projet Supabase | Sauvegardes Supabase, plus une sauvegarde logique |
| Fichiers des médias (photos de destinations et de questions, visuels de collections) | Supabase Storage | **Non inclus dans les sauvegardes de base Supabase** : copie séparée nécessaire |
| Schéma | Migrations du dépôt Git (`supabase/migrations`) | Reconstruit à l'identique par les migrations |
| Configuration | `supabase/config.toml`, réglages du tableau de bord, secrets | Secrets à consigner dans un coffre de l'équipe (jamais dans Git) |

## Stratégie proposée [AUTORISATION]

1. **Sauvegardes Supabase :**
   - quotidiennes, selon le plan souscrit ;
   - restauration à un instant donné (PITR) selon l'offre choisie. Cela relève d'une décision de facturation.
2. **Sauvegarde logique hebdomadaire :**
   - `supabase db dump --data-only`, plus `supabase db dump` (rôles et schéma pour contrôle) ;
   - chiffrée et stockée hors de Supabase, chez un stockage à choisir.
3. **Médias :** copie hebdomadaire des compartiments `destinations`, `questions` et `collections`, par synchronisation avec l'API Storage.
4. **Rétention :**
   - 7 sauvegardes quotidiennes, 4 hebdomadaires, 6 mensuelles (à valider) ;
   - aucune suppression automatique sans validation.
5. **Restauration d'essai mensuelle**, obligatoire, consignée dans le journal ci-dessous.

## Outils du dépôt (testés localement)

- `scripts/backup/logical-backup.mjs`. La sauvegarde contient un manifeste : version des migrations, puis pour chaque table un nombre de lignes et une empreinte SHA-256 du contenu trié. La restauration se fait dans une base **neuve** reconstruite par les migrations, puis le module contrôle :
  - les empreintes ;
  - les références orphelines ;
  - l'absence de solde de Quiz Coins négatif.
- `npm run local:backup` : sauvegarde du backend local, suivie d'une restauration d'essai automatique dans une base neuve. Il faut arrêter le backend local avant.
  - **Interdit : restaurer une sauvegarde du backend local (`.localdb-backups/…`) dans un projet Supabase réel** (préproduction ou production). Elle contient les paramètres de jeu provisoires non validés, les comptes de test `@local.test` et le contenu « DÉMO ». La restauration désactive les déclencheurs (`session_replication_role = replica`), donc le refus du contenu « DÉMO » ne s'appliquerait pas. Ces sauvegardes ne servent qu'à la base locale de développement.
- `supabase/tests/backup_restore.test.ts`, test reproductible :
  - données réelles du jeu, sauvegarde, puis restauration dans une base neuve ;
  - empreintes identiques, progression identique, RLS toujours active, compteurs repris ;
  - une sauvegarde altérée ou des références orphelines sont **détectées**.

## Procédure de restauration (production) [AUTORISATION]

1. Déclarer l'incident dans le journal : heure, symptôme, décision.
2. Mettre le jeu en maintenance auprès de l'hébergeur, pour arrêter les écritures.
3. Choisir le point de restauration : sauvegarde Supabase ou PITR, sinon sauvegarde logique **du même projet**. Jamais une sauvegarde du backend local (voir « Outils du dépôt »).
4. Restaurer **d'abord dans un projet de préproduction**, puis vérifier :
   - nombres de lignes et empreintes, en comparant le manifeste ou les comptages ;
   - références ;
   - soldes ;
   - connexion d'un compte de test ;
   - lecture des médias.
5. Restaurer en production, refaire les mêmes contrôles, puis lever la maintenance.
6. Consigner le résultat et la perte de données éventuelle (période entre la sauvegarde et l'incident).

## Reprise après incident (résumé)

| Incident | Action |
|---|---|
| Panne Supabase | Page d'état Supabase. Le jeu affiche déjà « connexion perdue » et reprend seul. Aucune action sur les données. |
| Erreur de migration | Les migrations sont transactionnelles. Corriger par une **nouvelle** migration, jamais en modifiant une migration appliquée. |
| Données corrompues ou supprimées | Procédure de restauration ci-dessus, d'abord en préproduction. |
| Fuite d'une clé | Révoquer et régénérer la clé dans le tableau de bord, mettre à jour les secrets, reconstruire et republier. La clé publique seule ne donne accès qu'à ce que la RLS autorise. |
| Compte administrateur compromis | Un super-administrateur suspend le membre, puis on consulte `audit_logs`. |

## Journal des opérations (modèle)

| Date | Opération | Environnement | Auteur | Sauvegarde ou point | Restauration d'essai | Résultat |
|---|---|---|---|---|---|---|
| 2026-12-08 | Sauvegarde logique et restauration d'essai | Backend **local** (données de test) | Équipe technique | `.localdb-backups/…` (72 tables, 1 422 lignes) | Base neuve, empreintes identiques | Réussi |
