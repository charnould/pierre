---
title: 'Déployer PIERRE'
description: 'Parcours complet pour décider, installer et exploiter PIERRE chez un bailleur social : souveraineté, coûts, RGPD/DPO, choix IA (BYOK ou local), serveur Linux, Desktop, ERP et canaux.'
sidebar:
  order: 0
  label: "Vue d'ensemble"
---

PIERRE a été conçu pour être adopté et exploité par un bailleur social sans équipe plateforme, sans GPU obligatoire et sans infrastructure distribuée. **Un seul serveur Linux** suffit pour l’ensemble de vos collaborateurs : vous choisissez librement votre hébergement, votre modèle d’intelligence artificielle (cloud BYOK ou 100 % local) et vos canaux locataires.

> [!WARNING]
> **Statut pré-production** — PIERRE est actuellement en version alpha et n’est pas encore prêt pour un déploiement en production ; la mise en production est prévue dans quelques semaines.

## Comment fonctionne une instance PIERRE en 30 secondes

```mermaid
flowchart LR
  ERP["Votre ERP HLM<br/>(export CSV quotidien)"] -->|"otto push (HTTPS)"| Server["Votre serveur PIERRE<br/>Linux KVM sans GPU<br/>(SQLite + CARL + PÉPIN + MORSE)"]
  Server <-->|"HTTPS (port 443 uniquement)"| Desktop["Postes collaborateurs<br/>Application Desktop<br/>(0 donnée en local)"]
  Server <-->|"Contexte sans PII"| LLM["Votre IA choisie (BYOK)<br/>Cloud UE/US ou IA 100 % locale"]
  Server -->|"Optionnel"| Channels["Canaux locataires<br/>RCS/SMS · Email · Courrier"]
```

## Le parcours en trois étapes

Cette documentation suit l’ordre réel dans lequel un organisme HLM conduit un projet PIERRE : **d’abord valider en comité, ensuite installer, enfin exploiter sereinement**.

- **[1. Décider & valider](/installation/decider/)** — Dossier comité de direction (DG, CA, DAF, DPO) : souveraineté numérique, budget complet par logement, sécurité post-quantique, RGPD/AIPD et choix du modèle d’IA (cloud ou 100 % local).
- **[2. Installer & brancher](/installation/deployer/)** — Checklist pré-vol DSI, déploiement serveur en 15 minutes, diffusion de l’application Desktop, automatisation ERP via `otto push` et ouverture des canaux CM.com / La Poste.
- **[3. Exploiter & comprendre](/installation/exploiter/)** — Exploitation courante (`pierre`), sauvegardes, clé maître `/etc/pierre.key`, PRA, rotation de clé, architecture technique (`smolVM`, `/repondre`, automatisations) et télémétrie.
- **[Autres](/articles/)** — Notes de fond ([300 M€/an](/articles/2026-08-19-300m-for-it/), [SQLite & Harness](/articles/2026-05-27-rag-sqlite/)) et [identité visuelle](/brand/) (mascottes SVG/PNG).

## Qui fait quoi chez le bailleur ?

| Interlocuteur               | Décisions et actions clés                                                                   | Temps estimé                     | Point d’entrée                                               |
| --------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------ |
| **Direction Générale / CA** | Arbitrer souveraineté, mode d’hébergement et budget                                         | 1 réunion                        | [Dossier comité de direction](/installation/decider/)        |
| **DPO / RSSI**              | Valider le curseur IA (cloud BYOK ou 100 % local), les sous-traitants et l’AIPD             | 1 h                              | [Sécurité, DPO & RGPD](/installation/decider/securite-rgpd/) |
| **DSI**                     | Provisionner le serveur Linux, diffuser Desktop, planifier `otto push` et ouvrir les canaux | ~15 min serveur + 1 à 2 h canaux | [Feuille de route d’installation](/installation/deployer/)   |
| **Métiers / Admin PIERRE**  | Déposer les procédures dans `Encyclopédie`, créer les comptes et ajuster les prompts        | 1/2 journée                      | [Manuel utilisateur](/manuel/)                               |
