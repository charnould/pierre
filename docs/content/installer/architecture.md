---
title: 'Architecture technique'
description: 'Comprendre comment une instance PIERRE est construite et vérifier, fichier par fichier, chaque garantie de cloisonnement annoncée au délégué à la protection des données.'
audience: technique
sidebar:
  order: 8
  label: 'Architecture technique'
---

**Le cycle tient en trois phrases.** Votre ERP livre chaque nuit ses exports normalisés, que PIERRE range dans une base SQLite unique sur le serveur. Quand un collaborateur sollicite l’assistant, le serveur construit à la volée une projection de cette base réduite à ce que le collaborateur a le droit de voir et expurgée des colonnes identifiantes, puis la monte en lecture seule dans une micro-VM jetable où s’exécute le harnais agentique. La micro-VM interroge le modèle de langage que vous avez choisi, rend sa réponse, et disparaît.

**L’architecture est volontairement sobre, lisible et auditable.** Un seul serveur Linux, un seul processus serveur, SQLite pour les données et la recherche plein texte (`FTS5`), trois modèles locaux légers sur CPU et une isolation matérielle stricte par micro-VM KVM pour chaque conversation. Le raisonnement qui justifie cette sobriété — volumes et latences réels d’un organisme HLM — est développé dans [SQLite et un harnais suffisent](/installer/sqlite-et-harnais/).

Cette page est la référence technique citée par la [page sécurité et RGPD](/decider/securite-rgpd/) : chaque garantie annoncée à un DPO y trouve le fichier qui l’implémente.

## Vue d’ensemble de l’architecture

```mermaid
flowchart LR
  Client["Application Desktop<br/>ou Navigateur web"] -->|"TLS 1.3 Post-Quantique"| Caddy["Caddy<br/>(Reverse proxy + HTTPS)"]
  Caddy --> Server["Serveur PIERRE<br/>(Bun + Hono)"]
  Server --> DB["datastore.sqlite<br/>(Données, activités,<br/>secrets AES-256-GCM)"]
  Server --> LocalCPU["3 modèles CPU locaux<br/>CARL · PÉPIN · MORSE"]
  Server -->|"Pool préchauffé (KVM)"| VM["Micro-VM isolée smolVM<br/>(1 VM = 1 conversation)"]
  KB["knowledge/*/db.sqlite<br/>(sans PII, lecture seule)"] -.->|"Montage RO"| VM
  VM -->|"Pi RPC + contexte utile"| LLM["LLM choisi (BYOK)<br/>Cloud UE/US ou Local"]
```

## Pile technologique

