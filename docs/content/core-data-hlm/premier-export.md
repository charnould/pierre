---
title: 'Premier export ERP en 1 heure'
description: 'Guide pratique DSI pour sortir les 2 premiers fichiers Core Data HLM depuis votre ERP (Ulis, Ikos, Prem’Habitat, Cassiopae, Aravis…), normaliser sans PII via otto build et résoudre les 6 erreurs fréquentes.'
audience: technique
sidebar:
  order: 1
  label: 'Premier export (1 h)'
  badge:
    text: '1 h'
    variant: 'tip'
---

Vous n’avez pas besoin de modéliser les 124 colonnes du standard — dont 114 à extraire de votre ERP, les 10 dernières étant générées — pour démarrer. **En une heure**, votre DSI peut produire un premier lot Core Data HLM 100 % conforme — et sans aucune donnée nominative (`--no-pii`) — à partir de **deux simples requêtes SQL** sur votre ERP.

## Ce dont vous avez besoin pour commencer

- **2 fichiers seulement à extraire de votre ERP** : `patrimoine.csv` (**4 colonnes obligatoires**) et `baux.csv` (**5 colonnes obligatoires**).
- **`otto` installé sur votre poste ou serveur d’extraction** ([OTTO (outil ETL)](/core-data-hlm/otto/#installation)) — un exécutable autonome sans dépendance.
- **Zéro nettoyage manuel** : laissez votre ERP sortir du Windows-1252, des `;`, des dates `DD/MM/YYYY`, des anciens codes communes ou des téléphones `06 12…` ; `otto build` convertit tout automatiquement.

## Pas-à-pas : votre premier lot conforme en 4 étapes

### 1. Écrire deux extractions minimales depuis votre ERP

Quel que soit votre progiciel (Ulis, Ikos, Prem’Habitat, Cassiopae, Aravis, Immoware…), sortez
deux fichiers CSV plats dans un dossier `./brut/` en commençant par les seules colonnes
obligatoires (plus quelques colonnes métier utiles si vous les avez sous la main) :

| Fichier              | Colonnes strictement requises                                                 | Correspondance ERP classique                                                                         |
| -------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **`patrimoine.csv`** | `id_lot`, `statut_patrimonial`, `nature_du_lot`, `code_commune_insee`         | Table des unités de gestion / lots physiques (1 ligne = 1 logement, garage, parking, box, commerce…) |
| **`baux.csv`**       | `id_bail`, `id_client`, `id_lot_principal`, `type_titulaire`, `debut_bail_le` | Table des contrats locatifs (1 ligne = 1 contrat ; le lot principal est le logement, pas le garage)  |

**Trois réflexes qui évitent 90 % des pièges ERP :**

1. **Gardez les zéros en tête** sur les codes (`code_commune_insee`, `id_rpls`, `numero_demande_sne`) : en SQL, castez-les en texte (`VARCHAR` / `LPAD(..., 5, '0')`).
2. **Ne mettez jamais un bail futur dans `patrimoine.id_bail_occupant`** : ce champ reflète uniquement qui est **physiquement dans les lieux** à la date d’extraction (`null` si le lot est vacant).
3. **Ne mettez jamais une date de reconduction tacite dans `baux.fin_juridique_bail_le`** : laissez cette colonne vide tant qu’aucun congé ni résiliation ferme n’existe.

### 2. Normaliser et pseudonymiser avec otto build --no-pii

Lancez `otto build` sur votre dossier brut. L’option `--no-pii` vide automatiquement les 8
colonnes directement identifiantes pour un premier pilote serein vis-à-vis de votre DPO :

```bash title="Poste ou serveur DSI"
otto build ./brut/ ./premier-lot-no-pii.zip --no-pii
```

En un seul passage, `otto build` corrige l’encodage, normalise dates et téléphones, migre les
anciens codes INSEE de communes fusionnées, génère automatiquement `core.communes.csv` et
`core.meta.json`, et audite le résultat avant d’écrire l’archive.

### 3. Lire le rapport d’audit et distinguer ERROR vs WARNING

Si `otto build` affiche des **`WARNING`** et quitte avec le code `0`, **votre lot est déjà
conforme et exploitable** : les `WARNING` signalent simplement des scories historiques de votre
ERP (ex. surface manquante ou bail ancien atypique) afin de ne jamais vous pousser à masquer de
vrais dossiers.

Si `otto build` s’arrête avec une **`ERROR`**, il affiche jusqu’à 5 exemples exacts (numéro de
ligne et colonne) : corrigez uniquement ces points bloquants à l’aide du tableau ci-dessous.

### 4. Tester localement puis livrer vers PIERRE

Ouvrez votre archive `./premier-lot-no-pii.zip` dans PIERRE (`Administration → Encyclopédie`)
ou poussez-la automatiquement via `otto push` ([Alimentation ERP](/installer/erp-otto/)) :

```bash title="Livraison HTTPS sécurisée"
OTTO_TOKEN_FILE=/etc/otto/token \
  otto push ./premier-lot-no-pii.zip https://ia.bailleur.fr/otto --no-pii --json
```

## Les 6 erreurs bloquantes les plus fréquentes (et leur correctif)

| Erreur fréquente au 1er `otto build`                                                      | Cause habituelle dans l’ERP                                                                              | Correctif immédiat                                                                                                             |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Code commune INSEE inconnu (`code_commune_insee`)**                                     | Zéro en tête perdu (`1053` au lieu de `01053`) ou code postal exporté à la place du code INSEE           | Exporter le code officiel géographique INSEE sur 5 caractères en texte (`LPAD(..., 5, '0')`)                                   |
| **Doublon de clé primaire (`id_lot` ou `id_bail`)**                                       | Jointure 1-N dans la requête d’extraction (ex. 1 bail multiplié par ses 2 cotitulaires ou ses 2 garages) | Agréger cotitulaires et annexes en texte multi-lignes (`\n`) pour garantir **1 ligne = 1 lot** / **1 bail**                    |
| **Clé étrangère critique absente (`id_bail_occupant` ou `ecritures_locataires.id_bail`)** | Un lot pointe vers un bail filtré hors périmètre (ou un bail annulé)                                     | Inclure dans `baux.csv` **tout bail référencé** par `patrimoine` ou `ecritures_locataires`                                     |
| **Valeur hors énumération (`statut_patrimonial` ou `nature_du_lot`)**                     | Code interne ERP (`ACTIF`, `LOGT`, `PARK`) non transcodé                                                 | Mapper via un `CASE WHEN` vers les valeurs fermées documentées dans [`core.patrimoine.csv`](/core-data-hlm/tables/patrimoine/) |
| **Inversion de signe majoritaire (`ecritures_locataires`)**                               | Encaissements exportés en positif et loyers en négatif                                                   | Appliquer la convention unique : **`> 0` augmente la dette** (loyer), **`< 0` diminue la dette** (paiement, APL)               |
| **Cellule PII résiduelle avec `--no-pii` (`ERR_PII_PRESENT`)**                            | Un fichier déjà généré sans `--no-pii` est poussé avec `otto push --no-pii`                              | Reconstruire l’archive avec `otto build ... --no-pii` avant de pousser                                                         |

## Et ensuite ? Enrichir au fil de vos priorités

Une fois `patrimoine` et `baux` en place, ajoutez un par un les 4 modules optionnels dans [Tables ERP](/core-data-hlm/tables/) :

1. **[`ecritures_locataires`](/core-data-hlm/tables/ecritures-locataires/)** (4 colonnes obligatoires) — débloque le pilotage des impayés et la détection des coupures d’APL ;
2. **[`reclamations`](/core-data-hlm/tables/reclamations/)** (2 colonnes obligatoires) — débloque la qualification automatique par [CARL](/core-models-hlm/carl/) et le module Réclamations ;
3. **[`prestations_travaux`](/core-data-hlm/tables/prestations-travaux/)** (3 colonnes obligatoires) — débloque la qualification par [CARL](/core-models-hlm/carl/) et le suivi chantier, TVA et relocation ;
4. **[`candidatures`](/core-data-hlm/tables/candidatures/)** (3 colonnes obligatoires) — débloque l’analyse de la vacance, des refus de visite et des séances CALEOL.
