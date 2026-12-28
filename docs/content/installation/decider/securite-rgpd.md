---
title: 'Sécurité, DPO & RGPD'
description: 'Guide clair pour DPO, Direction Générale et DSI : où vivent les données, choix Cloud BYOK ou IA 100 % locale, frontière PII centralisée, sécurité post-quantique et tableau AIPD.'
sidebar:
  order: 3
  label: 'Sécurité, DPO & RGPD'
  badge:
    text: 'DPO'
    variant: 'success'
---

`Privacy by design` · `BYOK · Cloud ou 100 % local` · `TLS 1.3 Post-Quantique`

Un organisme de logement social (OLS) confie à son système d’information des données sensibles : coordonnées des locataires, situations financières, réclamations, attributions, dossiers sociaux. Avant de déployer une intelligence artificielle, un DPO, une Direction Générale et une DSI posent quatre questions simples : **où sont nos données ? qui y accède ? les noms des locataires partent-ils chez un fournisseur d’IA ? et le dispositif résiste-t-il à un audit de sécurité ?**

Ce guide répond à ces quatre questions en deux niveaux de lecture : **l’essentiel en français clair** d’abord, puis **les preuves techniques détaillées** (en encadrés dépliables) directement réutilisables pour votre registre des traitements et votre analyse d’impact (AIPD CNIL). Pour la dimension stratégique et le curseur en 4 paliers, consultez également [Souveraineté numérique](/installation/decider/souverainete/).

## L’essentiel en 2 minutes

- **1. Vos données restent chez vous** — PIERRE est un logiciel installé sur votre propre serveur Linux (ou sur un serveur dédié managé en France ou en Allemagne). Il n’existe aucun cloud central PIERRE : vos bases, vos documents et l’historique des échanges restent exclusivement sur votre instance.
- **2. Vous choisissez votre IA — jusqu’au 100 % local** — Vous branchez librement le modèle de langage de votre choix (BYOK : fournisseur européen, international, ou serveur IA interne sur site sans aucun flux sortant). Trois briques IA tournent déjà 100 % localement sur votre serveur : CARL, PÉPIN et MORSE.
- **3. Les noms et coordonnées n’atteignent pas l’IA** — La frontière des données personnelles est centralisée dans un seul fichier du code open source (`shared/pii.ts`). Les noms, adresses, téléphones, courriels et numéros SNE restent dans l’application métier pour vos équipes, mais sont physiquement retirés avant d’arriver à l’IA.
- **4. Sécurité post-quantique & sessions jetables** — Les échanges réseau sont protégés par chiffrement hybride post-quantique (TLS 1.3), les clés secrètes sont chiffrées hors fichier `.env`, et chaque conversation s’exécute dans une micro-VM matérielle isolée, détruite automatiquement après 10 minutes d’inactivité.

## Où vivent vos données et que traverse chaque flux ?

Dans PIERRE, toutes les données d’exploitation (exports Core Data HLM, documents bureautiques, activités, pièces métier dans `documents`, comptes utilisateurs, historique des échanges) résident dans une unique base locale SQLite (`/var/lib/pierre/datastore.sqlite`) sur votre serveur. **Les fichiers d’origine importés (Word, Excel, `.sqlite` Core Data) ne sont pas conservés à part** : seul leur contenu utile normalisé est stocké dans cette base.

```mermaid
flowchart LR
  ERP["Votre ERP HLM"] -->|"HTTPS chiffré (otto push · jeton push)"| Store["Votre serveur PIERRE<br/>datastore.sqlite (complet, local)"]
  Store -->|"Interface métier (collaborateurs)"| UI["Application Desktop<br/>(noms & contacts visibles)"]
  Store -->|"Snapshot atomique 0 secret / 0 BLOB<br/>(jeton pull · otto pull / API /otto)"| Otto["otto.sqlite (cache régénérable)<br/>Core enrichi · activites · documents valides"]
  Store -->|"Atténuation Agent ∩ Caller<br/>+ exclusion PII (shared/pii.ts)"| KB["Projection SQLite isolée<br/>/knowledge/db.sqlite (0 PII)"]
  KB -->|"Lien physique :ro"| VM["Micro-VM jetable smolVM<br/>(détruite après 10 min)"]
  VM -->|"Contexte utile uniquement"| LLM["Votre IA choisie (BYOK)<br/>Cloud UE/US OU Serveur local"]
```

