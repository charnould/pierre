---
title: 'Modèle de données'
description: 'Graphe relationnel des 7 tables Core Data HLM, pièges de jointure, définitions vacance/OSDT, fichiers générés (communes, meta.json) et règles de validation.'
audience: technique
sidebar:
  order: 5
  label: 'Modèle & règles d’audit'
---

`v1.0.0-beta.8`

Modèle relationnel minimal orienté faits : un manifeste JSON consommé hors SQL (`core.meta.json`, projeté dans `<session>` pour un LLM), trois tables socles (`communes`, `patrimoine`, `baux`) et quatre modules optionnels (`ecritures_locataires`, `reclamations`, `candidatures`, `prestations_travaux`).

## Graphe relationnel

```mermaid
flowchart LR
  Meta["core.meta.json<br/>(manifeste hors SQL → session)"]
  Communes["core.communes<br/>PK: code_commune_insee"]
  Patrimoine["core.patrimoine<br/>PK: id_lot"]
  Baux["core.baux<br/>PK: id_bail"]
  Ecritures["core.ecritures_locataires<br/>PK: id_ecriture"]
  Reclamations["core.reclamations<br/>PK: id_reclamation"]
  Candidatures["core.candidatures<br/>PK: id_candidature"]
  Travaux["core.prestations_travaux<br/>PK: id_prestation · grp: id_commande"]

  Patrimoine -->|"code_commune_insee (FK critique)"| Communes
  Patrimoine -->|"id_bail_occupant (FK critique)"| Baux
  Baux -->|"id_lot_principal + ids_lots_annexes"| Patrimoine
  Baux -->|"id_candidature"| Candidatures
  Candidatures -->|"id_lot"| Patrimoine
  Ecritures -->|"id_bail (FK critique)"| Baux
  Ecritures -->|"id_commande"| Travaux
  Reclamations -->|"id_lot"| Patrimoine
  Reclamations -->|"id_bail"| Baux
  Travaux -->|"id_lot"| Patrimoine
  Travaux -->|"id_bail"| Baux
  Travaux -->|"id_reclamation"| Reclamations
```

### Clés et règles de jointure

| Fichier                | PK                   | Clés spatiales                                              | Clés locatives                         | Autres FK            |
| ---------------------- | -------------------- | ----------------------------------------------------------- | -------------------------------------- | -------------------- |
| `communes`             | `code_commune_insee` | `code_commune_insee`                                        | —                                      | —                    |
| `patrimoine`           | `id_lot`             | `entree`, `batiment`, `residence`, `code_commune_insee`     | `id_bail_occupant` (occupant physique) | `code_commune_insee` |
| `baux`                 | `id_bail`            | `id_lot_principal`, `ids_lots_annexes` (`\n`)               | `id_client` (corrélation)              | `id_candidature`     |
| `ecritures_locataires` | `id_ecriture`        | _(via `baux → patrimoine`)_                                 | `id_bail`                              | `id_commande`        |
| `reclamations`         | `id_reclamation`     | `id_lot`, `numero_etage`, `entree`, `batiment`, `residence` | `id_bail`, `id_client_declarant`       | —                    |
| `candidatures`         | `id_candidature`     | `id_lot`                                                    | `id_client_existant`                   | —                    |
| `prestations_travaux`  | `id_prestation`      | `id_lot`, `numero_etage`, `entree`, `batiment`, `residence` | `id_bail`                              | `id_reclamation`     |

