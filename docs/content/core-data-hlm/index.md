---
title: 'Core Data HLM'
description: 'Standard ouvert de 7 tables CSV et 1 manifeste JSON en français explicite pour le logement social, accompagné de la CLI ETL otto et de OTTO-bench.'
audience: technique
sidebar:
  order: 0
  label: "Vue d'ensemble"
---

`v1.0.0-beta.8` · `CC BY 4.0 · Apache 2.0`

**Core Data HLM** est né d’une conviction forgée au contact du terrain, chez [Grand Dijon Habitat](https://www.granddijonhabitat.fr/), autant que d’un constat simple. Si une intelligence artificielle ne sait répondre à cette question, elle n’est d’aucune utilité au mouvement HLM : _quels logements disposent d’un nouveau bail futur déjà signé, mais sont concernés par un bon de travaux de relocation non encore terminé dont la date de fin prévue dépasse la date d’entrée du locataire ?_

Si l’on attend d’une intelligence artificielle qu’elle épaule utilement les équipes, elle ne peut en savoir moins que ces mêmes équipes. Après coup, la proposition a tout d’une évidence : **l’IA HLM ne commence pas avec plus d’intelligence, mais avec de meilleures données.** Et pourtant, les réflexions actuelles sur l’intelligence artificielle HLM semblent faire comme si la question de la donnée allait de soi.

**Or, elle ne va pas de soi.** Si tous les bailleurs sociaux exercent, à quelques nuances près, les mêmes métiers, ces réalités communes vivent dans des ERP distincts, dont les structures et les nomenclatures internes ont été conçues pour la gestion quotidienne — non pour offrir un langage commun immédiatement intelligible par une IA.

C’est précisément ce langage commun que propose **Core Data HLM** : un **standard ouvert de sept tables CSV** (RFC 4180, UTF-8) accompagnées d’un manifeste technique JSON, nommées en français explicite et compréhensibles sans dictionnaire caché, par un collaborateur comme par un programme.

Deux outils l’accompagnent. **[OTTO](/core-data-hlm/otto/)** est un exécutable autonome qui couvre les deux sens de la circulation : il transforme un export brut (`build`), l’audite (`audit`) et le livre en HTTPS (`push`) ; puis il resynchronise un miroir local enrichi (`pull`) et acquitte les réponses transmises au progiciel de gestion (`ack`). Il génère également un jeu de démonstration (`demo`) et projette les schémas SQL de sept moteurs de base de données (`schema`). **[OTTO-bench](/core-data-hlm/otto-bench/)** mesure l’intelligibilité réelle de ce standard : 50 questions métier posées sans aucune documentation, avec leurs réponses attendues, entièrement reproductibles.

Core Data HLM alimente **PIERRE**, mais n’en dépend pas : un export conforme s’exploite tout aussi librement dans Claude, ChatGPT, Codex, DuckDB, SQLite ou tout autre outil. Publié sous licences ouvertes (CC BY 4.0 + Apache 2.0), il reste ouvert aux retours de terrain comme aux partages de requêtes d’extraction : [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org).

## Démarrer en 3 paliers (sans bloquer la DSI)

Un bailleur n’a pas besoin d’un grand projet d’urbanisation de 18 mois pour exploiter Core Data HLM. La démarche se découpe en trois paliers autonomes :

1. **Palier 1 · Tester en 5 minutes sans toucher à votre ERP** — Générez le bailleur fictif **Pierre Habitat** avec `otto demo` (ou téléchargez directement l’archive ZIP ci-dessous) et interrogez-le dans PIERRE, Claude ou ChatGPT pour juger concrètement de la qualité des réponses.
2. **Palier 2 · Brancher le socle minimal (2 fichiers ERP, 9 colonnes obligatoires)** — Votre DSI n’extrait au départ que **`core.patrimoine.csv`** et **`core.baux.csv`** — soit seulement **9 colonnes strictement non nulles** au total. `otto build` nettoie automatiquement les formats ERP (encodage, dates, téléphones, anciens codes INSEE) et génère tout seul `core.communes.csv` et `core.meta.json`. Pour un pilote sans données nominatives, ajoutez simplement `--no-pii`.
3. **Palier 3 · Ajouter les 4 modules métier au fil de vos priorités** — Ajoutez ensuite un à un les modules optionnels selon vos enjeux du moment : **`ecritures_locataires`** (impayés & coupures d’APL), **`reclamations`** (relation client), **`candidatures`** (vacance & CALEOL) et **`prestations_travaux`** (pilotage travaux, TVA & relocation).

## Parcourir Core Data HLM

- **[Premier export ERP (1 h)](/core-data-hlm/premier-export/)** — Guide pratique DSI : sortir les 2 premiers fichiers (`patrimoine` + `baux`), normaliser sans PII et résoudre les 6 erreurs fréquentes.
- **[OTTO (outil ETL)](/core-data-hlm/otto/)** — Installation sans dépendance, `build`, `audit`, `push`, `pull`, `ack`, `demo`, projections DDL `schema` (7 SGBD) et `bench`.
- **[OTTO-bench](/core-data-hlm/otto-bench/)** — 50 questions métier sur SQLite (`raw` sans doc puis `+ _readme`), baseline et vérités terrain.
- **[Conventions & Modèle](/core-data-hlm/modele/)** — Graphe relationnel, pièges SQL, vacance/OSDT, fichiers générés (`communes`, `meta.json`) et règles `ERROR` / `WARNING`.
- **[Tables ERP](/core-data-hlm/tables/)** — Spécification complète des 6 tables à extraire de votre ERP.

## Ce qui change lorsque la donnée retrouve une langue commune

Dans la pratique quotidienne d’un bailleur, la connaissance d’une situation locative se reconstitue par fragments. Avant un entretien, un gestionnaire passe d’un écran à l’autre pour réunir le logement, le bail, le solde exigible, les versements CAF/APL, les réclamations, les travaux en cours et l’assurance habitation. **Dès lors que ces faits cohabitent dans un format lisible, une IA embrasse le dossier d’un seul tenant** — de même le soir, en astreinte, pour relier immédiatement un incident technique à son immeuble, sa cage d’escalier et aux signalements voisins.

Mais l’intérêt dépasse le confort de consultation. **Les situations les plus coûteuses naissent presque toujours aux coutures entre les métiers** : une coupure d’APL qui amorce un impayé ; un logement vacant retenu par un bon de travaux non soldé ou par des refus répétés après visite ; un écart persistant entre engagé et facturé sur une résidence. **Ces faits existent déjà dans les bases ; il leur manquait une grammaire commune.**

## Une grammaire sobre, lisible par l’humain comme par la machine

On s’imagine volontiers qu’un standard destiné aux machines exige un formalisme abscons, hérissé de codes et de tables de correspondance. L’expérience montre exactement l’inverse : **ce qui éclaire un collaborateur HLM éclaire tout autant un modèle de langage**.

- **Un français de métier explicite** — `surface_en_m2`, `loyer_mensuel_hors_charges_en_euros`, `liberation_physique_le`, `est_en_qpv` : quand un intitulé dit ce qu’il nomme, une IA n’a rien à deviner.
- **Une seule vérité par fait** — chaque attribut vit dans une seule table ; tout ce qui se calcule (solde, statut, vacance) reste déduit par des règles déterministes plutôt que figé dans une colonne qui finirait par contredire les écritures ou les dates.
- **Un instantané complet à chaque livraison** — chaque export remplace intégralement le précédent, écartant les synchronisations incrémentales fragiles et les dérives silencieuses.
- **Des textes bruts et des référentiels ouverts** — les champs rédigés (messages, prestations, motifs de refus) conservent toute leur nuance, et les nomenclatures propres à chaque organisme gardent leurs libellés canoniques.
- **Une ouverture aux spécificités locales** — ajoutez vos colonnes avec le préfixe `extra_` (voir [les extensions](/core-data-hlm/conventions/#extensions)) ou joignez des fichiers complémentaires sans préfixe `core.` reprenant les clés du [modèle de données](/core-data-hlm/modele/) : toute IA saura les relier au socle.

## Un standard à la mesure des directions informatiques

Un standard de données n’a de chance d’être adopté et utilisé que s’il respecte la réalité quotidienne des directions informatiques : des équipes fortement sollicitées, des bases ERP chargées de vingt ans d’histoire, et nulle appétence pour un chantier d’intégration interminable.

- **Une mise en œuvre progressive** — le socle minimal décrit au palier 2 ci-dessus suffit à démarrer ; les quatre modules optionnels s’ajoutent ensuite un à un, au rythme des priorités métier.
- **Sans nouvelle API ni refonte** — tous les ERP savent déjà produire du CSV plat ; deux requêtes SQL sobres suffisent pour exposer tout un patrimoine et ses baux, que `otto build` normalise et convertit en dossier CSV, `.zip` ou `.sqlite`.
- **Un audit réaliste et local** — `otto audit` distingue ce qui empêche l’exploitation (`ERROR`) des scories métier historiques ERP (`WARNING`, non bloquant) et s’exécute sur le poste ou le serveur de la DSI, sans qu’aucune donnée ne quitte l’organisme.
- **Des essais sans PII, sereins au regard du RGPD** — toutes les colonnes directement identifiantes (noms, adresses, courriels, téléphones, numéro SNE) acceptent `null` et peuvent être purgées en un passage avec `otto build --no-pii`, puis contrôlées indépendamment via `otto audit --no-pii`.

## Éprouver le standard sans toucher à son ERP

Avant même de solliciter une direction informatique ou d’extraire la moindre donnée réelle, **`otto`** génère un bailleur fictif complet : **Pierre Habitat** (~510 logements, ~675 lots, sept tables CSV réalistes + manifeste `core.meta.json` couvrant communes, baux, impayés, coupures d’APL, OSDT, réclamations, candidatures et bons de travaux).

### Linux / macOS

```bash title="Installation et génération du parc de démonstration"
curl -fsSL https://github.com/charnould/pierre/releases/download/channels/otto-install.sh | sh
otto demo ./data/
```

### Windows PowerShell

```powershell title="Installation et génération du parc de démonstration"
irm https://github.com/charnould/pierre/releases/download/channels/otto-install.ps1 | iex
otto demo ./data/
```

### Téléchargement direct

Téléchargez directement le [jeu de données fictives
`core-data-hlm.zip`](/core-data-hlm/core-data-hlm.zip) ou les exécutables précompilés `otto`
depuis les [releases GitHub](https://github.com/charnould/pierre/releases?q=otto), sans passer
par un terminal.

Chargez l’archive [`core-data-hlm.zip`](/core-data-hlm/core-data-hlm.zip) dans Claude, ChatGPT ou Codex et testez directement ces questions métier :

```text
Quels locataires voient leur impayé augmenter depuis que leurs APL ne sont plus versées ? Classe-les par solde exigible et résume leurs réclamations ouvertes.
```

```text
Quels logements vacants en exploitation depuis plus de 60 jours sont encore liés à un bon de travaux non soldé, et quels motifs de refus reviennent le plus souvent chez les candidats ?
```

```text
Prépare-moi une synthèse complète du dossier le plus en impayé avant un entretien : logement, loyer, historique des paiements, réclamations, travaux récents et assurance habitation.
```

## Architecture en 7 tables CSV + 1 manifeste JSON

Le référentiel sépare clairement **6 fichiers à extraire de l’ERP** et **2 fichiers générés automatiquement par `otto`** ([`core.communes.csv`](/core-data-hlm/modele/#corecommunescsv) et le manifeste [`core.meta.json`](/core-data-hlm/modele/#coremetajson)).

| Table                                                                          | Conformité |     Source      | Entité (`1 ligne =`)                                          | Clé primaire         | Colonnes | Rôle                                                                           |
| ------------------------------------------------------------------------------ | :--------: | :-------------: | ------------------------------------------------------------- | -------------------- | :------: | ------------------------------------------------------------------------------ |
| [`core.patrimoine.csv`](/core-data-hlm/tables/patrimoine/)                     | **Requis** |       ERP       | 1 lot physique du patrimoine                                  | `id_lot`             |    23    | Topologie, géographie INSEE, organigramme, RPLS, vacance et loyer              |
| [`core.baux.csv`](/core-data-hlm/tables/baux/)                                 | **Requis** |       ERP       | 1 bail / contrat locatif                                      | `id_bail`            |    22    | Contrats (passés, actifs, préavis, OSDT, futurs), annexes et contacts          |
| [`core.communes.csv`](/core-data-hlm/modele/#corecommunescsv)                  | **Requis** | Généré (`otto`) | 1 commune INSEE présente dans le parc                         | `code_commune_insee` |    10    | Référentiel COG, EPCI, département, région et zonages HLM                      |
| [`core.ecritures_locataires.csv`](/core-data-hlm/tables/ecritures-locataires/) | Optionnel  |       ERP       | 1 écriture du compte courant locataire                        | `id_ecriture`        |    9     | Mouvements financiers TTC signés reconstituant exactement les soldes           |
| [`core.reclamations.csv`](/core-data-hlm/tables/reclamations/)                 | Optionnel  |       ERP       | 1 affaire relation-client                                     | `id_reclamation`     |    13    | Sollicitations entrantes, canal, message initial, lieu, déclarant et dates     |
| [`core.candidatures.csv`](/core-data-hlm/tables/candidatures/)                 | Optionnel  |       ERP       | 1 candidat nominatif proposé sur un lot                       | `id_candidature`     |    20    | Parcours d’attribution : contingent, visites, refus, séance et décision CALEOL |
| [`core.prestations_travaux.csv`](/core-data-hlm/tables/prestations-travaux/)   | Optionnel  |       ERP       | 1 prestation d’une commande travaux, diagnostic ou fourniture | `id_prestation`      |    27    | Prestations, quantités, imputation comptable, TVA, engagé, facturé et solde    |

## Versioning

La branche `v1.x` est pensée pour évoluer dans la durée sans jamais remettre en cause un extracteur ni un consommateur déjà en production :

| Type d’évolution                                                                               | Version | Comportement d’un consommateur `1.0` face à un export `1.x` |
| ---------------------------------------------------------------------------------------------- | :-----: | ----------------------------------------------------------- |
| Ajout d’une colonne `Optionnel`                                                                | `v1.x`  | Ignore silencieusement la colonne                           |
| Ajout d’un fichier optionnel `core.*.csv`                                                      | `v1.x`  | Ignore silencieusement le fichier                           |
| Ajout d’une valeur aux 2 énumérations extensibles (`nature_du_lot`, `contexte_intervention`)   | `v1.x`  | Replie la valeur inconnue sur `autre`                       |
| Modification des 3 énumérations closes (`statut_patrimonial`, `classe_dpe`, `decision_caleol`) | `v2.0`  | Rupture majeure                                             |
| Renommage, suppression, changement de type ou de sémantique                                    | `v2.0`  | Rupture majeure                                             |