| Catégorie de données                                                                       | Où elle est stockée                                    | Envoyée au fournisseur de LLM ?                                                              | Durée de vie / maîtrise                                                                              |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Données métier Core Data HLM** (logements, baux, loyers, réclamations, travaux)          | Sur votre serveur (`datastore.sqlite`)                 | Uniquement le sous-ensemble nécessaire à la question, **sans les 8 colonnes PII**            | Remplacée à chaque import ERP (`otto push`)                                                          |
| **Identités & contacts locataires / candidats** (noms, adresses, e-mails, téléphones, SNE) | Sur votre serveur uniquement (`datastore.sqlite`)      | **Jamais** (colonnes physiquement absentes des bases IA et de `/timeline`)                   | Visible uniquement des collaborateurs habilités dans Desktop et de votre SI via `/otto` (`pull`)     |
| **Miroir d’échange SI (`otto.sqlite`)**                                                    | Cache local `<knowledge>/otto/otto.sqlite` (`0600`)    | **Jamais** (réservé à `otto pull` et à l’API `/otto`, jamais monté dans une micro-VM)        | Régénéré atomiquement ; 0 secret, 0 BLOB, 0 `brouillon_ia`, uniquement `documents.statut = 'valide'` |
| **Textes libres** (`message_initial`, `libelle_prestation`, `motifs_refus_candidat`)       | Sur votre serveur (`datastore.sqlite` + base IA)       | **Oui**, si la question porte sur ces dossiers (sauf en IA 100 % locale : zéro flux sortant) | Risque de mention nominative incidente saisie par un tiers (voir encadré ci-dessous)                 |
| **Pièces jointes temporaires d’un dossier** (PDF, Office, images)                          | Espace temporaire de la conversation sur votre serveur | **Oui** pour analyse (sauf en IA 100 % locale), jamais ré-indexées dans l’encyclopédie       | Supprimées avec l’espace temporaire de la conversation                                               |
| **Audio MORSE**                                                                            | Traité en mémoire sur votre serveur (`morse` CPU)      | **Jamais** (transcription 100 % locale)                                                      | Non conservé                                                                                         |
| **Qualifications CARL & audits PÉPIN**                                                     | Calculées sur votre serveur (CPU)                      | **Jamais** (inférence 100 % locale)                                                          | Stockées dans votre base locale                                                                      |
| **Historique des conversations & raisonnements**                                           | Sur votre serveur (`datastore.sqlite`)                 | Non (hors tours actifs de la session)                                                        | Accessible uniquement aux administrateurs de votre instance                                          |

## Choisir votre niveau de souveraineté IA (BYOK : Cloud ou 100 % local)

**BYOK** (_Bring Your Own Key_ — « apportez votre propre clé ») signifie que **le projet PIERRE ne sert jamais d’intermédiaire entre vous et l’intelligence artificielle**. Votre organisme choisit librement son mode d’inférence, contractualise en direct si un fournisseur cloud est retenu, et peut changer de modèle à tout moment depuis `Administration → Prestataires` (voir le guide complet [Choisir & brancher son IA](/installation/decider/choisir-ia/)).

### Option A · IA 100 % locale (zéro flux sortant)

PIERRE se raccorde nativement à tout serveur d’inférence compatible OpenAI
(`/v1/chat/completions`) installé sur votre propre infrastructure : **Ollama**, **`llama.cpp`**
(`llama-server`), **vLLM** ou un serveur GPU interne hébergé dans votre datacenter.

- **Zéro transfert hors de votre réseau** : les questions, les requêtes SQL, les textes libres
  (`message_initial`, `libelle_prestation`, `motifs_refus_candidat`) et les pièces jointes temporaires
  ne quittent jamais votre périmètre.
- **Zéro sous-traitant IA (Art. 28 RGPD)** : aucun contrat de sous-traitance IA tiers ni analyse
  de transfert hors UE n’est requis.
- **Aucune exposition Internet** : lorsque le moteur IA tourne sur la même machine que PIERRE, il
  reste confiné sur l’adresse interne `127.0.0.1` (aucun port ouvert vers l’extérieur). S’il
  tourne sur un serveur GPU séparé, le flux reste sur votre réseau privé interne.
- **Même défense en profondeur** : même en 100 % local, PIERRE maintient intégralement
  l’exclusion physique des 8 colonnes PII et l’isolation matérielle `smolVM` (principe de
  minimisation — art. 5.1.c RGPD).

**À prévoir côté matériel** : l’IA locale supprime tout flux sortant vers un fournisseur de LLM,
mais nécessite un **serveur équipé de GPU** dimensionné pour le modèle retenu (voir
[Coûts & budget](/installation/decider/couts/)). Les poids du modèle sont téléchargés une seule
fois à la mise en service. Les éventuels canaux externes activés par votre organisme (prestataires
BYOP : email, RCS/SMS, courrier) restent des sous-traitants distincts.