> [!WARNING]
> **Quatre pièges de jointure à éviter**
>
> 1. **Anti fan-out `baux → patrimoine`** : un bail multi-lots occupe plusieurs lignes dans `patrimoine`. Toujours joindre au grain bail sur **`baux.id_lot_principal = patrimoine.id_lot`**, jamais sur `patrimoine.id_bail_occupant = baux.id_bail`.
> 2. **Anti produit cartésien `id_client`** : `id_client` est une clé de corrélation (`1 id_client → N id_bail`). Ne jamais joindre `reclamations` ou `candidatures` à `baux` sur `id_client_declarant` / `id_client_existant` ; joindre sur `id_bail` (ou `baux.id_candidature`).
> 3. **Agrégation `ecritures_locataires`** : calculer d’abord le solde par `id_bail`, puis joindre `baux → patrimoine` sur `baux.id_lot_principal = patrimoine.id_lot` (un crédit locataire ne doit pas compenser l’impayé d’un voisin).
> 4. **Anti fan-out `ecritures_locataires → prestations_travaux`** : une commande (`id_commande`) porte plusieurs prestations (`id_prestation`). Toujours pré-agréger `prestations_travaux` par **`GROUP BY id_commande`** avant toute jointure sur `ecritures_locataires.id_commande`, et utiliser **`COUNT(DISTINCT id_commande)`** pour compter des commandes.

#### Piège 1 · Bail → Logement (anti fan-out)

```sql title="À faire : joindre sur id_lot_principal (1 ligne par bail)"
SELECT b.id_bail, p.residence, p.loyer_mensuel_hors_charges_en_euros
FROM baux b
JOIN patrimoine p ON p.id_lot = b.id_lot_principal;
```

```sql title="À éviter : id_bail_occupant duplique les baux ayant garage + cave"
SELECT b.id_bail, p.residence
FROM baux b
JOIN patrimoine p ON p.id_bail_occupant = b.id_bail;
```

#### Piège 2 · Solde exigible sans compensation

```sql title="À faire : agréger par id_bail d'abord, puis filtrer les débiteurs (> 0)"
WITH soldes AS (
  SELECT id_bail,
         ROUND(SUM(CASE WHEN exigible_le <= '2026-12-02' THEN variation_dette_ttc_en_euros ELSE 0 END), 2) AS solde_exigible
  FROM ecritures_locataires
  GROUP BY id_bail
)
SELECT s.id_bail, p.residence, s.solde_exigible
FROM soldes s
JOIN baux b ON b.id_bail = s.id_bail
JOIN patrimoine p ON p.id_lot = b.id_lot_principal
WHERE s.solde_exigible > 0;
```

#### Piège 3 · Réclamations / Candidatures → Baux

```sql title="À faire : joindre sur id_bail (ou baux.id_candidature), pas sur id_client"
SELECT r.id_reclamation, b.id_bail, p.batiment
FROM reclamations r
LEFT JOIN baux b ON b.id_bail = r.id_bail
LEFT JOIN patrimoine p ON p.id_lot = COALESCE(r.id_lot, b.id_lot_principal);
```

#### Piège 4 · Prestations travaux vs Commandes (anti fan-out)

```sql title="À faire : pré-agréger prestations_travaux par id_commande avant de joindre ecritures_locataires"
WITH commandes AS (
  SELECT id_commande,
         ROUND(SUM(montant_facture_ttc_en_euros), 2) AS total_facture_ttc,
         MAX(CASE WHEN id_reclamation IS NOT NULL THEN 1 ELSE 0 END) AS a_reclamation
  FROM prestations_travaux
  GROUP BY id_commande
)
SELECT COUNT(*) AS nb_ecritures,
       ROUND(SUM(e.variation_dette_ttc_en_euros), 2) AS total_refacture_ttc,
       ROUND(SUM(c.total_facture_ttc), 2) AS total_prestataires_ttc
FROM ecritures_locataires e
JOIN commandes c ON c.id_commande = e.id_commande;
```

```sql title="À éviter : joindre directement multiplie variation_dette_ttc_en_euros par le nombre de prestations"
SELECT SUM(e.variation_dette_ttc_en_euros), COUNT(*)
FROM ecritures_locataires e
JOIN prestations_travaux p ON p.id_commande = e.id_commande;
```

## Intégrité référentielle et périmètre

