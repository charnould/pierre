---
title: 'Administration · Encyclopédie'
description: 'Déposer les archives Core Data HLM et documents internes dans PIERRE, configurer les affectations, publier via Reconstruire et préparer vos fichiers.'
sidebar:
  order: 20
  label: 'Admin · Encyclopédie'
---

L’`Encyclopédie` est le catalogue des documents et données que vous confiez à PIERRE. C’est à partir de ce catalogue que l’agent répond « comme un collègue de l’organisme » : procédures internes, coordonnées, consignes, exports métier.

Cette page décrit l’écran `Administration → Encyclopédie` ainsi que les règles de préparation de vos fichiers avant dépôt. Pour le contenu attendu des sept exports métier, consultez [Core Data HLM](/core-data-hlm/). Les comptes et droits d’accès se gèrent dans [Administration · Utilisateurs](/manuel/21-admin-utilisateurs/).

## À quoi ça sert

PIERRE ne « connaît » pas votre organisme tant que vous ne lui avez pas donné vos sources. L’encyclopédie sert à :

1. **Déposer** les fichiers (courriers-types, notes de service, tableaux, exports SI).
2. **Décider qui a le droit de s’en servir** — quels assistants et quels modules métier.
3. **Publier** une version à jour, que les équipes utilisent ensuite dans leur travail quotidien.

Tant qu’un document n’est affecté à personne, il reste visible dans la liste mais **n’est transmis à aucun assistant**. Tant que vous n’avez pas reconstruit après une modification, les équipes continuent d’utiliser **la version précédente** déjà publiée.

## Qui peut y accéder

Uniquement les **administrateurs**, depuis `Administration → Encyclopédie`.

## Lire l’écran

### Barre du haut

| Élément                | Rôle                                                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `Rechercher`           | Filtre les **autres sources** (titre, nom de fichier, nom d’onglet). Les sept lignes Core Data restent toujours affichées. |
| Message de statut      | Indique si une reconstruction est en cours, si elle a réussi ou échoué, ou s’il faut republier.                            |
| `Jetons OTTO`          | Ouvre la gestion des jetons d’ingestion `otto push` (URL `/otto`, création par nom avec affichage unique, révocation).     |
| `Reconstruire`         | Publie le catalogue actuel. Indisponible pendant une reconstruction.                                                       |
| `Ajouter des fichiers` | Ouvre le sélecteur de fichiers de votre ordinateur. Plusieurs fichiers peuvent être choisis d’un coup.                     |

### Deux rubriques distinctes

| Rubrique         | Ce que vous y voyez                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------- |
| `Core Data HLM`  | Les **sept** exports attendus du SI, même s’ils n’ont pas encore été déposés.               |
| `Autres sources` | Tous les autres documents : Word, Markdown, CSV ordinaires, onglets Excel. Affectés ou non. |

## Core Data HLM

Ce sont les sept photographies métier que PIERRE sait relier entre elles :

| Fichier attendu                 | Contenu métier                                                  |
| ------------------------------- | --------------------------------------------------------------- |
| `core.patrimoine.csv`           | Patrimoine physique en gestion et occupation                    |
| `core.baux.csv`                 | Baux et dossiers locataires                                     |
| `core.communes.csv`             | Référentiel des communes et zonages                             |
| `core.ecritures_locataires.csv` | Écritures comptables des comptes locataires                     |
| `core.reclamations.csv`         | Réclamations, demandes et relation client                       |
| `core.candidatures.csv`         | Candidatures et propositions de logement                        |
| `core.prestations_travaux.csv`  | Prestations de commandes de travaux, diagnostics et fournitures |

> [!WARNING]
> **Instantané complet et dépôt `.zip` OTTO** — Chaque export Core Data doit être **complet à la date d’extraction** (tout le périmètre, pas seulement les nouveautés) : un nouvel envoi remplace le précédent. En automatisation DSI, le dépôt passe par `otto push <lot> https://<instance>/otto` ; depuis l’écran Desktop, déposez uniquement une **archive `.zip` produite par `otto build` ou `otto demo`** (les fichiers `core.*.csv` isolés sont refusés).

### Enrichissements automatiques et colonnes réservées dans PIERRE

- **Colonnes réservées par [CARL](/core-models-hlm/carl/) (`core.reclamations.csv` et `core.prestations_travaux.csv`)** — PIERRE qualifie automatiquement chaque réclamation et chaque prestation travaux avec CARL sur son contrat unifié à 11 clés : **ne pas nommer une colonne libre** `domaine`, `motif`, `integrite`, `ton`, `actes`, `metiers`, `ouvrages`, `lieux`, `espaces`, `imputations` ou `signaux`.
- **Référentiel communal (`core.communes.csv`)** — fourni directement par `otto build` et relié à `core.patrimoine.csv` via `code_commune_insee`.

## Ajouter et configurer des fichiers

