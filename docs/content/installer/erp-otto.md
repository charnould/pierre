---
title: 'Échanges avec le progiciel de gestion'
description: 'Automatiser la livraison quotidienne des données vers PIERRE, la récupération des données enrichies vers le reste du système d’information, et l’acquittement des réponses.'
audience: technique
sidebar:
  order: 4
  label: 'Échanges avec l’ERP'
---

**Le cycle quotidien tient en trois phrases.** Chaque nuit, votre progiciel de gestion extrait ses données et les livre à PIERRE en un seul fichier, qui remplace intégralement le précédent. Dans la journée, vos équipes enrichissent ces dossiers : qualifications, notes, réponses rédigées, courriers. Le lendemain, le reste de votre système d’information — pilotage, gestion documentaire, portails — récupère cette réalité enrichie, et acquitte les réponses qu’il a effectivement transmises pour qu’elles ne repartent pas deux fois.

Techniquement, ces échanges passent par la route dédiée `/otto` et l’exécutable autonome [`otto`](/core-data-hlm/otto/) :

- **Entrant (`push` | `all`)** : `otto push` livre votre lot Core Data HLM en un seul fichier **`.sqlite`** compressé Zstd (`HEAD`/`PUT /otto/core`) ainsi que vos documents annexes (`GET`/`PUT /otto/files`).
- **Sortant (`pull` | `all`)** : `otto pull` synchronise un miroir local SQLite enrichi (`GET /otto/db`, `ETag`/`304`) et ses pièces validées (`<base>.documents/`) ; `otto ack` acquitte les réponses transmises à l’ERP (`PATCH /otto/activites`) ; l’API JSON paginée (`GET /otto`, `GET /otto/:table[/:id]`) alimente directement n8n, Power BI ou votre GED.

## 1. Créer des jetons OTTO à moindre privilège

Dans l’application Desktop, ouvrez `Administration → Prestataires → OTTO`. Choisissez la portée adaptée à chaque intégration (principe du moindre privilège) :

| Portée | Droits autorisés                                                                                            | Usage type                                                |
| ------ | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `push` | `HEAD`/`PUT /otto/core`, `GET`/`PUT /otto/files`                                                            | Batch nocturne d’import ERP (`otto push`)                 |
| `pull` | `GET /otto`, `GET /otto/db`, `GET /otto/:table`, `GET /otto/documents/:id/content`, `PATCH /otto/activites` | Retour ERP (`otto pull` / `otto ack`), Power BI, n8n, GED |
| `all`  | Entrant + sortant                                                                                           | Ordonnanceur unique gérant aller et retour                |

La présence d’au moins un jeton autorisé en lecture (`pull` ou `all`) active automatiquement le format **ERP** (« Transmettre à l’ERP ») dans le tiroir Réclamations de l’application Desktop.

Enregistrez le jeton (affiché **une seule fois**) dans un fichier restreint — jamais dans un script versionné ni en argument de ligne de commande :

```bash title="Linux (droits 0600)"
install -m 600 /dev/stdin /etc/otto/token-push <<< 'otto_...'
install -m 600 /dev/stdin /etc/otto/token-pull <<< 'otto_...'
```

Sous Windows, enregistrez chaque jeton dans un fichier dédié (ex. `C:\ProgramData\otto\token-push.txt`) protégé par ACL NTFS en lecture seule pour le compte de service de l’ordonnanceur.

## 2. Entrant : alimenter PIERRE depuis l’ERP (`otto build` → `otto push`)