| Composant                | Technologie                                                     | Rôle concret                                                                                        |
| ------------------------ | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Langage**              | TypeScript / JavaScript                                         | Codebase unifiée serveur, partagé, ETL et Desktop                                                   |
| **Runtime**              | [Bun](https://bun.sh) (MIT)                                     | Exécution rapide, SQLite natif, cryptographie Web Crypto / `Argon2id`                               |
| **Serveur HTTP**         | [Hono](https://hono.dev) (MIT)                                  | API REST, webhooks, streaming des réponses, en-têtes de sécurité                                    |
| **Base de données**      | SQLite via `bun:sqlite` (Public Domain)                         | Stockage opérationnel + recherche plein texte `FTS5` (zéro base vectorielle)                        |
| **Harnais agentique**    | [Pi](https://pi.dev) (MIT)                                      | Exécution des outils SQL/lecture dans la micro-VM en mode RPC (`stdin`/`stdout` JSONL)              |
| **Isolation matérielle** | [smol machines](https://smolmachines.com/) via KVM (Apache-2.0) | Micro-VM Linux jetable par conversation                                                             |
| **Modèles locaux CPU**   | **CARL** (ONNX), **PÉPIN** (PDF) et **MORSE** (GGUF)            | Qualification 33 ms, audit d’assurance PDF et transcription audio 100 % sur votre serveur, sans GPU |
| **Reverse proxy & TLS**  | [Caddy](https://caddyserver.com) (Apache-2.0)                   | Certificats Let’s Encrypt automatiques et TLS 1.3 hybride post-quantique (`X25519MLKEM768`)         |
| **Application Desktop**  | [Electron](https://www.electronjs.org) (MIT)                    | Client Windows et macOS sans donnée métier stockée sur le poste                                     |
| **Modèle de langage**    | BYOK — Anthropic, OpenAI ou OpenAI-compatible                   | Mistral, hébergement souverain ou IA 100 % locale (Ollama, `llama.cpp`, vLLM)                       |

## Isolation par conversation : les micro-VMs `smolVM`

L’isolation matérielle par conversation est au cœur du _privacy by design_ de PIERRE. **Chaque conversation ou analyse de dossier s’exécute dans sa propre micro-VM KVM étanche**, totalement séparée de la base principale `datastore.sqlite` et de la clé maître `/etc/pierre.key`.

1. **Allocation instantanée depuis le pool préchauffé** — Pour éviter toute attente au démarrage, PIERRE maintient en permanence un petit pool de micro-VMs prêtes à l’emploi (`SMOLVM_POOL_SIZE = 4` par défaut). Dès qu’une conversation démarre, une micro-VM est allouée immédiatement.
2. **Montage en lecture seule d’une base sans PII** — Seule la base de connaissances autorisée pour le profil concerné (`knowledge/<profil>/db.sqlite`, expurgée des 8 colonnes PII et des colonnes internes d’`activites` via `shared/pii.ts`) est montée en **lecture seule** dans `/knowledge/`. Les écritures sont bloquées hors `/tmp/` et de l’espace de travail temporaire `/work`.
3. **Jeton éphémère à périmètre fermé et exécution de Pi** — Lorsque l’assistant travaille sur un dossier précis, PIERRE dépose un jeton temporaire dans `/work/.runtime/token`, strictement limité aux identifiants du dossier ouvert (au plus **30 appels** à `/timeline`, uniquement depuis la boucle interne du serveur). **Pi** démarre en mode RPC, lit sa carte DDL SQLite pré-calculée (`_readme`) ainsi que la balise `<session>` (date et fuseau), exécute des requêtes SQL en lecture seule et produit sa réponse.
4. **Destruction automatique après 10 minutes d’inactivité** — Dès que la conversation reste inactive pendant **10 minutes** (`VM_INACTIVITY_TIMEOUT_MS`), la micro-VM, son processus Pi, son jeton de session et son espace temporaire sont détruits automatiquement.

### Ce que garantit concrètement la micro-VM

| Propriété                                           | Garantie                                                                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **Étanchéité entre conversations**                  | Noyau Linux et mémoire isolés par KVM, une machine virtuelle par conversation           |
| **Accès à `datastore.sqlite` et `/etc/pierre.key`** | Hors du périmètre de la machine virtuelle : l’accès n’est pas refusé, il est impossible |
| **Intégrité des connaissances**                     | Montage en lecture seule imposé par l’hyperviseur, pas par le code applicatif           |
| **Nettoyage en fin de session**                     | Destruction complète de la machine virtuelle après 10 minutes d’inactivité              |

## Cloisonnement des accès : zones de sensibilité et intersection `Agent ∩ Caller`

Pour éviter toute fuite entre usagers externes, collaborateurs et assistants (risque dit du _deputy confus_, où un composant privilégié agit pour le compte d’un appelant qui ne l’est pas), PIERRE applique un cloisonnement en quatre zones, gouverné par une atténuation systématique côté serveur avant chaque session.

| Zone                                   | Données couvertes                                                                                                                                                         | Qui y accède                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Public**                             | Sources d’encyclopédie classées `public` (index `FTS5` + tables) et base de référence HLM embarquée                                                                       | Tout le monde, y compris les visiteurs anonymes de l’agent public (`default`)                     |
| **Personnel** _(anticipé, non activé)_ | Périmètre borné au dossier d’un usager authentifié (`/work/dossier.json`)                                                                                                 | Prévu dans l’architecture (`owner_key`, `Caller`, confinement `read`), inactif sans portail dédié |
| **Interne (0 PII)**                    | Projection `/knowledge/db.sqlite` (Core Data HLM sans PII, activités non privées hors coordonnées, documents `FTS5`, tables `internal` / `restricted`) et `GET /timeline` | Collaborateurs et assistants internes, **toujours atténués par les droits de l’appelant**         |
| **Opérationnel (PII)**                 | `datastore.sqlite` complet : 8 colonnes PII, `activites.technique`, comptes, sessions, secrets chiffrés, pièces binaires                                                  | **Collaborateurs via l’application Desktop uniquement — jamais aucune micro-VM**                  |

Toute surface IA (agent conversationnel, workflow de dossier, mention `@pierre`, rapport) déclare ses **capacités** (`records`, `activities:write`, `knowledge:reference`, `knowledge:public`, `knowledge:internal`, `source:<id>`). Avant d’ouvrir une session, `prepareAiSession` calcule l’intersection **capacités de l’agent ∩ habilitations de l’appelant** :

- **Agent public hermétique (`default`)** : `records`, `activities:write` et `knowledge:internal` sont refusées à la configuration comme à l’exécution ; les pièces jointes sont forcées à `false` ; aucun jeton n’est émis ; la micro-VM n’expose **aucun outil `bash`** (uniquement `sql` en lecture seule, `read` confiné à `/work/` hors fichiers cachés, et `ask_user`).
- **Cloisonnement du recouvrement et du suivi social** : les écritures comptables accompagnent `records` pour les collaborateurs disposant d’au moins un module métier, mais le module `impayes` — et donc tous les dossiers sociaux (diagnostic social et financier, plan d’apurement, protocole de cohésion sociale, dossier de surendettement) — est **physiquement absent** de la projection et de `/timeline` pour tout collaborateur sans habilitation `impayes`.
- **Exclusion des espaces privés** : les activités des modules `formulaires` et `rapports` ne sont jamais projetées. Les tables issues de formulaires démarrent en visibilité `restricted` tant qu’un administrateur ne l’élargit pas.
- **Rapports liés à leur propriétaire** : leurs capacités sont validées à l’enregistrement contre les droits du propriétaire, puis **ré-évaluées à chaque exécution** (échec propre si le compte a été supprimé).
- **Révocation immédiate** : la suppression d’un collaborateur purge ses sessions (`ON DELETE CASCADE`), révoque les jetons de ses micro-VMs actives, interrompt ses sessions en cours et met ses rapports en pause.
- **Propriété immuable des conversations** : chaque conversation est rattachée à son propriétaire (`owner_key` : `staff:<email>`, `rapport:<id>` ou `NULL` en public), ce qui bloque toute reprise de session entre acteurs distincts.

### Projections isolées `/knowledge/db.sqlite`

Plutôt que d’exposer une base commune filtrée par prompt, PIERRE **matérialise une projection SQLite dédiée** par signature d’accès (`projectionKey`), mise en cache sur disque (LRU borné, reconstruction atomique par fichier temporaire puis `rename()`) :

- chaque projection ne contient **physiquement** que les tables, lignes d’`activites` autorisées et documents `FTS5` correspondant au périmètre `Agent ∩ Caller` ;
- elle est montée en lecture seule (`:ro`) via un **lien physique**, ce qui isole l’inode de toute éviction de cache ou reconstruction ultérieure ;
- côté invité, l’outil `sql` l’ouvre en `readOnly` + `defensive` + `PRAGMA query_only = ON` et n’accepte qu’une requête unique `SELECT` ou `WITH` (blocage de `PRAGMA`, `ATTACH`, multi-requêtes et de toute écriture).

## Frontière PII : une source unique, deux points d’application

La liste des colonnes personnelles est centralisée dans [`shared/pii.ts`](https://github.com/charnould/pierre/blob/master/shared/pii.ts), alimentée par le schéma ouvert [`core-data-hlm.json`](/core-data-hlm/core-data-hlm.json) et contrôlée à chaque modification par les tests de `etl/spec-sync.test.ts`, qui vérifient aussi que la matrice publiée dans la page DPO reste synchronisée avec le schéma.

```mermaid
flowchart LR
  ERP["ERP du bailleur"] -->|"Frontière 1 (optionnelle)<br/>otto build / push --no-pii"| Store["datastore.sqlite<br/>(usage interne collaborateurs)"]
  Store -->|"Frontière 2 (systématique)<br/>shared/pii.ts : retrait 8 colonnes PII<br/>+ 3 colonnes internes activites + Agent ∩ Caller"| KB["/knowledge/db.sqlite<br/>+ GET /timeline"]
  KB -->|"Montage :ro par lien physique<br/>+ jeton borné"| VM["Micro-VM → modèle de langage"]
```

**Frontière 1, optionnelle, avant l’entrée dans PIERRE.** `otto build <source> <sortie> --no-pii` vide les 8 colonnes avant création de l’archive ; `otto audit <source> --no-pii` contrôle en lecture seule qu’aucune cellule ne subsiste (sortie en code `1` sinon, sans jamais afficher les valeurs) ; `otto push <source> <url> --no-pii` bloque tout transfert dès la première cellule détectée.

**Frontière 2, systématique et non désactivable, avant chaque session.** Quatre verrous s’appliquent à chaque projection et à chaque appel de `GET /timeline` :

1. **Exclusion physique des 8 colonnes** (`CORE_PII_COLUMNS`) : elles n’existent pas dans la projection, donc aucune requête ne peut les lire.
2. **Nettoyage de la table `activites`** (`ACTIVITES_INTERNAL_COLUMNS`) : les colonnes `cle_idempotence`, `reference_fournisseur` et `technique` — cette dernière portant les coordonnées d’expédition —, les brouillons (`type = 'brouillon_ia'`) et les éléments signalés (`statut = 'signale'`) sont exclus.
3. **Isolation par projection** : voir l’intersection `Agent ∩ Caller` ci-dessus.
4. **Jeton éphémère de session** : une session interne disposant de `records` ou `activities:write` reçoit un jeton dans `/work/.runtime/token`, plafonné à 30 appels `/timeline`, borné aux modules autorisés, accepté uniquement depuis la boucle interne (toute requête portant des en-têtes de proxy est refusée). Les sessions publiques n’en reçoivent aucun.

Les colonnes libres `extra_*` du standard ne doivent jamais contenir de données personnelles : `otto audit` les liste nominalement dans son bilan RGPD pour faciliter le contrôle du bailleur.

## Cryptographie : clé maître, dérivation et rotation

- **Séparation configuration / secrets** : `/etc/pierre.env` ne contient que le domaine et le dimensionnement mémoire des micro-VMs, zéro secret.
- **Clé maître unique de 512 bits** (`/etc/pierre.key`, droits `0400`), injectée en mémoire par `systemd LoadCredential=master_key:/etc/pierre.key` puis remise à zéro (`fill(0)`) dès la dérivation des sous-clés (`server/utils/master-key.ts`).
- **Dérivation par domaine (`HKDF-SHA-512`)** : le domaine `providers` produit une clé `AES-256-GCM` chiffrant le bloc prestataires (`settings['providers']`, données authentifiées `settings:providers:v2:<kid>`, vecteur d’initialisation aléatoire de 96 bits) ; le domaine `formulaire-session` produit une clé `HMAC-SHA-512` authentifiant les sessions de formulaires locataires.
- **Rotation sans perte** (`pierre rotate-key [--revoke-otto]`) : arrêt propre, écriture atomique de la nouvelle clé aux côtés de l’ancienne, rechiffrement transactionnel (`BEGIN IMMEDIATE`) avec rollback en cas d’erreur, redémarrage et vérification `/up`, puis retrait atomique de l’ancienne clé.
- **Transport** : `TLS 1.3` exclusif avec échange hybride post-quantique `X25519MLKEM768` (NIST FIPS 203), `HSTS` d’un an, et politique de sécurité de contenu stricte sur les formulaires publics.

## Authentification, sessions et limitation de débit

- **Mots de passe** hachés en `Argon2id` (`Bun.password`), avec vérification contre une empreinte factice en cas d’adresse inconnue pour garantir un temps de réponse constant (anti-énumération des comptes).
- **Limitation glissante** sur la route de connexion en production : 20 tentatives par 5 minutes et par adresse IP, 10 par couple adresse IP + courriel.
- **Sessions collaborateurs** : jeton aléatoire de 256 bits, cookie `__Host-pierre.session` (`HttpOnly`, `Secure`, `SameSite=Lax`), durée glissante de 30 jours, stocké uniquement en empreinte `SHA-512`.
- **Protection CSRF** : vérification de `Origin` et `Sec-Fetch-Site` sur les requêtes sensibles (`assertSameOrigin`).
- **Jetons d’échange ERP scopés** (`push` / `pull` / `all`) : préfixe `otto_` et 256 bits aléatoires, affichés une seule fois, stockés en empreinte `SHA-512`, révocables individuellement. Un jeton `push` ne peut jamais lire `/otto/db` ; un jeton `pull` ne peut jamais écrire sur `/otto/core`. Les jetons de micro-VM sont systématiquement rejetés en `401` sur `/otto`.

> [!WARNING]
> **Ni raccordement à un annuaire d’entreprise, ni second facteur.** Il n’existe aucune intégration OIDC, SAML ou d’authentification multifacteur : les comptes collaborateurs sont gérés par PIERRE avec un mot de passe remis par un administrateur. Tenez-en compte avant une diffusion sur l’ensemble du parc de postes.

### Raccordement réseau à un moteur d’inférence interne

- **Même serveur** : le moteur reste lié strictement à `127.0.0.1`, jamais à `0.0.0.0`. PIERRE réécrit l’URL côté micro-VM vers l’alias privé `host.docker.internal` (pointant sur la passerelle locale `100.96.0.1`), sans affaiblir la vérification de l’en-tête `Host`.
- **Serveur d’inférence séparé** : `http://` n’est autorisé que vers la boucle locale (`127.0.0.1`, `localhost`, `::1`) et les plages privées `RFC 1918` (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`). Tout autre hôte impose `https://`, via `allowedLlmUrl` dans `server/routes/admin/providers.ts`.

## Autres briques de sécurité intégrées

- **Rapports en mode autonome restreint** : lorsqu’un rapport planifié ou une mention `@pierre` s’exécute sans collaborateur devant l’écran, la micro-VM démarre avec un jeu d’outils volontairement réduit en lecture seule (`read,bash,grep,find,ls` — sans `edit`, `write` ni `ask_user`) et un plafond strict sur le nombre de notes ou tâches pouvant être publiées.
- **Formulaires locataires publics (`/repondre`)** : les formulaires adressés aux locataires (justificatifs, attestations…) disposent d’une session authentifiée par **`HMAC-SHA-512`** dérivé de `/etc/pierre.key` (domaine `formulaire-session`), d’une limitation de débit dédiée et d’une **Content-Security-Policy stricte** (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`) empêchant toute intégration malveillante par iframe.

## Arborescence d’une instance serveur

Un administrateur système retrouve l’ensemble de l’instance en deux endroits seulement : la configuration/clé dans `/etc/` et les données opérationnelles dans `/var/lib/pierre/`.

- /etc/
  - **pierre.key** (clé maître 512 bits, droits `0400`, hors `.env`, chargée via `systemd LoadCredential`)
  - **pierre.env** (domaine et tailles des micro-VMs, zéro secret)
- /var/lib/pierre/
  - **datastore.sqlite** (données métier, utilisateurs, sessions et jetons OTTO hashés SHA-512, activités, prestataires chiffrés AES-256-GCM)
  - backups/
    - datastore-AAAAMMJJTHHMMSSZ.sqlite
  - knowledge/ (bases SQLite publiées sans PII, montées en lecture seule dans les micro-VMs)
  - models/
    - carl/ (modèle ONNX CPU — qualification réclamations et bons de travaux)
    - morse/ (modèle GGUF CPU)
  - workspaces/ (espaces temporaires des conversations actives, nettoyés à la destruction)
  - uploads/ (pièces jointes temporaires de session)

## Contribuer au code source

Le code source est ouvert et auditable sur GitHub. Pour signaler un bug, proposer une amélioration ou consulter les versions publiées, rendez-vous sur le [dépôt GitHub PIERRE](https://github.com/charnould/pierre/issues) et la page des [releases GitHub](https://github.com/charnould/pierre/releases).