- **Clés étrangères critiques (`ERROR`)** : `patrimoine.code_commune_insee` **DOIT** exister dans `core.communes.csv`, et `patrimoine.id_bail_occupant` ainsi que `ecritures_locataires.id_bail` **DOIVENT** exister dans `core.baux.csv`.
- **Autres clés étrangères (`WARNING`)** : toute autre FK pointant vers un fichier présent dans l’export **DEVRAIT** exister dans ce fichier (`WARNING` si absente — ex. lot démoli purgé de l’ERP ou objet hors fenêtre). Les FK vers un module optionnel absent ne sont pas vérifiées ; `id_client` (`id_client_declarant`, `id_client_existant`) n’est jamais vérifiée en FK. Les consommateurs utilisent systématiquement `LEFT JOIN`.
- **Cadences d’export** : `core.patrimoine.csv`, `core.baux.csv` et `core.communes.csv` **DOIVENT** partager la même date civile `date_ref = SUBSTR(meta.extractions[fichier], 1, 10)`. Si un module optionnel est extrait plus fréquemment, ré-exporter le socle en parallèle.
- **Périmètre historique** : exporter idéalement **l’historique complet** (lots `sorti_du_patrimoine` inclus) pour maximiser la qualité d’analyse et de raisonnement IA. Socle minimal fonctionnel : 100 % du parc actif, tous les baux/affaires/candidatures/bons actifs, ouverts ou futurs, tout objet référencé par un autre fichier livré, et le dernier bail libéré de chaque lot vacant. Pour `core.ecritures_locataires.csv`, au-delà d’environ **10 000 lots**, la pratique opérationnelle standard est une fenêtre glissante de **24 à 36 mois** complétée par `solde_initial`.

## Vacance physique et OSDT

Avec `date_ref = SUBSTR(meta.extractions[fichier], 1, 10)` du socle (`patrimoine` / `baux`, fourni au LLM dans `<session>`) :

| État                                            | Définition canonique                                                                                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Vacant exploitable**                          | `patrimoine.statut_patrimonial = 'en_exploitation' AND patrimoine.id_bail_occupant IS NULL`                                              |
| **Occupé**                                      | `patrimoine.id_bail_occupant IS NOT NULL`                                                                                                |
| **En préavis**                                  | `baux.conge_recu_le IS NOT NULL AND baux.fin_juridique_bail_le >= date_ref AND baux.liberation_physique_le IS NULL`                      |
| **Post-fin de bail (OSDT ou retard de saisie)** | `baux.fin_juridique_bail_le < date_ref AND baux.liberation_physique_le IS NULL` _(joindre `patrimoine` sur `id_lot_principal = id_lot`)_ |
| **Ancienneté de vacance**                       | Depuis `MAX(baux.liberation_physique_le)` sur le lot principal (`null` si lot neuf jamais loué ou annexe restituée en cours de bail)     |

- **`patrimoine.id_bail_occupant` fait toujours foi** sur l’occupation instantanée (restitution partielle d’annexe ou retard de livraison `a_livrer` inclus).

## Localisation, parties communes et géographie

