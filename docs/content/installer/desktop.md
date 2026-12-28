---
title: 'Application Desktop'
description: "Déployer l'application Desktop PIERRE sur les postes Windows et macOS des collaborateurs : zéro donnée métier en local, lecture dynamique de GET /setup et diffusion MDM/UEM."
audience: technique
sidebar:
  order: 2
  label: 'Application Desktop'
---

L’application Desktop PIERRE (Electron, disponible pour **Windows** et **macOS**) est un client métier léger conçu pour ne demander **aucune maintenance poste par poste** à votre DSI.

## Pourquoi son déploiement est simple pour une DSI

- **Zéro donnée métier stockée sur le PC** — Les dossiers locataires, bases de données et modèles Word restent sur votre serveur PIERRE. En cas de vol ou de perte d’un ordinateur portable, révoquer la session ou le compte coupe immédiatement tout accès.
- **Zéro fichier de configuration local** — Au démarrage, l’application lit automatiquement son paramétrage auprès du serveur via `GET /setup`. Un changement dans `Administration` s’applique à tous les postes sans redéploiement.
- **Un seul flux réseau sortant** — Les postes n’ont besoin que d’un accès **HTTPS sortant (port 443)** vers le domaine de votre instance PIERRE (`https://ia.bailleur.fr`). Aucun accès direct à votre ERP ni à un fournisseur d’IA n’est ouvert depuis les postes utilisateurs.
- **Mises à jour maîtrisées** — Les collaborateurs peuvent vérifier les nouvelles versions depuis `Paramètres → Rechercher des mises à jour`, ou votre DSI peut piloter les mises à jour par son outil de télédistribution.

## Déployer sur les postes collaborateurs

### Démarrage rapide (groupe pilote)

#### 1. Télécharger l’installeur signé

Récupérez la dernière version pour Windows ou macOS depuis les [releases GitHub de
PIERRE](https://github.com/charnould/pierre/releases).

#### 2. Installer sur les postes pilotes

Lancez l’installeur sur les postes de vos collaborateurs pilotes (aucun droit de
configuration serveur requis).

#### 3. Ouvrir la première session

Au premier lancement, l’écran [Paramètres](/utiliser/parametres/) demande trois
informations :

- l’URL HTTPS de votre serveur (ex. `https://ia.bailleur.fr`) ;
- l’adresse e-mail professionnelle du collaborateur ;
- le mot de passe remis par un administrateur PIERRE.

### Déploiement sur tout le parc (MDM / UEM)

1. **Récupérer le paquet d’installation** — Téléchargez l’installeur correspondant à votre parc (Windows ou macOS) sur les [releases GitHub de PIERRE](https://github.com/charnould/pierre/releases) et vérifiez son empreinte.
2. **Diffuser via votre outil de gestion de parc** — Déployez l’application via **Microsoft Intune**, **SCCM / MECM**, **Jamf** ou tout autre MDM/UEM habituel. Aucune clé de registre ni fichier de configuration métier n’est à pousser sur les postes.
3. **Vérifier les règles pare-feu / proxy** — Assurez-vous que les postes peuvent joindre `https://ia.bailleur.fr` sur le port **`443`** (HTTPS / streaming HTTP). Aucun autre domaine externe n’est requis côté poste utilisateur.

## Comment l’application se synchronise avec votre serveur (`GET /setup`)

Dès qu’un collaborateur est authentifié, l’application Desktop interroge la route authentifiée **`GET /setup`** de votre instance :

- elle découvre automatiquement les modules actifs et leurs configurations métier (`reclamations.json`, `impayes.json`, `relocation.json`), ainsi que les agents conversationnels autorisés pour ce profil ;
- les modèles Word (plan d’apurement, protocole de cohésion sociale, diagnostic social et financier, courrier postal) sont servis directement par le serveur ;
- toute modification effectuée dans `Administration` ([Prestataires](/installer/prestataires/), [Encyclopédie](/utiliser/administrer/encyclopedie/), [Agents conversationnels](/utiliser/administrer/agents/), [Impayés](/utiliser/administrer/impayes/)) devient immédiatement visible sur l’ensemble des postes connectés.

> [!TIP]
> **Zéro intervention manuelle sur le serveur** — Vos équipes d’administration fonctionnelle n’ont jamais à se connecter en SSH sur le serveur pour ajuster un gabarit Word, un message RCS ou un prompt : tout se pilote depuis l’onglet `Administration` de l’application Desktop.

## Intégration avec une application métier existante (`external_application`)

Si vos équipes traitent encore les réclamations dans un outil de GRC ou un ERP historique (par exemple Ulis, Ikos, Prem’Habitat, Cassiopae…), renseigner la clé `external_application` dans la configuration JSON du module « Réclamations » active un bouton permettant de transférer directement la réponse rédigée dans PIERRE vers cette application sur le poste du collaborateur. Si la clé est absente, aucune application externe n’est sollicitée.
