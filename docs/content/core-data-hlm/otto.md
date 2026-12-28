---
title: 'OTTO'
description: "CLI ETL autonome de Core Data HLM : transformer un export ERP (build), l'auditer (audit), le livrer en HTTPS (push), synchroniser le miroir SQLite (pull), acquitter l'ERP (ack), générer demo, schema et rejouer OTTO-bench."
audience: technique
sidebar:
  order: 2
  label: 'OTTO (outil ETL)'
---

`v1.0.0-beta.8` · `Exécutable autonome`

**OTTO** (`otto`) est l’outil ETL de **Core Data HLM** — un hommage à [Otto Neurath](https://fr.wikipedia.org/wiki/Otto_Neurath), inventeur d’Isotype et d’un langage visuel universel. Livré sous la forme d’un **seul exécutable autonome sans dépendance** (aucun Python, Java, Node ou Docker à installer sur votre serveur), il s’exécute localement chez votre DSI pour nettoyer, contrôler, livrer et synchroniser vos échanges ERP.

![OTTO](/images/otto.png)

## Quelle commande utiliser selon votre besoin ?

| Votre besoin                                    | Commande                                | Résultat concret                                                                       |
| ----------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------- |
| **Découvrir sans toucher à l’ERP**              | `otto demo ./data/`                     | Génère le bailleur fictif complet Pierre Habitat                                       |
| **Nettoyer un export ERP brut**                 | `otto build ./brut/ ./lot.sqlite`       | Normalise, enrichit les communes INSEE, audite et produit `.sqlite`, `.zip` ou CSV     |
| **Vérifier un lot sans le modifier**            | `otto audit ./lot.sqlite`               | Contrôle conformité (`ERROR` / `WARNING`), bilan volumétrie et preuve `--no-pii`       |
| **Livrer quotidiennement à PIERRE**             | `otto push ./lot.sqlite https://...`    | Audit local + envoi HTTPS `.sqlite` compressé Zstd (`HEAD`/`PUT /core`, `/files`)      |
| **Synchroniser un miroir local depuis `/otto`** | `otto pull https://... ./pierre.sqlite` | Télécharge le miroir enrichi `otto.sqlite` (`ETag`/`304`) + pièces validées sur disque |
| **Acquitter les transmissions ERP**             | `otto ack https://... 1842 1843`        | Passe les activités `canal = 'erp'` de `a_envoyer` à `envoye` ou `echoue`              |
| **Créer les tables dans votre SGBD**            | `otto schema postgres`                  | Génère le script DDL SQL (7 moteurs + Frictionless)                                    |
| **Comparer des modèles IA sur HLM**             | `otto bench --model ...`                | Rejoue les 50 questions métier d’[OTTO-bench](/core-data-hlm/otto-bench/)              |
| **Mettre OTTO à jour**                          | `otto update`                           | Télécharge et vérifie l’empreinte SHA-256 de la dernière version                       |

## Installation

### Linux / macOS

```bash title="Installation automatique (SHA-256 vérifié)"
curl -fsSL https://github.com/charnould/pierre/releases/download/channels/otto-install.sh | sh
```

Le script détecte automatiquement la plateforme (`linux-x64`, `linux-arm64`, `macos-arm64`), vérifie l’empreinte SHA-256 contre `checksums.txt` et installe l’exécutable dans `~/.local/bin/otto`.

### Windows PowerShell

```powershell title="Installation automatique (SHA-256 vérifié)"
irm https://github.com/charnould/pierre/releases/download/channels/otto-install.ps1 | iex
```

Le script vérifie l’empreinte SHA-256 contre `checksums.txt`, installe l’exécutable dans `%LOCALAPPDATA%\otto\otto.exe` et ajoute le dossier au `PATH` utilisateur.

### Téléchargement direct

Tous les exécutables précompilés (`otto-linux-x64`, `otto-linux-arm64`, `otto-macos-arm64`, `otto-windows-x64.exe`) et leur fichier `checksums.txt` sont téléchargeables directement depuis un navigateur, sans compte GitHub, sur les [releases `otto` sur GitHub](https://github.com/charnould/pierre/releases?q=otto).

Vérifiez l’installation :

```bash title="Vérification"
otto --version
otto
```

## Transformer un export ERP (`build`)

Votre DSI n’a pas besoin d’écrire des requêtes SQL complexes pour nettoyer les scories d’un export ERP : **`otto build` absorbe les formats ERP habituels et les transforme en un lot 100 % conforme**, génère automatiquement [`core.communes.csv`](/core-data-hlm/modele/#corecommunescsv) et [`core.meta.json`](/core-data-hlm/modele/#coremetajson), puis **exécute un auto-audit interne avant toute écriture**.

| Ce que sort souvent votre ERP                                                        | Ce que `otto build` produit automatiquement                                          |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Encodage Windows-1252 / BOM UTF-8, séparateur `;`, fins de ligne `CRLF`              | CSV RFC 4180 UTF-8 sans BOM, séparateur `,`, fins de ligne `LF`                      |
| Fichiers `PATRIMOINE.CSV`, colonnes dans le désordre ou accentuées                   | Noms normalisés (`core.patrimoine.csv`), colonnes réordonnées dans l’ordre du schéma |
| Dates `14/05/2026`, montants `1 234,50 €`, booléens `OUI` / `NON`, sentinelles `N/A` | `2026-05-14`, `1234.5`, `true` / `false`, cellule vide                               |
| Téléphones `06 12 34 56 78`, faux e-mails `pasdemail@test`                           | Format international E.164 `+33612345678`, faux contacts purgés                      |
| Anciens codes INSEE de communes fusionnées ou déléguées                              | Migration automatique vers le COG actif + génération complète de `core.communes.csv` |
| Libellés de hiérarchie / référentiels avec accents ou espaces                        | Jetons `snake_case` ASCII minuscules sans accent + normalisation des `extra_*`       |

```bash title="Exemples otto build"
# Produire une archive .zip, un dossier CSV ou une base .sqlite (détecté par extension)
otto build ./export-erp-brut/ ./core-data-hlm.zip
otto build ./export-erp-brut.zip ./core-data-hlm.sqlite
otto build ./export-erp-brut/ ./core-data-hlm-no-pii/ --no-pii --date 2026-12-02T06:00:00 --json
```

- **Gatekeeper atomique** : si l’auto-audit relève au moins une `ERROR`, rien n’est publié à `<sortie>`, les statistiques de transformation et le rapport d’audit s’affichent, et la commande quitte avec le code `1`.
- **Sécurité anti-écrasement** : la commande échoue (code `2`) si `<source>` et `<sortie>` désignent le même chemin.
- **`--no-pii`** : vide l’ensemble des colonnes `pii: true` (`adresse_voie`, `noms_*`, `emails_*`, `telephones_*`, `numero_demande_sne`) et vérifie via l’auto-audit atomique qu’aucune cellule PII ne subsiste avant publication.
- **`--date`** : force l’horodatage d’extraction (`YYYY-MM-DD` ou `YYYY-MM-DDTHH:MM:SS`) dans `core.meta.json` (utile pour les arrêtés rétroactifs ou les fichiers copiés sans préservation du `mtime`).
- **`--json`** : émet les statistiques de transformation et le rapport d’audit en JSON pur sur `stdout`.

## Pousser un lot en HTTPS (`push`)

Audite localement un lot Core Data HLM (`.sqlite`, `.zip` ou dossier CSV), ou contrôle un fichier/dossier annexe (`.csv`, `.md`, `.docx`, `.xlsx`, `.xls`, `.xlsm`, `.xlsb`). Pour un lot Core Data HLM, `otto push` matérialise si besoin la base `.sqlite` canonique, vérifie son empreinte SHA-256 via `HEAD /otto/core` (0 octet transféré si inchangé) puis l’envoie compressée en Zstd sur `PUT /otto/core`. Pour les annexes, il compare les empreintes via `GET /otto/files` puis pousse uniquement les fichiers modifiés sur `PUT /otto/files/:filename` :

```bash title="Exemples otto push"
# Pousser un lot Core Data HLM (.sqlite recommandé) via jeton en variable d’environnement
OTTO_TOKEN="$MON_JETON" otto push ./core-data-hlm.sqlite https://ia.bailleur.fr/otto

# Pousser un fichier ou un dossier de documents annexes via un fichier restreint (0600 / LoadCredential)
OTTO_TOKEN_FILE=/etc/otto/token \
  otto push ./procedures/ https://ia.bailleur.fr/otto --json

# Pousser en mode strict sans PII (lots Core Data HLM)
OTTO_TOKEN_FILE=/etc/otto/token \
  otto push ./export-hlm/ https://ia.bailleur.fr/otto --strict --no-pii --json
```

- **Gatekeeper local** : si l’audit relève une `ERROR` (ou un `WARNING` avec `--strict`, ou une cellule PII avec `--no-pii`), aucun octet n’est envoyé sur le réseau et la commande quitte avec le code `1`.
- **Sécurité RSSI** : HTTPS obligatoire (`http://` refusé hors `localhost` / `127.0.0.1` / `[::1]`), authentification exclusivement via `OTTO_TOKEN` ou `OTTO_TOKEN_FILE` (jeton de portée `push` ou `all`), respect natif de `HTTPS_PROXY`, `NO_PROXY` et `NODE_EXTRA_CA_CERTS`.
- **Résilience** : 3 tentatives max (backoff `1 s`, `3 s`) uniquement sur erreur réseau, timeout, `429`, `502`, `503` ou `504` (aucun retry sur `400`, `401`, `403`, `404`, `413`, `422`).

<details>
<summary>Spécification technique du protocole entrant (<code>/otto/core</code> &amp; <code>/otto/files</code>)</summary>

1. **Lot Core Data HLM** — `HEAD <url>/core` renvoie `ETag: "<sha256>"` (`200`) ou `404`. Si l’empreinte diffère, `PUT <url>/core` envoie la base `.sqlite` compressée Zstd (`Content-Type: application/vnd.sqlite3`, `Content-Encoding: zstd`, `X-Content-SHA256: <sha256>`). Le serveur décompresse avec contrôle borné de `Frame_Content_Size` (`<= 512 Mo`), valide le schéma sans vue/trigger/table virtuelle, puis remplace les tables atomiquement via `ATTACH DATABASE`.
2. **Documents annexes** — `GET <url>/files` renvoie `{ data: { "<nom>": "<sha256>" } }`. Seuls les fichiers absents ou modifiés sont poussés sur `PUT <url>/files/:filename` en Zstd avec `X-Content-SHA256`.

</details>

## Synchroniser un miroir local (`pull`)

Télécharge en une requête atomique la base SQLite enrichie `otto.sqlite` (`GET <url>/db`, compressée Zstd, `ETag` / `304 Not Modified`) et synchronise localement les pièces binaires validées dans `<sortie_sans_.sqlite>.documents/` (noms assainis pour Windows Server, vérification SHA-256, auto-réparation sur `304` et purge des orphelins) :

```bash title="Exemples otto pull"
# Miroir SQLite + pièces jointes validées dans /srv/exports/pierre.documents/
OTTO_TOKEN_FILE=/etc/otto/token \
  otto pull https://ia.bailleur.fr/otto /srv/exports/pierre.sqlite

# Miroir SQLite seul (sans télécharger les PDF/images) avec sortie JSON
OTTO_TOKEN_FILE=/etc/otto/token \
  otto pull https://ia.bailleur.fr/otto /srv/exports/pierre.sqlite --no-documents --json
```

La sortie doit se terminer par `.sqlite` (code de sortie `2` sinon). La base locale contient les tables Core Data HLM enrichies (dates Relocation PIERRE et statuts `contacts` sur `baux`, qualifications CARL v2 sur `reclamations` et `prestations_travaux`), `activites` (sans PII ni `brouillon_ia`), `documents` (métadonnées des pièces `statut = 'valide'`, zéro BLOB), les formulaires publiées (`formulaire_*`) et `_otto_meta`.

## Acquitter des transmissions ERP (`ack`)

Passe les activités sortantes ERP (`type = 'message_sortant'`, `canal = 'erp'`, `statut = 'a_envoyer'`) à `envoye` (défaut) ou `echoue` (avec motif `--reason` conservé dans `details.motif_echec`) via `PATCH <url>/activites` (tranches de 5 000 IDs, idempotent). Accepte les identifiants en arguments ou sur `stdin` (espaces, virgules ou retours à la ligne) :

```bash title="Exemples otto ack"
# Acquittement en chaîne après injection ERP (0 ID sur stdin = no-op exit 0)
uv run injecter_reponses_erp.py /srv/exports/pierre.sqlite \
  | OTTO_TOKEN_FILE=/etc/otto/token otto ack https://ia.bailleur.fr/otto

# Rejet définitif côté ERP (évite toute boucle en a_envoyer)
echo 1843 | OTTO_TOKEN_FILE=/etc/otto/token \
  otto ack https://ia.bailleur.fr/otto --status echoue --reason "Réclamation clôturée dans Aravis"
```

## Auditer un lot (`audit`)

Lit un dossier CSV, une archive `.zip` ou une base `.sqlite` **en lecture seule** (en streaming ligne par ligne pour les CSV), affiche le bilan flash volumétrie et contrôle l’ensemble de la matrice `ERROR` / `WARNING` du [modèle de données](/core-data-hlm/modele/) (5 exemples maximum par règle) :

```bash title="Exemples otto audit"
# Audit standard (exit 0 même s’il y a des WARNING métier ERP)
otto audit ./core-data-hlm.zip
otto audit ./core-data-hlm.sqlite

# Audit strict et preuve sans PII (exit 1 dès le premier ERROR, WARNING ou cellule PII)
otto audit ./core-data-hlm/ --strict --no-pii

# Sortie JSON structurée pour un ordonnanceur ou une chaîne CI
otto audit ./core-data-hlm.zip --strict --json
```

| Option       | Effet                                                                                                             |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `--strict`   | Considère tout `WARNING` comme bloquant (code de sortie `1`)                                                      |
| `--no-pii`   | Émet une `ERROR` (`ERR_PII_PRESENT`, sans exposer les valeurs) dès qu’une colonne `pii: true` contient une valeur |
| `--json`     | Émet le rapport structuré en JSON pur sur `stdout` (sans couleur ANSI)                                            |
| `NO_COLOR=1` | Désactive la colorisation ANSI en terminal interactif (toujours désactivée hors TTY/pipe)                         |

### Codes de sortie

| Code | Signification                                                                    |
| :--: | -------------------------------------------------------------------------------- |
| `0`  | Lot conforme (ou commande réussie)                                               |
| `1`  | Lot non conforme (au moins un `ERROR`, ou au moins un `WARNING` avec `--strict`) |
| `2`  | Erreur d’usage, d’argument ou d’entrée/sortie                                    |

## Générer le jeu de démonstration (`demo`)

Génère le parc fictif complet **Pierre Habitat** (~510 logements / ~675 lots, 7 tables CSV RFC 4180 + manifeste `core.meta.json`, 124 colonnes normatives + 1 colonne `extra_` pédagogique, `0 ERROR` / `0 WARNING`) vers `./core-data-hlm.zip` par défaut, ou vers un dossier CSV, une archive `.zip` ou une base `.sqlite` :

```bash title="Exemples otto demo"
# Archive ZIP (par défaut : ./core-data-hlm.zip)
otto demo

# Chemin de sortie explicite (.zip, dossier ou .sqlite) et date de référence figée
otto demo ./exemple-hlm.zip --date 2026-12-02
otto demo ./export-hlm/ --date 2026-12-02
otto demo ./exemple-hlm.sqlite --date 2026-12-02
```

## Exporter le schéma et les DDL SQL (`schema`)

Projette directement [`core-data-hlm.json`](/core-data-hlm/core-data-hlm.json) vers le schéma canonique (`core`, défaut), Frictionless Data Package v2 (`datapackage`), ou un script DDL SQL exécutable pour **7 SGBD** couvrant les **7 tables métier** (124 colonnes ; le manifeste `core.meta.json` reste hors DDL), les clés primaires, les **3 clés étrangères critiques** (`patrimoine.code_commune_insee`, `patrimoine.id_bail_occupant`, `ecritures_locataires.id_bail`), les contraintes `CHECK` sur les 3 énumérations closes et les 12 index recommandés :

```bash title="JSON & Frictionless"
otto schema             > core-data-hlm.json
otto schema datapackage > datapackage.json
```

```bash title="SQLite / Postgres / DuckDB"
otto schema sqlite      > core_data_hlm_sqlite.sql
otto schema postgres    > core_data_hlm_postgres.sql
otto schema duckdb      > core_data_hlm_duckdb.sql
```

```bash title="Enterprise (SQL Server / Oracle / DB2 / MySQL)"
otto schema sqlserver   > core_data_hlm_sqlserver.sql
otto schema oracle      > core_data_hlm_oracle.sql
otto schema db2         > core_data_hlm_db2.sql
otto schema mysql       > core_data_hlm_mysql.sql
```

| Projection    | Spécificités gérées automatiquement                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `core`        | Source canonique machine-readable identique à `core-data-hlm.json`                                                                      |
| `datapackage` | Frictionless Data Package v2 (compatible `schema.data.gouv.fr` / Validata)                                                              |
| `sqlite`      | `PRAGMA foreign_keys = ON;`, `INTEGER CHECK (col IN (0, 1))`                                                                            |
| `postgres`    | `NUMERIC(12, 2)`, `DOUBLE PRECISION`, `TIMESTAMP`, `BOOLEAN`                                                                            |
| `duckdb`      | `VARCHAR`, `DECIMAL(12, 2)`, `DOUBLE`, `TIMESTAMP`, `BOOLEAN`                                                                           |
| `sqlserver`   | `NVARCHAR(255)` / `NVARCHAR(MAX)`, `DATETIME2(0)`, garde `IF OBJECT_ID(...)`, index unique filtré `WHERE id_candidature IS NOT NULL`    |
| `oracle`      | `VARCHAR2(255)` / `VARCHAR2(4000)` / `CLOB`, `NUMBER(10)`, `NUMBER(12, 2)`, `BINARY_DOUBLE`, `TIMESTAMP(0)`, `NUMBER(1) CHECK (0, 1)`   |
| `db2`         | `VARCHAR(255)` / `VARCHAR(4000)` / `CLOB`, `SMALLINT CHECK (0, 1)`, index unique `EXCLUDE NULL KEYS`                                    |
| `mysql`       | `VARCHAR(255)` / `TEXT`, `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin` (sensible à la casse), `FOREIGN KEY` de table |

## Rejouer OTTO-bench (`bench`)

Exécute les **50 questions métier indépendantes** de [OTTO-bench](/core-data-hlm/otto-bench/) via l’unique harnais reproductible [Pi](https://pi.dev) (`pi` dans le `PATH`), en sessions vierges isolées en lecture seule (le manifeste `core.meta.json` / `_core_meta` est projeté dans `<session>` et retiré de l’espace agent) :

```bash title="Exemples otto bench"
# Baseline officielle SQLite raw (défaut) ou avec carte _readme (Pierre Habitat au 2026-12-02)
otto bench --model claude-sonnet-5-6 --thinking medium
otto bench --readme --model claude-sonnet-5-6 --thinking medium --json > run.json

# Base SQLite externe projetée à périmètre constant
otto bench ./erp.sqlite --model claude-sonnet-5-6 --thinking medium
otto bench ./erp.sqlite --readme --model claude-sonnet-5-6 --question Q46
```

| Option              | Effet                                                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------------------------- |
| `--model <id>`      | Modèle Pi requis (ex. `claude-sonnet-5-6`, `openai/gpt-6.3-astra`, `anthropic/claude-haiku-5-5`)           |
| `--readme`          | Injecte dans le prompt la carte DDL SQLite annotée `_readme` déduite de la base (défaut : `raw`, sans doc) |
| `--thinking <niv>`  | Niveau de raisonnement Pi (`off`, `minimal`, `low`, `medium`, `high`, `xhigh`)                             |
| `--question <Qxx>`  | Exécute une seule question (`Q01`..`Q50`)                                                                  |
| `--concurrency <n>` | Nombre de sessions Pi parallèles (`4` par défaut)                                                          |
| `--json`            | Émet le rapport structuré complet (score, abstention, `s/Q`, tours, tokens, coût USD) en JSON sur `stdout` |

## Mise à jour automatique (`update`)

```bash title="Vérification et mise à jour"
# Vérifier si une nouvelle version est publiée (sans modifier l’exécutable)
otto update --check

# Télécharger, vérifier l’empreinte SHA-256 + --version et remplacer l’exécutable en place
otto update
```

En terminal interactif (hors `--json`, `schema` et environnements `CI`), `otto` vérifie au plus une fois toutes les 24 heures si une version plus récente est disponible et affiche une ligne discrète sur `stderr`. Pour désactiver définitivement cette vérification passive, définir `OTTO_NO_UPDATE_CHECK=1`.

## Intégration batch, ordonnanceur et CI

Exemple de chaîne ETL nocturne (Linux / macOS) :

```bash title="etl-nocturne.sh"
#!/bin/sh
set -eu

BRUT="/srv/erp/brut-$(date +%F)/"
PUBLIE="/srv/exports/core-data-hlm-$(date +%F).sqlite"
RAPPORT="/srv/exports/rapport-$(date +%F).json"

if NO_COLOR=1 OTTO_NO_UPDATE_CHECK=1 otto build "$BRUT" "$PUBLIE" --json > "$RAPPORT"; then
  NO_COLOR=1 OTTO_NO_UPDATE_CHECK=1 OTTO_TOKEN_FILE=/etc/otto/token \
    otto push "$PUBLIE" https://ia.bailleur.fr/otto --json
else
  echo "Lot bloqué (erreurs bloquantes) — consulter $RAPPORT." >&2
  exit 1
fi
```