### Option B · Cloud européen / souverain (ex. Mistral)

Vous contractualisez directement avec un fournisseur cloud européen tel que **Mistral AI** (ou
un hébergeur souverain exposant une API compatible OpenAI) et renseignez votre clé API dans
`Administration → Prestataires`.

- **Hébergement européen**, zéro GPU à exploiter par votre DSI, coût mensuel très faible
  (quelques dizaines d’euros par mois pour 10 000 logements).
- **Contrat direct** entre votre organisme et le fournisseur (API professionnelle sans
  réentraînement sur vos données, DPA Art. 28 signé directement avec lui).
- **Double protection** : les 8 colonnes PII ne quittent jamais votre serveur avant l’appel API.

### Option C · Cloud international (Anthropic, OpenAI)

Vous branchez directement votre compte API **Anthropic (Claude)** ou **OpenAI** en mode BYOK.

- **Meilleur niveau de raisonnement** sur les dossiers complexes et multi-tables (voir
  [OTTO-bench](/core-data-hlm/otto-bench/)).
- **Contrat API professionnel direct** (engagements de non-entraînement et rétention zéro ou
  courte selon le contrat de votre organisme, clauses contractuelles types / DPA).
- **Minimisation par construction** : grâce à l’exclusion physique des colonnes PII dans
  `shared/pii.ts`, les requêtes transmises au modèle portent sur des identifiants techniques de
  dossier (`id_bail`, `id_lot`), jamais sur les noms, adresses, téléphones ou courriels des
  locataires.

<details>
<summary>Détail réseau pour le RSSI : comment la micro-VM atteint Ollama ou un serveur GPU interne</summary>

- **Même serveur (`127.0.0.1` / `localhost`)** : Ollama ou `llama.cpp` reste lié strictement à `127.0.0.1` (jamais `0.0.0.0`). PIERRE réécrit automatiquement l’URL côté micro-VM vers l’alias virtio-net privé `host.docker.internal` (qui pointe vers la passerelle locale `100.96.0.1`), sans affaiblir la vérification d’en-tête `Host` d’Ollama.
- **Serveur GPU interne séparé** : PIERRE autorise `http://` **uniquement** vers la boucle locale (`127.0.0.1`, `localhost`, `::1`) et les adresses privées RFC 1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) ; tout autre hôte impose strictement `https://` (`allowedLlmUrl` dans `server/routes/admin/providers.ts`).

</details>

> [!TIP]
> **Trois briques d’IA déjà 100 % locales sur CPU dans tous les cas**
>
> Quel que soit le LLM retenu ci-dessus, trois modèles embarqués dans PIERRE fonctionnent **exclusivement sur le processeur (CPU) de votre serveur**, sans GPU et sans aucun appel externe :
>
> - **[CARL](/core-models-hlm/carl/)** — qualification automatique des réclamations locataires et des bons de commande travaux ;
> - **[PÉPIN](/core-models-hlm/pepin/)** — audit local des attestations d’assurance habitation au format PDF ;
> - **[MORSE](/core-models-hlm/morse/)** — transcription des notes vocales directement sur votre serveur (aucun fichier audio ne sort jamais de l’organisme).

## Zones de sensibilité, modèle `Agent ∩ Caller` et projections `/knowledge/db.sqlite`

Pour éviter toute fuite de données entre usagers externes, collaborateurs et assistants IA (risque dit du _Confused Deputy_), PIERRE applique un cloisonnement en **4 zones de sensibilité**, gouverné par une atténuation systématique côté serveur avant chaque session IA.

### Les 4 zones de sensibilité

| Zone                                             | Données couvertes                                                                                                                                                                                                                     | Qui y accède ?                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Public**                                       | Sources Encyclopédie classées `public` (index plein texte FTS5 + tables) et base de référence HLM embarquée                                                                                                                           | Tout le monde, y compris les visiteurs anonymes du chatbot public (`default`)                            |
| **Personnel _(futur portail usager, anticipé)_** | Périmètre strictement borné au dossier d’un usager authentifié (`/work/dossier.json`)                                                                                                                                                 | Prévu dans l’architecture (`owner_key`, `Caller`, confinement `read`), non activé sans portail dédié     |
| **Interne (0 PII)**                              | Projection SQLite `/knowledge/db.sqlite` (Core Data HLM sans PII dont `ecritures_locataires`, activités dossier non privées hors coordonnées PII dans `technique`, documents FTS5, tables `internal`/`restricted`) et `GET /timeline` | Collaborateurs et assistants IA internes, **toujours atténués par les droits du collaborateur appelant** |
| **Opérationnel (PII)**                           | `datastore.sqlite` complet (8 colonnes PII, `activites.technique`, comptes, sessions, secrets chiffrés, pièces binaires), écrans Desktop, envois externes et administration                                                           | **Collaborateurs via l’application Desktop uniquement — jamais aucune micro-VM**                         |

