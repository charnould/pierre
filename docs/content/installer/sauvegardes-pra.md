---
title: 'Sauvegardes, mises à jour & PRA'
description: 'Exploiter PIERRE sereinement : sauvegardes SQLite + clé maître /etc/pierre.key, restauration vérifiée, migration serveur, rotation de clé, dimensionnement et dépannage DSI.'
audience: technique
sidebar:
  order: 6
  label: 'Sauvegardes, MAJ & PRA'
---

Tout l’état opérationnel de PIERRE tient dans **un seul fichier SQLite** (`/var/lib/pierre/datastore.sqlite`) protégé par **une seule clé maître** (`/etc/pierre.key`). Cette sobriété rend le plan de reprise d’activité (PRA) simple à comprendre, à automatiser et à tester.

> [!CAUTION]
> **Règle d’or : le coffre et sa clé se sauvegardent séparément**
>
> Dans PIERRE, `datastore.sqlite` est le **coffre** (il contient vos données métier et les clés de vos prestataires chiffrées en `AES-256-GCM`), et `/etc/pierre.key` (droits `0400`) est la **clé unique du coffre**.
>
> - Conservez toujours une **sauvegarde hors-bande et séparée** de `/etc/pierre.key` (par exemple dans le coffre-fort numérique de la DSI).
> - Pour restaurer sur un **nouveau serveur** (PRA ou migration), il faut impérativement **la sauvegarde SQLite + le même fichier `/etc/pierre.key`** afin que vos prestataires restent lisibles.
> - À l’inverse, `/etc/pierre.env` ne contient aucun secret (uniquement le domaine et le dimensionnement des micro-VMs).

## Sauvegarder, restaurer, migrer et faire tourner la clé

### Sauvegarder (pierre backup)

`pierre backup` écrit une copie cohérente et horodatée `datastore-AAAAMMJJTHHMMSSZ.sqlite`
(droits `0600`) dans `/var/lib/pierre/backups/` sans écraser les sauvegardes existantes, puis
affiche les commandes `scp` pour la rapatrier hors du serveur :

```bash title="Créer puis externaliser une sauvegarde"
pierre backup

# Depuis votre serveur de sauvegarde DSI :
scp root@DOMAINE:/var/lib/pierre/backups/datastore-AAAAMMJJTHHMMSSZ.sqlite .
```

Vous pouvez déclencher `pierre backup` chaque nuit via `cron` ou un timer `systemd` puis
synchroniser `/var/lib/pierre/backups/` vers votre espace de sauvegarde externalisé.

### Restaurer (pierre restore)

```bash title="Restaurer la dernière sauvegarde ou un fichier rapatrié"
# Dernière sauvegarde dans /var/lib/pierre/backups/
pierre restore

# Ou un fichier précis envoyé sur le serveur
scp datastore-AAAAMMJJTHHMMSSZ.sqlite root@DOMAINE:/tmp/
ssh -t root@DOMAINE pierre restore /tmp/datastore-AAAAMMJJTHHMMSSZ.sqlite
```

Avant d’arrêter le service, `pierre restore` contrôle l’intégrité SQLite (`PRAGMA quick_check`)
et la présence de `schema_migrations`, met de côté la base active, installe la sauvegarde et
nettoie `knowledge/` et `workspaces/`. Si le redémarrage échoue sur `/up` (schéma incompatible
ou `/etc/pierre.key` différent), la base précédente est **automatiquement rétablie**.

### Migration / PRA sur un nouveau serveur

1. **Réinstaller PIERRE sur le serveur de secours** — Sur la nouvelle machine Linux KVM, lancez `pierre install --host VOTRE_DOMAINE` (voir [Serveur Linux](/installer/serveur/)).
2. **Replacer votre clé maître d’origine** — Arrêtez le service (`systemctl stop pierre`), restaurez votre copie hors-bande de `/etc/pierre.key` avec les droits stricts `0400`, puis redémarrez (`systemctl start pierre`).
3. **Restaurer votre dernière sauvegarde SQLite** — Copiez votre fichier `datastore-AAAAMMJJTHHMMSSZ.sqlite` dans `/tmp/` et exécutez `pierre restore /tmp/datastore-AAAAMMJJTHHMMSSZ.sqlite`. Vérifiez ensuite avec `pierre`.

### Rotation de clé (pierre rotate-key)

En cas de rotation périodique ou de suspicion d’incident, renouvelez la clé maître sans perte de
données :

```bash title="Serveur (root)"
# Renouvelle /etc/pierre.key et déconnecte toutes les sessions collaborateurs
pierre rotate-key

# Même opération en révoquant également tous les jetons d’ingestion OTTO
pierre rotate-key --revoke-otto
```