Installez l’exécutable autonome [`otto`](/core-data-hlm/otto/#installation), normalisez l’export ERP brut directement en **`.sqlite`**, puis poussez-le sur `/otto` :

```bash title="Linux / macOS (export ERP quotidien)"
otto build /srv/erp/export-brut/ /srv/exports/core-data-hlm.sqlite
OTTO_TOKEN_FILE=/etc/otto/token-push \
  otto push /srv/exports/core-data-hlm.sqlite https://ia.bailleur.fr/otto --json
```

```powershell title="Windows PowerShell (Planificateur de tâches)"
$ErrorActionPreference = 'Stop'
$env:NO_COLOR = '1'
$env:OTTO_NO_UPDATE_CHECK = '1'
$env:OTTO_TOKEN_FILE = 'C:\ProgramData\otto\token-push.txt'

otto build 'D:\ERP\ExportBrut' 'D:\ERP\core-data-hlm.sqlite' --json | Out-File 'D:\ERP\rapport.json'
otto push 'D:\ERP\core-data-hlm.sqlite' 'https://ia.bailleur.fr/otto' --json
```

- **Court-circuit 0 octet** : `otto push` interroge `HEAD /otto/core` avant tout transfert ; si l’empreinte `ETag` SHA-256 est identique, aucun octet n’est envoyé.
- **Upload manuel (Encyclopédie)** : si vous importez ponctuellement Core Data HLM depuis `Administration → Encyclopédie → Ajouter des fichiers`, déposez exclusivement une base **`.sqlite`** produite par `otto build` ou `otto demo` (les fichiers `core.*.csv` isolés et archives `.zip` sont refusés).
- **Documents annexes** : `otto push` accepte également vos fichiers ou dossiers `.csv`, `.md`, `.docx`, `.xlsx`, `.xls`, `.xlsm` et `.xlsb` via `GET`/`PUT /otto/files` (seuls les fichiers modifiés sont envoyés en Zstd).

## 3. Sortant batch : miroir SQLite enrichi, pièces validées & acquittement (`otto pull` + `otto ack`)

`otto pull` télécharge le snapshot atomique `otto.sqlite` (`GET /otto/db`, `ETag`/`304`, Zstd) et synchronise les pièces validées (`documents.statut = 'valide'`) dans `<sortie_sans_.sqlite>.documents/` avec noms compatibles Windows Server, vérification SHA-256 et purge automatique des fichiers obsolètes. Votre script SI lit ensuite une simple base SQLite locale (0 requête HTTP et 0 secret dans le script Python) :

```bash title="Linux / macOS — Réponses réclamations → ERP → acquittement"
OTTO_TOKEN_FILE=/etc/otto/token-pull \
  otto pull https://ia.bailleur.fr/otto /srv/exports/pierre.sqlite --no-documents \
  && uv run injecter_reponses_erp.py /srv/exports/pierre.sqlite \
  | OTTO_TOKEN_FILE=/etc/otto/token-pull otto ack https://ia.bailleur.fr/otto
```

```bash title="Linux / macOS — Miroir SQLite + pièces jointes sur disque (ex. génération XML GED/ERP)"
OTTO_TOKEN_FILE=/etc/otto/token-pull \
  otto pull https://ia.bailleur.fr/otto /srv/exports/pierre.sqlite \
  && uv run generer_xml.py /srv/exports/pierre.sqlite --out /srv/erp-xml/
```

```powershell title="Windows PowerShell — Synchronisation et acquittement"
$ErrorActionPreference = 'Stop'
$env:NO_COLOR = '1'
$env:OTTO_NO_UPDATE_CHECK = '1'
$env:OTTO_TOKEN_FILE = 'C:\ProgramData\otto\token-pull.txt'

otto pull 'https://ia.bailleur.fr/otto' 'D:\Exports\pierre.sqlite'
$ids = uv run 'C:\Scripts\injecter_reponses_erp.py' 'D:\Exports\pierre.sqlite'
if ($ids) { $ids | otto ack 'https://ia.bailleur.fr/otto' }
```

Si votre ERP rejette définitivement une réponse (ex. réclamation déjà clôturée), acquittez-la en échec pour éviter toute boucle en `a_envoyer` :

```bash title="Rejet définitif côté ERP"
echo 1843 | OTTO_TOKEN_FILE=/etc/otto/token-pull \
  otto ack https://ia.bailleur.fr/otto --status echoue --reason "Réclamation clôturée dans l’ERP"
```

## 4. API HTTP directe (n8n, Power BI, GED, portails internes)

Toute application disposant d’un jeton `pull` ou `all` peut interroger `/otto` directement en JSON (UTF-8, `Cache-Control: private, no-store`) :

| Route                             | Description                                                                                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /otto`                       | Manifeste (`etag`, `erpDateRef`, tables disponibles avec `primaryKey` et `rows`)                                                                                    |
| `GET /otto/db`                    | Miroir SQLite complet (`application/vnd.sqlite3`, `ETag`/`304`, `Accept-Encoding: zstd`)                                                                            |
| `GET /otto/:table`                | Lignes JSON paginées par curseur (`?after=<pk>&limit=1..5000`, défaut `1000`) et filtres `<col>[.<op>]=<val>` (`eq`, `gt`, `gte`, `lt`, `lte`, `is=null\|not_null`) |
| `GET /otto/:table/:id`            | Lecture d’une ligne par clé primaire                                                                                                                                |
| `GET /otto/documents/:id/content` | Binaire d’un document validé (`ETag: "<sha256>"`, `304 Not Modified`)                                                                                               |
| `PATCH /otto/activites`           | Acquittement ERP (`{ "ids": [...], "status"?: "envoye" \| "echoue", "reason"?: "..." }`)                                                                            |

Exemples de requêtes HTTP :

```bash title="Exemples d’appels directs"
# File des réponses ERP en attente d’envoi
curl -fsS -H "Authorization: Bearer $OTTO_TOKEN" \
  "https://ia.bailleur.fr/otto/activites?module=reclamations&canal=erp&statut=a_envoyer"

# Réclamations ouvertes qualifiées plomberie par CARL
curl -fsS -H "Authorization: Bearer $OTTO_TOKEN" \
  "https://ia.bailleur.fr/otto/reclamations?date_heure_cloture.is=null&metiers=plomberie"

# Attestations d’assurance validées depuis la veille
curl -fsS -H "Authorization: Bearer $OTTO_TOKEN" \
  "https://ia.bailleur.fr/otto/documents?module=assurances&modifie_le.gte=2026-12-30T18:00:00Z"

# Soumissions d’une formulaire publiée
curl -fsS -H "Authorization: Bearer $OTTO_TOKEN" \
  "https://ia.bailleur.fr/otto/formulaire_affaires?date_creation.gte=2026-12-30T18:00:00Z"
```

## Proxies d’entreprise, certificats internes et règles de `/otto`

<details>
<summary>Utiliser <code>otto</code> derrière un proxy ou une PKI interne DSI</summary>

`otto` respecte nativement les variables d’environnement réseau standards :

- `HTTPS_PROXY` : adresse du proxy sortant de votre SI ;
- `NO_PROXY` : domaines internes à joindre sans passer par le proxy ;
- `NODE_EXTRA_CA_CERTS` : chemin vers le certificat PEM de votre autorité interne (inspection TLS ou PKI intranet).

</details>
<details>
<summary>Règles techniques complètes de la route <code>/otto</code></summary>

- **Authentification scopée** : exclusivement via `OTTO_TOKEN` ou `OTTO_TOKEN_FILE` (`push`, `pull` ou `all` ; zéro accès aux routes d’administration `/knowledge/*`, et rejet des jetons de micro-VM).
- **Transport sécurisé** : HTTPS obligatoire hors loopback (`127.0.0.1` / `localhost`).
- **Limites d’import** : 256 Mo compressé (Zstd), 512 Mo brut (vérifié avant allocation via `Frame_Content_Size`), `X-Content-SHA256` obligatoire.
- **Documents unifiés** : `/otto` n’expose jamais de document non validé (`statut != 'valide'`), jamais de brouillon IA (`type = 'brouillon_ia'`), ni aucune table technique (`users`, `sessions`, `otto_tokens`, `settings`, `conversations`, `llm_runs`).
- **Point d’entrée unique** : copier un fichier à la main sur le disque du serveur ne met pas à jour le catalogue ; seule la route `/otto` (ou `Administration → Encyclopédie`) importe.

</details>

> [!NOTE]
> **Sauvegarde unifiée** — Toutes les données importées et tous les binaires métier (`documents`) vivent dans `/var/lib/pierre/datastore.sqlite`. `pierre backup` (`VACUUM INTO`) sauvegarde l’ensemble en un seul fichier atomique ([Sauvegardes, mises à jour & PRA](/installer/sauvegardes-pra/)). Le cache `otto.sqlite` est régénérable automatiquement.