### Atténuation systématique `Agent ∩ Caller`

Toute surface IA (agent conversationnel, workflow de dossier, mention `@agent`, automatisation) déclare explicitement ses **capacités** (`records`, `activities:write`, `knowledge:reference`, `knowledge:public`, `knowledge:internal`, `source:<id>`). Avant d’ouvrir une session, le serveur calcule systématiquement l’intersection **`Capacités de l’agent ∩ Habilitations de l’appelant`** (`prepareAiSession`) :

- **Agent public hermétique (`default`)** : les capacités `records`, `activities:write` et `knowledge:internal` sont refusées à la configuration comme à l’exécution ; les pièces jointes sont forcées à `false` ; aucun jeton `.runtime/token` n’est émis ; la micro-VM n’expose **aucun outil `bash`** (uniquement `sql` en lecture seule, `read` confiné à `/work/` hors fichiers cachés et `AGENTS.md`, et `ask_user`).
- **Cloisonnement du recouvrement et du suivi social** : les écritures comptables (`ecritures_locataires`) accompagnent `records` pour les collaborateurs disposant d’au moins un module métier, mais le module `impayes` — et donc tous les dossiers sociaux (`dossier_impayes` : DSF, plan d’apurement, PCS, Banque de France) — est **physiquement absent** de la projection et de `/timeline` pour tout collaborateur sans habilitation `repayment`.
- **Exclusion des espaces privés et des collectes par défaut** : les activités des modules privés `collectes` et `automatisations` ne sont jamais projetées dans `/knowledge/db.sqlite`. Les tables issues de collectes démarrent par défaut en visibilité `restricted` afin de préserver le cloisonnement collaborateur tant qu’un administrateur n’élargit pas explicitement leur visibilité.
- **Automatisations liées à leur propriétaire** : les capacités d’une automatisation sont validées contre les droits courants de son propriétaire à l’enregistrement et ré-évaluées à chaque exécution (échec propre si le compte propriétaire a été supprimé).
- **Révocation immédiate à la suppression d’un compte** : la suppression d’un collaborateur purge ses sessions (`ON DELETE CASCADE`), révoque immédiatement les jetons Bearer de ses micro-VMs actives, détruit ou interrompt ses sessions en cours et place toutes ses automatisations en pause.
- **Propriété immuable des conversations (`owner_key`)** : chaque conversation est rattachée de façon immuable à son propriétaire (`staff:<email>`, `automation:<id>` ou `NULL` en public), bloquant toute reprise de session entre acteurs distincts.

### Projections isolées `/knowledge/db.sqlite`

Plutôt que d’exposer une base commune ou de filtrer par prompt, PIERRE matérialise à la demande une **projection SQLite dédiée** par signature d’accès (`projectionKey`), mise en cache sur disque (LRU borné, reconstruction atomique par fichier temporaire + `rename()`) :

- Chaque projection ne contient **physiquement** que les tables, lignes d’`activites` autorisées et documents FTS5 (`documents`) correspondant au périmètre `Agent ∩ Caller` ;
- Elle est montée dans la micro-VM en **lecture seule** (`/knowledge/db.sqlite`, `:ro`) via un **lien physique (hardlink)** isolant totalement l’inode de toute éviction de cache ou reconstruction ultérieure ;
- Côté invité, l’outil natif `sql` ouvre `/knowledge/db.sqlite` en mode `readOnly` + `defensive` + `PRAGMA query_only = ON` et n’accepte que des requêtes uniques `SELECT` ou `WITH` (blocage de `PRAGMA`, `ATTACH`, multi-requêtes et toute écriture).

## Gouvernance centralisée des données personnelles (`shared/pii.ts`)

Dans beaucoup d’outils, le filtrage des données personnelles est recopié à plusieurs endroits du code, avec le risque qu’un nouvel écran ou un nouvel export laisse passer un champ par oubli.

