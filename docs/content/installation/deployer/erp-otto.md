---
title: 'Alimentation ERP (otto push)'
description: 'Automatiser la livraison quotidienne des données Core Data HLM et des documents Word/Excel vers PIERRE via otto push : jetons sécurisés, planification Linux/Windows et proxies DSI.'
sidebar:
  order: 3
  label: 'Alimentation ERP (OTTO)'
---

L’alimentation automatisée de votre instance PIERRE (exports ERP [Core Data HLM](/core-data-hlm/) et documents annexes Word, Excel, Markdown, CSV) passe exclusivement par la commande [`otto push`](/core-data-hlm/otto/#pousser-un-lot-en-https-push) vers la route dédiée `/otto`. Aucun dépôt SFTP ni upload `curl` artisanal n’est nécessaire.

## Pourquoi `otto push` simplifie la vie de la DSI

- **Contrôle avant envoi** : `otto push` audite localement le lot avant d’envoyer le moindre octet ; en cas d’erreur bloquante (`ERROR`), le serveur en production n’est jamais perturbé.
- **Transfert différentiel compressé** : chaque fichier est comparé par empreinte SHA-256 ; les fichiers inchangés ne sont pas renvoyés (`204 No Content`, 0 octet), et seuls les fichiers modifiés partent compressés en Zstd.
- **Remplacement atomique** : un lot Core Data HLM remplace l’instantané précédent en une seule transaction au `COMMIT` et reconstruit automatiquement les bases IA.
- **Sécurité dédiée** : jeton d’ingestion seule (`otto_…`), stocké côté serveur uniquement en empreinte `SHA-512`, révocable individuellement en un clic sans jamais donner accès à l’administration.

## Mettre en place l’alimentation automatique

### 1. Créer et protéger un jeton d’ingestion OTTO

Dans l’application Desktop, ouvrez `Administration → Encyclopédie → Jetons OTTO`, créez un jeton
nominatif (ex. `Ordonnanceur ERP quotidien`), puis placez la valeur affichée **une seule fois**
dans un fichier restreint — jamais dans un script versionné ni en argument de ligne de commande :

```bash title="Linux (droits 0600)"
install -m 600 /dev/stdin /etc/otto/token <<< 'otto_...'
```

Sous Windows, enregistrez le jeton dans un fichier dédié (ex. `C:\ProgramData\otto\token.txt`)
protégé par ACL NTFS en lecture seule pour le compte de service de l’ordonnanceur.

### 2. Installer l’exécutable autonome otto sur la machine d’export

Installez l’unique binaire `otto` (aucune dépendance Python/Node/Java) en suivant les commandes
de la page [OTTO (outil ETL)](/core-data-hlm/otto/#installation).

### 3. Normaliser puis pousser l’export ERP quotidien

Transformez l’export brut sorti par votre ERP avec `otto build`, puis livrez l’archive vers
`/otto` :

```bash title="Linux / macOS"
otto build /srv/erp/export-brut/ /srv/exports/core-data-hlm.zip
OTTO_TOKEN_FILE=/etc/otto/token \
  otto push /srv/exports/core-data-hlm.zip https://ia.bailleur.fr/otto --json
```

Pour un pilote ou un environnement de recette sans données nominatives, ajoutez simplement
`--no-pii` aux deux commandes (`otto build ... --no-pii` et `otto push ... --no-pii`).

### 4. Pousser des documents et tableaux annexes (optionnel)

La même commande accepte vos classeurs Excel, documents Word, fichiers Markdown et CSV
complémentaires :

```bash title="Documents annexes"
# Un classeur Excel ou un document Word isolé
OTTO_TOKEN_FILE=/etc/otto/token \
  otto push /srv/partage/annuaire_agences.xlsx https://ia.bailleur.fr/otto

# Un dossier complet de procédures et tableaux
OTTO_TOKEN_FILE=/etc/otto/token \
  otto push /srv/partage/procedures/ https://ia.bailleur.fr/otto
```

## Planifier l’exécution quotidienne

### Linux (script cron / systemd timer)

Placez le script ci-dessous dans `/usr/local/sbin/pierre-erp-sync.sh` (`chmod 0750`), puis
déclenchez-le chaque matin après votre batch ERP via `cron` ou un timer `systemd` :

```bash title="/usr/local/sbin/pierre-erp-sync.sh"
#!/bin/sh
set -eu

BRUT="/srv/erp/export-quotidien/"
LOT="/srv/exports/core-data-hlm.zip"
RAPPORT="/var/log/otto/rapport-$(date +%F).json"

mkdir -p /var/log/otto
NO_COLOR=1 OTTO_NO_UPDATE_CHECK=1 otto build "$BRUT" "$LOT" --json > "$RAPPORT"
NO_COLOR=1 OTTO_NO_UPDATE_CHECK=1 OTTO_TOKEN_FILE=/etc/otto/token \
  otto push "$LOT" https://ia.bailleur.fr/otto --json
```

### Windows (PowerShell / Planificateur de tâches)

Enregistrez ce script (ex. `C:\Scripts\pierre-erp-sync.ps1`) et programmez-le dans le
Planificateur de tâches Windows sous votre compte de service :

```powershell title="C:\Scripts\pierre-erp-sync.ps1"
$ErrorActionPreference = 'Stop'
$env:NO_COLOR = '1'
$env:OTTO_NO_UPDATE_CHECK = '1'
$env:OTTO_TOKEN_FILE = 'C:\ProgramData\otto\token.txt'

otto build 'D:\ERP\ExportBrut' 'D:\ERP\core-data-hlm.zip' --json | Out-File 'D:\ERP\rapport.json'
otto push 'D:\ERP\core-data-hlm.zip' 'https://ia.bailleur.fr/otto' --json
```

## Proxies d’entreprise, certificats internes et règles de `/otto`

<details>
<summary>Utiliser <code>otto push</code> derrière un proxy ou une PKI interne DSI</summary>

`otto` respecte nativement les variables d’environnement réseau standards :

- `HTTPS_PROXY` : adresse du proxy sortant de votre SI ;
- `NO_PROXY` : domaines internes à joindre sans passer par le proxy ;
- `NODE_EXTRA_CA_CERTS` : chemin vers le certificat PEM de votre autorité interne (si votre
  pare-feu effectue une inspection TLS ou si vous hébergez PIERRE sur un intranet avec PKI
  interne).

</details>
<details>
<summary>Règles techniques complètes de la route <code>/otto</code></summary>

- **Authentification** : exclusivement via `OTTO_TOKEN` ou `OTTO_TOKEN_FILE` (zéro accès aux
  routes d’administration `/knowledge/*`).
- **Transport sécurisé** : HTTPS obligatoire hors loopback (`127.0.0.1` / `localhost`).
- **Formats annexes acceptés** : `.csv`, `.md`, `.docx`, `.xlsx`, `.xls`, `.xlsm` et `.xlsb`.
- **Affectation et Excel sans blocage** : un nouveau document annexe arrive en statut
  `Non affecté` (ou `À configurer` pour un onglet Excel dont la ligne d’en-tête reste à
  choisir dans Desktop) : un classeur non configuré ne bloque jamais le push DSI.
- **Mises à jour sans perte de configuration** : renvoyer un fichier portant le même nom met à
  jour son contenu sans perdre ses affectations et déclenche automatiquement la reconstruction
  dès qu’une source modifiée est affectée.
- **Point d’entrée unique** : copier un fichier à la main sur le disque du serveur ne met pas
  à jour le catalogue ; seule la route `/otto` (ou `Administration → Encyclopédie`) importe.

</details>
> [!NOTE]
> **Sauvegarde unifiée** — Chaque fichier poussé via `/otto` est immédiatement normalisé dans `/var/lib/pierre/datastore.sqlite`. `pierre backup` (et la sauvegarde séparée de `/etc/pierre.key`) suffit donc à préserver l’ensemble de vos imports ([Sauvegardes, mises à jour & PRA](/installation/exploiter/maintenance-pra/)).
