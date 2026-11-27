##### [PIERRE](../index.md) ∕ [CORE DATA HLM](index.md) ∕ SOCLE NORMATIF

# Socle normatif

Le **socle normatif** regroupe les colonnes communes répétées sur les six fichiers pour assurer des jointures prévisibles et des agrégations directes (par bâtiment, site, agence, direction ou commune).

## A. Socle patrimonial et temporel (11 colonnes)

Ces 11 colonnes figurent obligatoirement dans **chacun des 6 fichiers** `core.*.csv`. Laisser vide (`null`) tout niveau absent de votre organigramme.

| Colonne           | Type   | Nullable | Définition                                                                                                                        |
| ----------------- | ------ | :------: | --------------------------------------------------------------------------------------------------------------------------------- |
| `date_extraction` | `TEXT` |   Non    | Date ISO civile (`YYYY-MM-DD`) de l’export ; identique sur toutes les lignes et synchronisée entre les 6 fichiers                 |
| `id_lot`          | `TEXT` |  Oui\*   | Unité de gestion la plus fine. **Nullable uniquement sur parties communes** (`reclamations`, `travaux`) ; **`NOT NULL` ailleurs** |
| `id_etage`        | `TEXT` |   Oui    | Niveau dans le bâtiment                                                                                                           |
| `id_entree`       | `TEXT` |   Oui    | Cage d’escalier, hall                                                                                                             |
| `id_batiment`     | `TEXT` |   Oui    | Immeuble, résidence                                                                                                               |
| `id_site`         | `TEXT` |   Oui    | Ensemble immobilier, groupe de résidences                                                                                         |
| `id_secteur`      | `TEXT` |   Oui    | Secteur ou premier niveau organisationnel                                                                                         |
| `id_agence`       | `TEXT` |   Oui    | Agence ou niveau intermédiaire                                                                                                    |
| `id_direction`    | `TEXT` |   Oui    | Direction territoriale (ou équivalent)                                                                                            |
| `id_organisation` | `TEXT` |   Oui    | Organisation, société, filiale                                                                                                    |
| `code_insee`      | `TEXT` |   Non    | Code officiel géographique INSEE de la commune sur 5 car. (ex. `01053`, `2A004`, `31555`, `75101` ou `75056`)                     |

### Pourquoi `code_insee` (et où sont `code_postal` et `id_rpls`) ?

Un code postal couvre souvent plusieurs communes aux zonages différents (ex. `01000` couvre Bourg-en-Bresse en `B1` et Saint-Denis-lès-Bourg en `B2`), et une grande commune couvre plusieurs codes postaux. Tous les ERP HLM disposent nativement du `code_insee` (obligatoire RPLS / OPS).

`code_postal` (acheminement postal) et `id_rpls` (attribut `1:1` du logement) vivent uniquement dans [`core.patrimoine.csv`](./03-patrimoine.md).

> [!NOTE]
> **Enrichissement automatique dans PIERRE** — À partir de `code_insee`, PIERRE enrichit automatiquement `nom_commune`, `nom_epci`, `code_departement`, `nom_departement`, `nom_region`, `zonage_abc`, `zonage_123`, `est_zone_tendue` et `est_frr_zrr` (arrondissements PLM **et** communes mères `75056`, `69123`, `13055` inclus). Ne pas dupliquer ces colonnes dans les CSV destinés à PIERRE.

### Règles de cohérence

- **Hiérarchie identique inter-fichiers** : un même `id_lot` porte la même hiérarchie (`id_etage`..`id_organisation`, `code_insee`) dans les 6 fichiers à `date_extraction`.
- **Libellés lisibles** : si vos `id_*` sont numériques, vous pouvez ajouter librement `nom_batiment`, `nom_site`, `nom_agence`… selon les [conventions](./01-conventions.md).
- **Lots vendus ou démolis** : `core.patrimoine.csv` ne contient que le patrimoine **en gestion**. Les 5 autres fichiers peuvent référencer un ancien `id_lot` sorti du parc.

## B. Clés de liaison locative (`id_locataire`, `id_client`)

- **`id_locataire`** = un **bail / dossier locataire** (PK de [`core.baux.csv`](./04-baux.md)).
- **`id_client`** = la **personne physique ou morale** (`1 id_client → N id_locataire`).

| Fichier                                         | `id_locataire`      | `id_client`           | Rôle                                                                           |
| ----------------------------------------------- | ------------------- | --------------------- | ------------------------------------------------------------------------------ |
| [`core.patrimoine.csv`](./03-patrimoine.md)     | Présent (nullable)  | Absent _(via `baux`)_ | Bail **physiquement en place** à `date_extraction` (`null` = vacant)           |
| [`core.baux.csv`](./04-baux.md)                 | **PK (`NOT NULL`)** | **`NOT NULL`**        | Le bail et son titulaire principal                                             |
| [`core.comptes.csv`](./05-comptes.md)           | **`NOT NULL`**      | **`NOT NULL`**        | Le bail et la personne facturés (actif ou parti)                               |
| [`core.reclamations.csv`](./06-reclamations.md) | Présent (nullable)  | Présent (nullable)    | Bail et personne concernés (`null` si parties communes ou hors client)         |
| [`core.candidatures.csv`](./07-candidatures.md) | Absent              | Absent                | Fichier autonome rattaché au patrimoine par `id_lot`                           |
| [`core.travaux.csv`](./08-travaux.md)           | Présent (nullable)  | Absent _(via `baux`)_ | Bail associé au bon (sortant en relocation, occupant en courant, `null` en PC) |

<div style="display: flex; justify-content: space-between; margin-top:50px"><p>← <a href="./01-conventions.md">Conventions</a></p><p><a href="./03-patrimoine.md">core.patrimoine.csv</a> →</p></div>