Dans PIERRE, la liste complète des données sensibles est **centralisée en un point unique du code open source** : le fichier [`shared/pii.ts`](https://github.com/charnould/pierre/blob/master/shared/pii.ts), alimenté directement par le schéma ouvert [`core-data-hlm.json`](/core-data-hlm/core-data-hlm.json) et contrôlé à chaque modification par des tests automatisés.

Cette source unique s’impose simultanément à **deux frontières techniques distinctes** :

```mermaid
flowchart LR
  ERP["ERP du bailleur"] -->|"Frontière 1 (optionnelle)<br/>otto build / push --no-pii"| Store["datastore.sqlite<br/>(Usage interne collaborateurs)"]
  Store -->|"Frontière 2 (systématique)<br/>shared/pii.ts : retrait 8 col. PII<br/>+ 3 col. internes activites + Agent ∩ Caller"| KB["/knowledge/db.sqlite<br/>+ GET /timeline"]
  KB -->|"Montage :ro par hardlink +<br/>jeton .runtime/token borné"| VM["Micro-VM smolVM → LLM"]
```

### Frontière 1 — Avant d’entrer dans PIERRE (`otto --no-pii`, optionnelle)

Pour mener un pilote, un test de faisabilité ou un audit externe **sans importer la moindre donnée nominative**, l’outil ETL [`otto`](/core-data-hlm/otto/) propose un mode sans PII qui agit directement sur le poste ou le serveur de votre DSI :

- `otto build <source> <sortie> --no-pii` vide intégralement les 8 colonnes PII avant la création de l’archive ;
- `otto audit <source> --no-pii` contrôle en lecture seule qu’aucune cellule PII ne subsiste (échoue avec le code `1` sinon, sans jamais afficher les valeurs) ;
- `otto push <source> <url> --no-pii` bloque tout transfert réseau dès la première cellule PII détectée.

### Frontière 2 — Avant d’atteindre l’IA (systématique, non désactivable)

En production quotidienne, vos collaborateurs ont besoin de voir le nom et le téléphone du locataire dans l’application Desktop pour l’appeler ou lui écrire. Ces informations restent donc stockées dans votre `datastore.sqlite` local. En revanche, **à chaque projection SQLite (`/knowledge/db.sqlite`) et à chaque appel de synthèse chronologique (`GET /timeline`)**, PIERRE applique quatre verrous automatiques :

1. **Exclusion physique des 8 colonnes Core Data HLM (`CORE_PII_COLUMNS`)** : ces colonnes ne sont pas simplement masquées — elles n’existent pas dans la projection montée dans la micro-VM. Même une requête SQL malveillante ne peut pas lire une colonne qui n’existe pas.
2. **Nettoyage de la table `activites` (`ACTIVITES_INTERNAL_COLUMNS`)** : les 3 colonnes techniques internes (`cle_idempotence`, `reference_fournisseur`, `technique` contenant notamment les coordonnées destinataires/expéditeurs), les brouillons IA (`type = 'brouillon_ia'`) et les éléments signalés (`statut = 'signale'`) sont exclus de la base IA.
3. **Isolation physique par projection (`Agent ∩ Caller`)** : chaque session IA ne reçoit dans `/knowledge/db.sqlite` que les tables Core Data, les modules d’`activites` autorisés pour l’appelant et les sources (`public`, `internal` ou `restricted` ciblées) conformes à ses capacités.
4. **Habilitation éphémère de session (`.runtime/token`)** : lorsqu’une session interne dispose de `records` ou `activities:write`, la micro-VM reçoit un jeton éphémère dans `/work/.runtime/token` (plafonné à **30 appels** `/timeline` et borné aux modules autorisés ; en écriture d’activités `@agent`, quotas stricts, vérification d’existence du dossier et traçabilité de l’appelant), accepté uniquement depuis la boucle interne du serveur (toute requête portant des en-têtes proxy est refusée). Les sessions publiques ne reçoivent aucun jeton.

> [!NOTE]
> **Qualification juridique RGPD : minimisation et pseudonymisation** — Retirer les 8 colonnes directement identifiantes tout en conservant les identifiants internes (`id_lot`, `id_bail`, `id_client`), qui restent corrélables avec votre ERP, correspond juridiquement à de la **minimisation** (art. 5.1.c) et à de la **pseudonymisation** (art. 4.5) au sens de la CNIL — et non à une anonymisation irréversible. En mode **IA 100 % locale**, les données ne quittent de toute façon jamais l’organisme.

### Matrice des colonnes filtrées (générée depuis `core-data-hlm.json`)

<!-- pii-matrix -->

| Table          | Colonne (`pii: true`)   | Datastore local       | Base IA (`knowledge` / `timeline`) | `otto build --no-pii` |
| -------------- | ----------------------- | --------------------- | ---------------------------------- | --------------------- |
| `patrimoine`   | `adresse_voie`          | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `baux`         | `noms_titulaires`       | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `baux`         | `emails_titulaires`     | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `baux`         | `telephones_titulaires` | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `candidatures` | `numero_demande_sne`    | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `candidatures` | `noms_candidats`        | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `candidatures` | `emails_candidats`      | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `candidatures` | `telephones_candidats`  | Conservée (UI métier) | **Exclue**                         | **Vidée**             |

> [!NOTE]
> **Textes libres (3 colonnes)** — `reclamations.message_initial`, `candidatures.motifs_refus_candidat` et `prestations_travaux.libelle_prestation` (`cleanliness: "free_text"`) sont conservés par défaut mais peuvent contenir des mentions nominatives incidentes saisies par un locataire ou un prestataire.

<!-- pii-matrixstop -->

### Extensions `extra_*` et documents bureautiques

- **Colonnes libres `extra_*` (Core Data HLM)** : elles enrichissent les analyses sans modifier le code, mais **ne doivent jamais contenir de données personnelles** (responsabilité du bailleur). Pour faciliter votre contrôle, `otto audit` liste nominalement chaque colonne `extra_*` détectée dans son bilan RGPD.
- **Documents bureautiques (Word, Excel, Markdown)** : les fichiers importés dans `Administration → Encyclopédie` (procédures, coordonnées d’agences, règlements) sont indexés tels quels pour les profils auxquels vous les affectez. N’y déposez que des contenus conformes à votre politique interne (éviter par exemple un trombinoscope nominatif sur un profil accessible au chatbot public).

## Sécurité cryptographique et protection post-quantique

La sécurité de PIERRE repose sur un principe simple : **réduire drastiquement la surface d’attaque** (un seul serveur, zéro service inutile) et **appliquer dès aujourd’hui les standards cryptographiques post-quantiques** recommandés pour les infrastructures sensibles (profil **CNSA 2.0**).

### En clair : quelle menace est bloquée et comment ?

| Menace concrète                                                                                                  | Ce que fait PIERRE pour protéger votre organisme                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Écoute réseau aujourd’hui pour déchiffrer demain avec un ordinateur quantique** (_Harvest Now, Decrypt Later_) | Toutes les connexions HTTPS (application Desktop, navigateur, `otto push`) imposent **TLS 1.3** avec échange de clés hybride post-quantique (`X25519MLKEM768`) et HSTS d’un an. Le trafic capté aujourd’hui restera indéchiffrable demain.                                                                           |
| **Vol d’un fichier de configuration ou d’une sauvegarde SQLite**                                                 | Aucun secret ni mot de passe ne figure dans `/etc/pierre.env` ni en clair dans la base. Les clés prestataires (IA, CM.com, Maileva) sont chiffrées en `AES-256-GCM` avec une unique clé maître externe (`/etc/pierre.key`, droits `0400`). Une copie de `datastore.sqlite` seule ne permet pas de lire vos clés API. |
| **Fuite d’un mot de passe, d’un cookie ou d’un jeton d’import ERP**                                              | Les mots de passe sont hachés avec `Argon2id`. Les sessions collaborateurs et les jetons OTTO sont générés sur 256 bits aléatoires et stockés uniquement sous forme d’empreinte `SHA-512` (irréversible). Tout accès se révoque instantanément en un clic.                                                           |
| **Prompt injection ou débordement d’une conversation IA**                                                        | Chaque conversation tourne dans sa propre **micro-VM matérielle KVM (`smolVM`)**, sans accès à `datastore.sqlite`, sans accès à `/etc/pierre.key`, avec la base IA montée en lecture seule et destruction automatique après **10 minutes** d’inactivité.                                                             |
| **Incident de sécurité ou renouvellement périodique des secrets**                                                | Une seule commande (`pierre rotate-key`) remplace la clé maître en 4 étapes atomiques sans perte de données, rechiffre les clés prestataires et déconnecte toutes les sessions actives (et les jetons OTTO avec `--revoke-otto`).                                                                                    |

### Fiches techniques détaillées pour votre AIPD / RSSI

<details>
<summary>1. Chiffrement en transit & résistance post-quantique (TLS 1.3 + X25519MLKEM768)</summary>

- **Reverse proxy Caddy** configuré automatiquement par `pierre install` en **TLS 1.3
  exclusif** (`protocols tls1.3`, clé certificat `p256`) avec négociation hybride
  post-quantique **`X25519MLKEM768`** (standard NIST FIPS 203, natif dès Go 1.24 — `pierre`
  contrôle automatiquement la version de Go embarquée dans Caddy et avertit si une mise à jour
  est requise).
- **En-tête HSTS** servi sur toutes les réponses applicatives (`Strict-Transport-Security:
max-age=31536000; includeSubDomains`).
- **Formulaires publics `/repondre`** protégés par une Content-Security-Policy stricte
  (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`)
  empêchant le détournement par iframe (_clickjacking_) et l’injection de scripts externes.
- **Livraisons ERP `otto push`** : HTTPS obligatoire hors boucle locale
  (`localhost`/`127.0.0.1`), respect natif des proxies d’entreprise (`HTTPS_PROXY`,
  `NO_PROXY`) et autorités internes (`NODE_EXTRA_CA_CERTS`).

</details>
<details>
<summary>2. Clé maître 512 bits (<code>/etc/pierre.key</code>), chiffrement des secrets et rotation</summary>

- **Séparation stricte configuration / secrets** : `/etc/pierre.env` ne contient que le
  domaine et le dimensionnement mémoire des micro-VMs (zéro secret).
- **Clé maître unique de 512 bits** (`/etc/pierre.key`, droits `0400`), injectée en mémoire
  par `systemd LoadCredential=master_key:/etc/pierre.key` puis immédiatement mise à zéro
  (`fill(0)`) dès la dérivation des sous-clés (`server/utils/master-key.ts`).
- **Dérivation par domaine (`HKDF-SHA-512`)** :
  - domaine `providers` → clé `AES-256-GCM` chiffrant le bloc prestataires
    (`settings['providers']`) avec données authentifiées AAD (`settings:providers:v2:<kid>`)
    et vecteur d’initialisation aléatoire de 96 bits ;
  - domaine `intake-session` → clé `HMAC-SHA-512` authentifiant les sessions de formulaires
    locataires.
- **Rotation sans perte (`pierre rotate-key [--revoke-otto]`)** : arrêt propre du service →
  écriture atomique de la nouvelle clé `k{n+1}` aux côtés de l’ancienne → rechiffrement
  transactionnel (`BEGIN IMMEDIATE`) de `settings['providers']` + suppression des `sessions`
  (et `otto_tokens` si demandé) avec rollback en cas d’erreur → redémarrage et vérification
  `/up` → retrait atomique de l’ancienne clé et rechargement.

</details>
<details>
<summary>3. Authentification, sessions, anti-force brute et anti-CSRF</summary>

- **Mots de passe** hachés via **`Argon2id`** (`Bun.password`) ; vérification contre un hash
  factice précalculé en cas d’e-mail inconnu afin de garantir une réponse en temps constant
  (protection anti-énumération des comptes).
- **Limitation de débit glissante** sur `/auth/sign-in/email` en production : 20 tentatives /
  5 min par IP et 10 tentatives / 5 min par couple IP + e-mail.
- **Sessions collaborateurs** : jeton aléatoire de 256 bits, cookie `__Host-pierre.session`
  (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`), durée glissante de 30 jours, stocké en
  base uniquement en empreinte **`SHA-512`**.
- **Protection CSRF** : vérification systématique de `Origin` et `Sec-Fetch-Site` sur les
  requêtes sensibles (`assertSameOrigin`).
- **Jetons OTTO scopés (`push` / `pull` / `all`)** : préfixe `otto_` + 256 bits aléatoires, affichés une seule fois à la création, stockés uniquement en empreinte `SHA-512`, révocables individuellement sans accès aux routes d’administration. Un jeton `push` ne peut jamais lire `/otto/db` ni les pièces ; un jeton `pull` ne peut jamais importer sur `/otto/core` ou `/otto/files`. Les jetons de micro-VM (`.runtime/token`) sont systématiquement rejetés en `401` sur `/otto`.

</details>
<details>
<summary>4. Partage des responsabilités entre PIERRE et votre hébergeur / DSI</summary>

| Couche                                                  | Pris en charge par PIERRE                           | Relève de votre DSI / hébergeur                                               |
| ------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Chiffrement réseau (HTTPS / TLS 1.3 PQ)**             | Oui (Caddy + HSTS configurés automatiquement)       | Enregistrement DNS pointant vers le serveur (ports `80` et `443` ouverts)     |
| **Secrets applicatifs (API IA & canaux BYOP)**          | Oui (`AES-256-GCM` via `/etc/pierre.key`)           | Sauvegarde hors-bande et séparée de `/etc/pierre.key`                         |
| **Chiffrement du disque (`datastore.sqlite` au repos)** | Non (couche système d’exploitation)                 | Chiffrement disque serveur (ex. **LUKS2**) ou stockage chiffré de l’hébergeur |
| **Sauvegardes & reprise d’activité**                    | Outils intégrés `pierre backup` et `pierre restore` | Planification et externalisation chiffrée des sauvegardes                     |
| **Gouvernance des accès & habilitations**               | Profils métier, rôles, révocation instantanée       | Gestion des arrivées / départs collaborateurs et revue périodique des droits  |

</details>
## Tableau des sous-traitants (prêt pour votre registre Art. 28 RGPD)

Ce tableau récapitule l’ensemble des acteurs susceptibles d’intervenir dans votre déploiement. Vous n’avez à retenir dans votre registre que les lignes effectivement activées par votre organisme :

| Brique                             | Acteur                                                 |   Sous-traitant RGPD ?   | Données personnelles concernées                                                                                 | Localisation                      | Caractère                                        |
| ---------------------------------- | ------------------------------------------------------ | :----------------------: | --------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------ |
| **Serveur d’application**          | Votre hébergeur (ou managé Hetzner DE / Scaleway FR)   |     Oui (si externe)     | Ensemble de la base locale `datastore.sqlite`                                                                   | France / UE (ou votre datacenter) | Requis                                           |
| **Modèle de langage — IA locale**  | Votre infrastructure (Ollama, `llama.cpp`, vLLM)       |         **Non**          | Zéro flux sortant                                                                                               | Votre serveur / datacenter        | Optionnel (recommandé si exigence 100 % interne) |
| **Modèle de langage — Cloud BYOK** | Votre fournisseur choisi (Mistral, Anthropic, OpenAI…) | **Oui** (contrat direct) | Contexte métier **sans les 8 colonnes PII** (textes libres et PJ temporaires si soumis)                         | Selon le fournisseur choisi       | Optionnel                                        |
| **CARL, PÉPIN & MORSE**            | Exécutés localement sur votre serveur                  |         **Non**          | Zéro flux sortant                                                                                               | Votre serveur                     | Inclus                                           |
| **RCS / SMS & Email (BYOP)**       | Votre prestataire choisi (ex. CM.com, MailPace…)       |   **Oui** (si activé)    | Numéro de téléphone / e-mail et contenu du message envoyé                                                       | Selon le prestataire (UE)         | Optionnel                                        |
| **Courrier, LRAR, LRE (BYOP)**     | Votre prestataire choisi (ex. Maileva / La Poste…)     |   **Oui** (si activé)    | Identité, adresse postale / e-mail et contenu du courrier                                                       | France / UE (eIDAS, ISO 9001)     | Optionnel                                        |
| **Télémétrie produit**             | Collecteur PIERRE (`agent.pierre-ia.org`)              |   **Non** (aucune PII)   | Uniquement nom d’hôte + compteur technique d’événement (voir [Télémétrie](/installation/exploiter/telemetrie/)) | Union européenne                  | Automatique (sans PII)                           |

## Fonctionnement quotidien et garantie de contrôle humain

PIERRE est conçu comme un outil d’aide à la décision et à la rédaction : **le collaborateur reste toujours maître de ce qui sort de l’organisme**.

1. **Sollicitation sur un dossier ou via un chatbot** — Un collaborateur sollicite l’assistant depuis un dossier (réclamation, impayé, synthèse) ou un utilisateur pose une question dans un agent conversationnel. Il peut joindre un document temporaire (PDF, courrier scanné, image).
2. **Traitement en micro-VM isolée, sans colonnes PII** — PIERRE alloue une micro-VM dédiée `smolVM` qui monte uniquement la projection SQLite `/knowledge/db.sqlite` autorisée par `Agent ∩ Caller` (expurgée des 8 colonnes PII et des colonnes internes d’`activites`) en lecture seule, interroge `/timeline` dans le périmètre des modules habilités et sollicite votre IA configurée. Les pièces jointes temporaires (interdites sur l’agent public) sont converties pour la session et non ré-indexées.
3. **Relecture et validation humaine obligatoires** — La réponse proposée ou le document Word généré (plan d’apurement, courrier, protocole) est toujours présenté au collaborateur pour relecture et modification. **PIERRE n’envoie jamais un message à un locataire à l’insu du gestionnaire.**
4. **Destruction de la micro-VM et traçabilité locale** — Après **10 minutes d’inactivité**, la micro-VM et son état mémoire sont détruits automatiquement. L’historique de l’échange et du raisonnement reste enregistré localement dans votre `datastore.sqlite` pour permettre l’audit qualité par vos seuls administrateurs habilités ([Conversations](/manuel/24-admin-conversations/) et [Statistiques](/manuel/25-admin-statistiques/)).
