---
title: 'Core Intelligence HLM'
description: 'Savoir métier mutualisé pour les agents HLM : prompts procéduraux en français contrôlé, modèles Word/RCS/email, paramétrages PIERRE et base de connaissances HLM.'
sidebar:
  order: 0
  label: "Vue d'ensemble"
---

`Alpha · évolutif` · `CC BY 4.0`

Une intelligence artificielle qui lit les [Core Data HLM](/core-data-hlm/) voit des faits. Pour qu’elle épaule réellement vos chargés de clientèle, de recouvrement ou de relocation comme un collègue expérimenté, il lui faut aussi **les réflexes, la méthode et les modèles de courriers du métier HLM**.

**Core Intelligence HLM est ce savoir-faire prêt à l’emploi** : un ensemble ouvert et adaptable de prompts procéduraux, modèles Word/RCS/email, paramétrages PIERRE et fiches de connaissances partagées.

Cette collection (alpha, vivante et évolutive) est née en octobre 2026 des échanges avec [Grand Dijon Habitat](https://www.granddijonhabitat.fr/). Une idée, un modèle ou un prompt utile à tout le mouvement HLM ? Écrivez à [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org).

## Comment s’articulent les trois socles ouverts de PIERRE

```mermaid
flowchart LR
  Data["1. Core Data HLM<br/>Les faits de votre ERP<br/>(7 tables normalisées)"] --> Models["2. Core Models HLM<br/>Modèles CPU locaux<br/>(CARL · PÉPIN · MORSE)"]
  Models --> Intel["3. Core Intelligence HLM<br/>Votre savoir-faire métier<br/>(prompts · modèles · connaissances)"]
  Intel --> Action["Réponse préparée,<br/>synthèse 360° ou courrier<br/>(relecture humaine obligatoire)"]
```

## Parcourir Core Intelligence HLM

- **[Prompts procéduraux](/core-intelligence-hlm/prompts/)** — Guide du « français contrôlé » et 3 prompts prêts à l’emploi : Synthèse 360°, Réclamation et Dossier d’impayés.
- **[Modèles Word, RCS & Email](/core-intelligence-hlm/ressources/modeles-documents/)** — Diagnostic social et financier, plan d’apurement, protocole de cohésion sociale, courrier postal et gabarits de messages.
- **[Paramétrages de PIERRE](/core-intelligence-hlm/ressources/parametrages/)** — Fichiers de démarrage (`tickets.json`, `repayment.json`, `relocation.json`, agents conversationnels) personnalisables dans `Administration`.
- **[Base de connaissances partagée](/core-intelligence-hlm/ressources/base-connaissances/)** — Fonds réglementaire et pratique HLM commun (`community_knowledge: true`) pour répondre aux questions de premier niveau.

## Comment vous l’approprier dans votre organisme

1. **Reprendre les modèles prêts à l’emploi** — Téléchargez les [modèles Word, RCS et email](/core-intelligence-hlm/ressources/modeles-documents/), ajoutez votre logo et chargez-les dans `Administration` depuis l’application Desktop.
2. **Adapter les prompts procéduraux à vos règles internes** — Chaque [prompt procédural](/core-intelligence-hlm/prompts/) fonctionne tel quel dès le premier jour, et s’ajuste en français ordinaire (sans aucun code informatique) pour refléter vos délais, votre ton ou vos seuils de relance.
3. **Activer (ou non) le fonds de connaissances partagé** — Activez `community_knowledge: true` sur vos agents conversationnels pour embarquer immédiatement les fiches HLM communes ([Base de connaissances](/core-intelligence-hlm/ressources/base-connaissances/)), puis complétez-les avec vos procédures internes dans `Encyclopédie`.
