# Décision produit — Règles des pseudonymes (V1.0, définitives)

- **Date :** 4 décembre 2026
- **Statut :** ✅ validée par le porteur du projet, définitive pour la V1.0 — **sujet clôturé** (à rouvrir seulement en cas de problème technique ou de sécurité avéré)
- **Remplace :** les règles provisoires des migrations 0001 et 0003 (non modifiées, voir « Migration »)

## 1. Règles

| # | Règle | Détail |
|---|---|---|
| R1 | **Longueur** | 3 à 20 caractères, espaces de début et de fin retirés côté client |
| R2 | **Lettres** | Alphabet latin, accents compris (é, è, ï, ç, ñ, ø, ł, ş, ễ…), et lettres des langues camerounaises : **ɓ ɗ ə ɛ ɔ ŋ**, ainsi que ɨ ʉ ƴ, et leurs majuscules (Ɓ Ɗ Ə Ɛ Ɔ Ŋ Ɨ Ʉ Ƴ) |
| R3 | **Chiffres** | ASCII uniquement : `0` à `9` |
| R4 | **Séparateurs** | `_`, `-` et `.`, jamais en première position |
| R5 | **Interdits** | Cyrillique, grec, arabe, chinois, etc. ; chiffres non ASCII (١٢٣, ０…) ; caractères pleine chasse ; emoji ; accent combinant isolé (une lettre doit être saisie précomposée) ; **sosies visuels** (liste §2) |
| R6 | **Unicité** | Insensible à la casse, aux accents et aux lettres barrées (§3) |
| R7 | **Noms réservés** | Refusés **uniquement en correspondance exacte** après la même normalisation que R6 |

## 2. Sosies visuels exclus (liste fermée)

Ces caractères ressemblent à une lettre ordinaire et permettraient d'usurper un pseudonyme ou un nom réservé. Ils sont refusés :

- symboles phonétiques autres que ɓ ɔ ɗ ə ɛ ɨ ʉ : `ɑ` (alpha), `ɡ` (g phonétique), `ɪ ʀ ʙ ʏ ʜ ʟ ɴ` (petites capitales), etc. ;
- petites capitales du bloc phonétique (`ᴀ ᴅ ᴇ`…) ;
- `ı` (i sans point), `ĸ` (kra), `ſ` (s long), `ŀ`/`Ŀ` (l à point médian), `ŉ` ;
- ligatures et digrammes : `ĳ Ĳ`, `ǆ ǅ Ǆ`, `ǉ`, `ǌ`… ;
- lettres-clics `ǀ ǁ ǂ ǃ` (sosies de `l`, `||`, `!`) ;
- `ǝ`/`Ǝ` (e culbuté, sosie de `ə`), yogh `ȝ`, et les lettres rares de la fin des blocs latins (`ẚ ẛ ẞ`, `Ỻ` à `ỿ`).

L'alphabet exact est défini en un seul endroit par paquet, et vérifié identique entre client et serveur sur environ 12 000 caractères par test automatique.

## 3. Normalisation (unicité et noms réservés)

1. Décomposition Unicode (NFD) puis suppression des accents combinants (U+0300 à U+036F).
2. Lettres barrées ramenées à leur base : `ø→o`, `ł→l`, `đ/ð→d`, `ħ→h`, `ƀ/Ƀ→b`, `ŧ→t`, `ɨ/Ɨ→i`, `ʉ/Ʉ→u`.
3. Minuscules.

Exemples :

- `Mbappé` = `MBAPPE` = `Mbappè`, et `Bjørn` = `Bjorn` : un seul des deux peut exister.
- `Ádmin` et `ADMIN` sont refusés comme `admin`.
- `Ɓɔŋgɛ` ≠ `Bonge` : les lettres à crochet et ŋ sont des **lettres distinctes** des langues camerounaises. Elles ne sont pas ramenées aux lettres ordinaires ; seule leur casse est ignorée.
- `admin_237`, `Admin.Cmr`, `superadmin` et `Adm1n` sont **acceptés**, car ce n'est pas une correspondance exacte.

## 4. Où les règles sont appliquées

| Couche | Élément | Rôle |
|---|---|---|
| Interface | `packages/shared/src/pseudonym.ts` (`validatePseudonym`, `foldPseudonym`) | Retour immédiat dans le formulaire ; mode simulé |
| Fonctions serveur | `_assert_pseudonym_allowed` utilisée par `create_my_profile`, `change_my_pseudonym`, `is_pseudonym_available` | Erreurs `pseudonym_invalid`, `pseudonym_reserved`, `pseudonym_taken` |
| Base de données | contrainte `profiles_pseudonym_format`, index unique `profiles_pseudonym_fold_key` sur `pseudonym_fold(pseudonym)`, déclencheur des noms réservés | Font foi, même pour une écriture privilégiée hors fonctions |
| Tests | `supabase/tests/pseudonym_rules.test.ts` | Parité client ↔ serveur, sosies, variantes, noms réservés exacts |

## 5. Migration

- Nouvelle migration `supabase/migrations/20261204000400_pseudonym_rules_v1.sql`. Les migrations 0001 à 0003 ne sont **pas modifiées**.
- Si des profils existants enfreignent ces règles (doublon après normalisation, sosie), la migration **échoue** au lieu de modifier un pseudonyme en silence. Ces profils devront être traités au cas par cas avant de relancer.
- Elle n'est appliquée à **aucun** projet Supabase distant. Avant de l'appliquer, vérifier sur le vrai projet que `lower()` et `normalize()` se comportent comme dans les tests (PGlite).