- **Unicité et dépendances** : `residence` et `batiment` sont des libellés uniques sur l’export, avec **`1 batiment → 1 residence`** (`ERROR`) et **`1 batiment → 1 code_commune_insee`** (`WARNING` en cas d’immeuble à cheval sur deux communes). `entree` est **local au bâtiment** (`A`, `B`, `Hall Nord`…) et requiert `batiment` (`WARNING` sinon). Un bâtiment multi-cages peut porter plusieurs adresses ; une résidence peut chevaucher deux communes.
- **Zéro dénormalisation obligatoire** : sur `reclamations` et `prestations_travaux`, `id_lot` suffit. En parties communes (`id_lot IS NULL`), renseigner le niveau le plus fin connu (`numero_etage`, `entree`, `batiment`, `residence`, avec `batiment` dès que `entree` est renseigné).
- **Résolution consommateur** : comme `entree` impose `batiment`, remonter la cascade **`id_lot → batiment → residence`** via `patrimoine`, puis hydrater `code_commune_insee` (et `communes`), organigramme (`gestion_hierarchie`) et attributs physiques par agrégation dédoublonnée au niveau le plus fin résolu.
- **Géographie (`code_commune_insee` + `core.communes.csv`)** : unique clé géographique normative (5 caractères du COG actif + 3 communes mères PLM `75056`, `69123`, `13055`). `nom_commune`, `nom_epci`, `code_departement`, `nom_departement`, `nom_region` et les zonages vivent exclusivement dans [`core.communes.csv`](#corecommunescsv) (zéro dénormalisation dans `patrimoine`).

## Fichiers générés automatiquement par OTTO

[`core.communes.csv`](#corecommunescsv) et [`core.meta.json`](#coremetajson) font partie du socle normatif, mais **n’ont pas à être extraits de l’ERP** : [`otto build`](/core-data-hlm/otto/) les produit systématiquement. Leur contrat ci-dessous sert de référence aux consommateurs SQL, aux hôtes LLM et aux producteurs indépendants.

### core.communes.csv

Référentiel géographique filtré aux **seules communes INSEE présentes dans [`core.patrimoine.csv`](/core-data-hlm/tables/patrimoine/)** (`1 ligne = 1 commune active`, triée par `code_commune_insee` croissant ; inclut les 45 arrondissements et les 3 communes mères PLM `75056`, `69123`, `13055`). Lors de `otto build`, les anciens codes de communes fusionnées ou déléguées sont automatiquement migrés via la table de passage embarquée, puis la table est régénérée de façon déterministe depuis le référentiel officiel embarqué (COG INSEE, DGCL EPCI, zonages ABC / 1-2-3 / TLV / FRR).

#### Colonnes (10)

| Champ                | Type   |  Exigence  | Définition                                                                                                     |
| -------------------- | ------ | :--------: | -------------------------------------------------------------------------------------------------------------- |
| `code_commune_insee` | `TEXT` | **Requis** | **PK** : code officiel géographique INSEE actif sur 5 caractères (45 arrondissements et 3 communes mères PLM). |
| `nom_commune`        | `TEXT` | **Requis** | Libellé officiel COG INSEE de la commune.                                                                      |
| `nom_epci`           | `TEXT` | Optionnel  | Raison sociale de l’EPCI à fiscalité propre (`null` pour les îles mono-communales et les COM).                 |
| `code_departement`   | `TEXT` | **Requis** | Code du département ou de la collectivité d’outre-mer (`01`..`95`, `2A`, `2B`, `971`..`976`, COM).             |
| `nom_departement`    | `TEXT` | **Requis** | Libellé officiel du département ou de la collectivité.                                                         |
| `nom_region`         | `TEXT` | **Requis** | Libellé officiel de la région.                                                                                 |
| `zonage_abc`         | `TEXT` | Optionnel  | Zonage ABC du logement (`A bis`, `A`, `B1`, `B2`, `C` ; `null` hors périmètre métropole/DROM).                 |
| `zonage_123`         | `TEXT` | Optionnel  | Zonage 1/2/3 HLM des plafonds de loyers et ressources (`1 bis`, `1`, `2`, `3` ; `null` si absent).             |
| `est_zone_tendue`    | `BOOL` | Optionnel  | Commune classée en zone tendue (zonage TLV ; `null` hors périmètre métropole/DROM).                            |
| `est_frr_zrr`        | `BOOL` | Optionnel  | Commune classée France Ruralités Revitalisation / ex-ZRR (`null` hors périmètre métropole/DROM).               |

### core.meta.json

Manifeste technique JSON UTF-8 sans BOM (`LF` recommandé) qui rend chaque lot **autoporteur et versionné**, avec correspondance exacte `1:1` entre les clés de `extractions` et les fichiers `core.*.csv` livrés. `otto build` déduit `fuseau_horaire_iana` du département majoritaire du parc (métropole, DROM et COM) et les horodatages du `mtime` source, préserve un `core.meta.json` fourni en entrée, et accepte `--date` pour un arrêté rétroactif ou des fichiers recopiés. En dépôt SFTP fichier par fichier, déposer `core.meta.json` **en dernier** ; en livraison groupée, fournir une archive `.zip` avec les fichiers directement à la racine.

```json title="core.meta.json"
{
  "version_standard": "1.0",
  "fuseau_horaire_iana": "Europe/Paris",
  "extractions": {
    "core.patrimoine.csv": "2026-12-02T06:00:00",
    "core.baux.csv": "2026-12-02T06:00:00",
    "core.communes.csv": "2026-12-02T06:00:00"
  }
}
```

#### Champs requis (3)

| Champ                 | Type     | Exigence | Définition                                                                                                                                    |
| --------------------- | -------- | :------: | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `version_standard`    | `TEXT`   |  Requis  | Version du standard au format strict `^\d+\.\d+$` (couvre les correctifs rédactionnels).                                                      |
| `fuseau_horaire_iana` | `TEXT`   |  Requis  | Identifiant **IANA** du fuseau local de tous les `DATETIME` de l’export (ex. `Europe/Paris`, `Indian/Reunion`, `Pacific/Noumea`).             |
| `extractions`         | `OBJECT` |  Requis  | Dictionnaire `1:1` associant chaque fichier `core.*.csv` livré à son instant ISO local d’export (`YYYY-MM-DDTHH:MM:SS` ; repli `YYYY-MM-DD`). |

- **Exposition à un LLM (`<session>`)** : `core.meta.json` est consommé à l’ingestion et **ne doit pas être exposé en table SQL à un LLM** (il est exclu des scripts `otto schema <dialecte>`). L’hôte projette uniquement le contexte temporel utile dans la balise `<session>` du prompt système — horloge courante, fuseau horaire déclaré une seule fois et horodatages d’extraction indexés par nom de table SQL, sans `version_standard` :

```xml title="Cadence unique"
<session>
Date et heure courantes (Europe/Paris) : 2026-12-02T09:00:00
Date et heure d’extraction des tables (patrimoine, baux, communes, ecritures_locataires, reclamations, candidatures, prestations_travaux) : 2026-12-02T06:00:00
</session>
```

```xml title="Cadences multiples"
<session>
Date et heure courantes (Europe/Paris) : 2026-12-02T14:30:00
Date et heure d’extraction des tables :
- patrimoine, baux, communes, ecritures_locataires, candidatures, prestations_travaux : 2026-12-02T06:00:00
- reclamations : 2026-12-02T14:00:00
</session>
```

## Règles de validation

Seule référence faisant foi pour `otto audit`.

> [!TIP]
> **Pourquoi les `WARNING` ne bloquent jamais un export** — Tous les ERP HLM contiennent vingt ans d’historique imparfait (un ancien lot démoli encore référencé, une date saisie à l’envers, une surface manquante). **`ERROR`** ne bloque que ce qui rendrait un fichier techniquement inexploitable ou fausserait les calculs ; **`WARNING`** signale 22 anomalies métier historiques ERP **sans jamais rejeter le lot**, afin de ne jamais pousser une DSI à filtrer de vrais dossiers locataires.

Dans les tables ci-dessous, `date_ref` désigne `SUBSTR(meta.extractions[fichier], 1, 10)` du fichier concerné.

### Classement des colonnes `DATE`

| Classe                                                 | Colonnes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Faits observés (`<= date_ref`, `WARNING` si futur)** | `patrimoine.dpe_realise_le`, `baux.signature_bail_le`, `baux.etat_des_lieux_entree_realise_le`, `baux.conge_recu_le`, `baux.pre_etat_des_lieux_sortie_realise_le`, `baux.etat_des_lieux_sortie_realise_le`, `baux.liberation_physique_le`, `candidatures.proposition_emise_le`, `candidatures.visite_logement_realisee_le`, `candidatures.acceptation_candidat_le`, `candidatures.refus_candidat_le`, `candidatures.inscription_caleol_le`, `candidatures.seance_caleol_tenue_le`, `prestations_travaux.commande_emise_le`, `prestations_travaux.debut_travaux_reel_le`, `prestations_travaux.fin_travaux_reelle_le`, `prestations_travaux.facturation_soldee_le` |
| **Prévisionnel / RDV / échéances (futur OK)**          | `baux.etat_des_lieux_entree_prevu_le`, `baux.debut_bail_le`, `baux.echeance_assurance_habitation_le`, `baux.pre_etat_des_lieux_sortie_prevu_le`, `baux.etat_des_lieux_sortie_prevu_le`, `baux.fin_juridique_bail_le`, `ecritures_locataires.exigible_le` _(sauf `solde_initial` : `<= date_ref`, `ERROR` si futur)_, `candidatures.proposition_expire_le`, `candidatures.visite_logement_prevue_le`, `candidatures.seance_caleol_prevue_le`, `prestations_travaux.debut_travaux_prevu_le`, `prestations_travaux.fin_travaux_prevue_le`                                                                                                                            |

### Erreurs bloquantes (`ERROR`)

| Fichier                                               | Règles (`DOIT` / `INTERDIT`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tous**                                              | RFC 4180 (virgule `,`, UTF-8 sans BOM, racine `.zip` sans sous-dossier enveloppant), en-têtes exacts en minuscules, PK unique `NOT NULL`, colonnes `Requis` présentes `NOT NULL`, types/5 enums conformes, aucun `-0` ni zéros de fin superflus sur euros, aucun `TRUE`/`FALSE`, aucun espace en bord, aucune sentinelle (`null`/`n/a`/`#n/a`/`na`/`-`/`aucun`) hors `free_text`, hygiène de listes `\n`, hiérarchies `>` sans segment vide et 8 référentiels ouverts en `snake_case` minuscules ASCII sans accent, courriels strictement valides en minuscules, téléphones E.164 valides, aucune colonne inconnue hors `extra_`, aucun `extra_` doublant une colonne normative ni `extra_est_pmr` |
| `core.meta.json`                                      | JSON UTF-8 sans BOM strictement limité à `version_standard`, `fuseau_horaire_iana` et `extractions` ; correspondance `1:1` avec les `core.*.csv` livrés ; socle (`patrimoine`, `baux`, `communes`) sur la même `date_ref`                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `communes`                                            | `code_commune_insee` valide et présent dans le COG actif (+ 3 communes mères PLM)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `patrimoine`                                          | `code_commune_insee` dans le COG actif (+ 3 PLM) et présent dans `core.communes.csv` ; `id_bail_occupant` existe dans `baux` ; `statut_patrimonial = 'sorti_du_patrimoine' => id_bail_occupant IS NULL` ; topologie `1 batiment → 1 residence`                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `baux`                                                | `id_lot_principal NOT IN ids_lots_annexes` ; `id_candidature` unique (hors `null`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ecritures_locataires`                                | `id_bail` existe dans `baux` ; au plus 1 `categorie_ecriture = 'solde_initial'` par `id_bail`, avec `exigible_le <= date_ref` et `<= MIN(exigible_le)` des autres écritures du bail ; aucune inversion majoritaire de signe (`> 50 %`, `N >= 10`) sur les 17 catégories recommandées                                                                                                                                                                                                                                                                                                                                                                                                               |
| `reclamations`, `candidatures`, `prestations_travaux` | Règles structurelles, de forme et de contacts (**Tous**) — les anomalies métier historiques ERP sont signalées en `WARNING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

### Avertissements qualité ERP (`WARNING`)

| Domaine                        | Cas métier historiques ERP signalés sans rejeter le lot                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Clés étrangères & liens**    | Tout lien hors FK critiques (`patrimoine.code_commune_insee`, `patrimoine.id_bail_occupant`, `ecritures_locataires.id_bail`) absent d’une table livrée (y compris couple `(batiment, entree)` absent de `patrimoine`) ; écart d’`id_lot` entre `baux.id_lot_principal` et `candidatures.id_lot` liés par `id_candidature` ; `batiment` chevauchant plusieurs `code_commune_insee` ; dérive spatiale historique entre `reclamations`/`prestations_travaux` et `patrimoine`                                                                                                                                         |
| **Occupation & VEFA**          | Lot `a_livrer` occupé ou lié à un bail `debut_bail_le <= date_ref` non libéré ; désynchronisation `patrimoine.id_bail_occupant` vs `baux` ; double bail actif sur 1 lot ; annexe pointant vers bail libéré/futur                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Dates & chronologie**        | Tout fait observé daté `> date_ref` (les 17 colonnes `DATE` ci-dessus + `reclamations.date_heure_creation`/`date_heure_cloture > meta.extractions["core.reclamations.csv"]`) ; horaire inexistant au passage à l’heure d’été ; inversions de dates (`baux.liberation_physique_le < debut_bail_le`, `baux.fin_juridique_bail_le < debut_bail_le`, `reclamations.date_heure_cloture < date_heure_creation`, `candidatures.proposition_expire_le < proposition_emise_le`, `prestations_travaux.fin_travaux_reelle_le < debut_travaux_reel_le`, `prestations_travaux.fin_travaux_prevue_le < debut_travaux_prevu_le`) |
| **Bornes & complétude métier** | `patrimoine` (`nombre_de_pieces < 1`, `surface_en_m2 <= 0`, loyer ou charges `< 0`, `dpe_realise_le` sans `classe_dpe`, `entree` sans `batiment`) ; `ecritures_locataires` (`variation_dette_ttc_en_euros = 0`) ; `reclamations` (`message_initial` vide, `entree` sans `batiment`, aucune clé spatiale ni personne) ; `candidatures` (`decision_caleol` sans `seance_caleol_tenue_le`, `rang_caleol < 1` ou hors décision attribuée) ; `prestations_travaux` (`libelle_prestation` vide, `quantite = 0`, `taux_tva_en_pourcent < 0` ou `> 100`, `entree` sans `batiment`, aucune clé spatiale, `                 | TTC | <   | HT  | `ou signes opposés, divergence intra-commande sur`id_prestataire`, `commande_emise_le`ou`facturation_soldee_le`) |

### Cas métier valides (ne pas rejeter)

- `prestations_travaux.debut_travaux_reel_le < prestations_travaux.commande_emise_le` (régularisation après intervention d’astreinte).
- `baux.signature_bail_le > baux.debut_bail_le` (signature régularisée après entrée).
- `baux.liberation_physique_le < baux.fin_juridique_bail_le` (remise de clés anticipée) et `baux.liberation_physique_le > baux.fin_juridique_bail_le` (départ d’un OSDT).
- `reclamations.id_client_declarant != baux.id_client` ou `reclamations.id_lot != baux.id_lot_principal` (voisin, cotitulaire, parties communes ou annexe).
- `prestations_travaux.id_lot != baux.id_lot_principal` avec `id_bail` renseigné (intervention sur une annexe du bail).
- `prestations_travaux` : montants et quantités négatifs (remises commerciales, réfactions, avoirs) et commandes multi-lots ou multi-réclamations sous un même `id_commande`.
- `ecritures_locataires` : avoirs (`-`) ou indus CAF (`+`) inversant le signe usuel d’une catégorie ; lignes `plan_apurement` de somme non nulle en export fenêtré ; libellés libres bailleur sur `categorie_ecriture`.
