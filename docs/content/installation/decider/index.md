---
title: 'Dossier comité de direction'
description: 'Synthèse exécutive pour une Direction Générale, un Conseil d’Administration, une DAF ou un DPO : souveraineté, coûts, conformité RGPD et calendrier de déploiement.'
sidebar:
  order: 1
  label: 'Dossier comité'
  group:
    label: 'Décider & valider'
    icon: 'ph:scales'
---

Avant d’ouvrir un serveur ou de mobiliser la DSI, quatre personnes doivent pouvoir se prononcer sereinement sur le même socle factuel : **la Direction Générale, la DAF, le DPO/RSSI et la DSI**. Cette rubrique rassemble les quatre pièces nécessaires à une décision éclairée.

## Les quatre faits clés à présenter en comité

- **0 € de licence pour un bailleur** — PIERRE est un logiciel open code gratuit pour les bailleurs sociaux (sans coût par utilisateur ni engagement éditeur). Le budget d’exploitation complet représente **0,18 € à 0,46 € par logement et par an** sur 10 000 logements.
- **Souveraineté jusqu’au 100 % local** — Vos données restent sur votre serveur, dans un format ouvert (Core Data HLM). Vous choisissez votre fournisseur d’IA (BYOK) — y compris une inférence **100 % locale sur site** sans aucun flux sortant hors de votre réseau.
- **Conformité RGPD & post-quantique** — Les noms et coordonnées locataires sont physiquement exclus avant d’atteindre l’IA via une frontière centralisée (`shared/pii.ts`). Les échanges sont chiffrés en TLS 1.3 hybride post-quantique et chaque conversation tourne dans une micro-VM jetable.
- **Déploiement sans grand projet SI** — Pas de refonte ERP, pas d’API lourde à développer : 15 minutes pour installer le serveur, 2 fichiers CSV pour démarrer sur le patrimoine et les baux, et une application Desktop sans aucune donnée stockée sur les postes.

## Les quatre pièces du dossier de décision

- **[1. Souveraineté numérique](/installation/decider/souverainete/)** — Les 5 piliers d’indépendance (code, données, hébergement, IA, cryptographie) et la matrice en 4 paliers de souveraineté.
- **[2. Coûts & budget](/installation/decider/couts/)** — Grille transparente des postes fixes et variables, comparatif cloud BYOK vs GPU local et scénario chiffré pour 10 000 logements.
- **[3. Sécurité, DPO & RGPD](/installation/decider/securite-rgpd/)** — Cartographie complète des flux, frontière PII centralisée (`shared/pii.ts`), fiches techniques AIPD/post-quantique et tableau Art. 28 prêt à l’emploi.
- **[4. Choisir & brancher son IA](/installation/decider/choisir-ia/)** — Comparer Cloud européen, Cloud international et IA 100 % locale (Ollama, `llama.cpp`, vLLM), prérequis modèles (32k + tool calling) et guide de mise en œuvre.

## Calendrier réaliste d’un premier pilote (1 à 2 semaines)

1. **Jour 1 · Cadrage direction, DPO et DSI (1 heure)** — Choisir votre palier de [souveraineté](/installation/decider/souverainete/), arbitrer auto-hébergement ou hébergement managé, et retenir un modèle d’IA initial (BYOK cloud ou serveur GPU local).
2. **Jour 2 · Mise en ligne du serveur et 1er pilote sans PII** — Installer PIERRE en 15 minutes ([Serveur Linux](/installation/deployer/serveur/)) et charger soit le parc fictif `otto demo`, soit un premier export ERP pseudonymisé (`otto build --no-pii`) pour tester sans risque.
3. **Semaine 2 · Ouverture à une équipe métier pilote** — Déployer l’[application Desktop](/installation/deployer/desktop/) sur 5 à 10 postes (relation client ou recouvrement), importer vos premières procédures dans `Encyclopédie`, puis décider d’ouvrir les [canaux locataires](/installation/deployer/canaux/) et l’automatisation ERP quotidienne.