L’opération s’exécute en **4 étapes atomiques résistantes aux coupures** : arrêt propre du
service → écriture atomique de la nouvelle clé `k{n+1}` aux côtés de l’ancienne → rechiffrement
transactionnel des prestataires et purge des sessions (rollback automatique en cas d’erreur) →
redémarrage, vérification `/up`, puis retrait définitif de l’ancienne clé. **Pensez ensuite à
mettre à jour votre copie hors-bande de `/etc/pierre.key`.**

## Mises à jour et réinitialisation sélective

- **Mettre à jour (`pierre update`)** : télécharge et vérifie par empreinte SHA-256 la dernière version du serveur, de la CLI et des modèles locaux CPU (`carl`, `morse`), puis redémarre proprement en conservant intégralement vos données et réglages.
- **Réinitialiser certaines tables (`pierre reset`)** : affiche toutes les tables de `datastore.sqlite` avec leur volume et permet de vider des tables choisies (ou `tout`) sans réinstaller le serveur ni perdre `/etc/pierre.key`, Caddy ou les modèles locaux. Les dépendances structurelles sont incluses et affichées avant confirmation (`users` entraîne `sessions` et recrée `admin@pierre-ia.org` avec un nouveau mot de passe initial ; `knowledge_records` nettoie `knowledge/` ; `conversations` nettoie `workspaces/`). Faites toujours un `pierre backup` préalable.

## Dimensionnement mémoire et variables `/etc/pierre.env`

Sur un serveur de production, `pierre install` est le seul écrivain de `/etc/pierre.env` (qui ne contient aucun secret). Les capacités par défaut correspondent au serveur recommandé de **64 Gio de RAM** :

| Variable                 | Défaut | Rôle                                                                         |
| ------------------------ | -----: | ---------------------------------------------------------------------------- |
| `PUBLIC_CHAT_PER_MINUTE` |  `600` | Requêtes anonymes par IP et par minute sur le chatbot public.                |
| `SMOLVM_MAX_ACTIVE`      |   `96` | Nombre maximal de micro-VMs de conversation simultanées.                     |
| `SMOLVM_POOL_SIZE`       |    `4` | Micro-VMs préchauffées en attente pour supprimer la latence au premier tour. |
| `SMOLVM_CPUS`            |    `2` | vCPU alloués par micro-VM.                                                   |
| `SMOLVM_MEMORY_MIB`      |  `512` | Mémoire maximale en Mio par micro-VM.                                        |

Une micro-VM exécute l’agent Pi et appelle votre LLM : elle ne charge jamais les poids du LLM en mémoire. Avec `512 Mio` par VM, 96 conversations simultanées réservent au plus 48 Gio et laissent 16 Gio confortables pour le système, Bun, SQLite, Caddy et les trois modèles locaux CPU.

## Dépannage express DSI

<details>
<summary>Le certificat HTTPS ne s’active pas lors de <code>pierre install</code></summary>

Vérifiez trois points dans cet ordre :

1. `dig +short votre-domaine.fr` doit renvoyer **exactement** l’IP publique du serveur (et non
   une IP de proxy Cloudflare/WAF).
2. Les ports TCP **`80`** et **`443`** doivent être ouverts dans le pare-feu de votre
   hébergeur et sur la machine (`ufw` / `nftables`).
3. Consultez `/var/log/pierre-install.log` ou exécutez `pierre logs`.

</details>
<details>
<summary>Caddy déjà présent ou avertissement Go inférieur à 1.24</summary>

- **Caddy déjà présent** : PIERRE attend un serveur dédié vierge afin de ne jamais écraser un
  site existant. Déployez sur une machine dédiée à PIERRE.
- **Avertissement TLS post-quantique (`Go < 1.24`)** : `pierre` détecte automatiquement si
  votre binaire Caddy a été compilé avec une ancienne version de Go ne supportant pas
  `X25519MLKEM768`. Mettez simplement Caddy à jour via
  `apt-get update && apt-get install --only-upgrade caddy && systemctl reload caddy`.

</details>
<details>
<summary>Les prestataires sont illisibles après une restauration</summary>

Cela signifie que le fichier `/etc/pierre.key` présent sur le serveur ne correspond pas à la
clé qui a chiffré la sauvegarde restaurée (`pierre env` affiche le `kid` actif). Replacez la
copie hors-bande de `/etc/pierre.key` d’origine avec les droits `0400`, puis relancez
`pierre restore`.

</details>

> [!NOTE]
> **Emplacement des données et désinstallation** — Toutes les données applicatives vivent sous `/var/lib/pierre` ; seuls `/etc/pierre.env` et `/etc/pierre.key` résident dans `/etc/`. La commande `pierre remove` désinstalle proprement les services, Caddy et supprime les données.