1. **Sélectionner les fichiers** — Cliquez sur `Ajouter des fichiers` et sélectionnez un ou plusieurs fichiers parmi les formats acceptés (`.zip` OTTO, `.docx`, `.md`, `.csv`, `.xlsx`/`.xls`/`.xlsm`/`.xlsb`). Les PDF et images sont refusés.
2. **Régler le titre et la ligne d’en-tête** — Donnez un titre explicite pour un humain (`Procédure trouble du voisinage`, pas `DOC_VF2`). Pour un classeur Excel, chaque onglet non vide est défusionné automatiquement et son aperçu numéroté permet de choisir la ligne d’en-tête.
3. **Affecter les assistants et modules** — Cochez les **chatbots** et **modules** autorisés à lire cette source, puis cliquez sur `Enregistrer`. Sans case cochée, la ligne reste `Non affecté`.
4. **Publier avec Reconstruire** — Cliquez sur `Reconstruire` dans la barre du haut pour publier la nouvelle version aux équipes.

> [!TIP]
> **Mettre à jour un document sans perdre sa configuration** — Pour mettre à jour un document déjà présent, redéposez un fichier **portant exactement le même nom** : son titre, ses droits et ses réglages d’onglets sont conservés. Les fichiers poussés par la DSI via `otto push` qui sont déjà affectés se reconstruisent automatiquement.

> [!WARNING]
> **Droits documentaires vs droits collaborateurs** — Les affectations dans l’Encyclopédie déterminent qui a le droit de _lire_ la source. Les accès des collaborateurs aux modules et assistants se gèrent séparément dans [Administration · Utilisateurs](/manuel/21-admin-utilisateurs/).

## Comprendre les états d’une ligne et les actions

| Badge          | Signification                                                                            |
| -------------- | ---------------------------------------------------------------------------------------- |
| `Absent`       | Core Data : aucun fichier n’a encore été déposé pour cet export.                         |
| `À configurer` | Onglet Excel : la ligne d’en-tête reste à choisir (ou la structure d’en-têtes a changé). |
| `Non affecté`  | Le fichier est là, mais aucun assistant ni module n’est coché. Inutilisé.                |
| `À construire` | Affecté, mais pas encore publié (catalogue modifié, ou jamais construit).                |
| `En cours`     | Une reconstruction est en train de tourner.                                              |
| `OK`           | Dernière reconstruction réussie pour cette entrée.                                       |
| `KO`           | Échec lors de la dernière tentative ; **la version précédente reste en service**.        |

Actions disponibles sur chaque ligne : `Modifier` (ouvre la configuration), `Désaffecter` (retire les affectations sans supprimer le fichier), `Supprimer` (supprime définitivement un fichier Word/Markdown/CSV), `Retirer` (retire un seul onglet d’un classeur Excel).

## Préparer vos documents pour PIERRE

### Formats acceptés

| Format                                    | Usage typique                          | Comment PIERRE le lit                                            |
| ----------------------------------------- | -------------------------------------- | ---------------------------------------------------------------- |
| Archive Core Data (`.zip` OTTO)           | Instantané Core Data HLM complet       | Décompressé atomiquement ; remplace le socle en une transaction  |
| Word (`.docx`) / Markdown (`.md`)         | Notes, procédures, modèles de courrier | Texte structuré complet (1 document = 1 ligne FTS5)              |
| CSV (`.csv`)                              | Listes et exports tabulaires           | UTF-8, séparateur `;`, première ligne = noms de colonnes uniques |
| Excel (`.xlsx`, `.xls`, `.xlsm`, `.xlsb`) | Tableaux à plusieurs onglets           | Un onglet = une ligne ; défusion automatique                     |

> [!WARNING]
> **Contenus ignorés** — Les fichiers `.pdf`, `.jpeg`, `.png` ainsi que **les images intégrées dans vos fichiers `.docx` et `.md`** ne sont pas interprétés par PIERRE lors de l’indexation encyclopédique.

### Rédiger vos `.docx` et `.md`

Rédigez chaque note comme pour un nouveau collègue : titres et sous-titres clairs, un sujet par document, acronymes définis (ou évités), orthographe soignée et balisage Markdown propre (`#`, `##`, `**gras**`, `*italique*`).

### Structurer vos classeurs Excel

1. **Structurez vos données en vrai tableau**, pas en mise en page visuelle : chaque ligne doit être une entrée autonome, sans colonnes sans titre ni noms dupliqués.
2. **Donnez des noms de colonnes explicites** (`Solde locataire` plutôt que `49_3`).
3. **Évitez de fusionner les cellules** autant que possible, et ajoutez une colonne de regroupement lorsque c’est utile.

![Exemple de tableau Excel bien structuré pour PIERRE](/images/ok.png 'Bon exemple : un vrai tableau, une ligne par entrée, en-têtes explicites.')

![Exemple de feuille Excel en mise en page visuelle inexploitable](/images/ko.png 'À éviter : mise en page visuelle et cellules fusionnées illisibles en SQL.')

## Si quelque chose ne va pas

| Situation                     | Que faire                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------ |
| `Encyclopédie indisponible`   | Vérifiez que l’application est bien connectée à l’instance, puis `Réessayer`.              |
| Un Core Data reste `Absent`   | Déposez une archive `.zip` produite par `otto build` ou vérifiez le nom exact.             |
| Une ligne reste `Non affecté` | Ouvrez la configuration et cochez au moins un profil ou un module.                         |
| Badge `KO`                    | La version précédente reste en service. Corrigez le fichier, redéposez puis reconstruisez. |
| Un format est refusé          | Seuls `.zip` OTTO, Word, Markdown, CSV et Excel sont acceptés.                             |
