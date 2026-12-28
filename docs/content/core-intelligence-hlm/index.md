---
title: 'Core Intelligence HLM'
description: 'Donner à l’assistant les réflexes, la méthode et les modèles de courriers du métier HLM, sans les écrire soi-même.'
audience: metier
sidebar:
  order: 0
  label: "Vue d'ensemble"
---

Une intelligence artificielle qui lit les [données normalisées](/core-data-hlm/) voit des faits. Pour qu’elle épaule réellement un chargé de clientèle, de recouvrement ou de relocation comme le ferait un collègue expérimenté, il lui faut aussi **les réflexes, la méthode et les modèles de courriers du métier HLM**.

**Core Intelligence HLM est ce savoir-faire, prêt à l’emploi** : un ensemble ouvert et adaptable de méthodes d’instruction rédigées en français, de modèles de courriers et de messages, de paramétrages de démarrage et de fiches de connaissances mutualisées. Le tout est publié sous licence Creative Commons BY 4.0, donc réutilisable même sans PIERRE.

Cette collection est née en octobre 2026 des échanges avec [Grand Dijon Habitat](https://www.granddijonhabitat.fr/). Elle est **en alpha** : elle fonctionne, mais elle évolue à chaque retour de terrain, et certaines fiches n’ont pas été relues par un juriste — le signalement est porté sur les fiches concernées. Une idée, une correction, un modèle utile à tout le mouvement : [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org).

## Comment s’articulent les trois communs ouverts

```mermaid
flowchart LR
  Data["1 · Core Data HLM<br/>Les faits de votre progiciel<br/>(7 tables normalisées)"] --> Models["2 · Core Models HLM<br/>Modèles spécialisés<br/>exécutés sur votre serveur"]
  Models --> Intel["3 · Core Intelligence HLM<br/>Le savoir-faire métier<br/>(méthodes · modèles · connaissances)"]
  Intel --> Action["Réponse préparée,<br/>synthèse ou courrier<br/>(relecture humaine obligatoire)"]
```

L’articulation des trois communs et leurs licences respectives sont présentées dans [Les communs](/communs/).

## Ce que contient cette collection

- **[Méthodes d’instruction](/core-intelligence-hlm/prompts/)** — Comment les adapter sans écrire de code, et trois méthodes prêtes à l’emploi : la synthèse, la réponse à une réclamation et l’analyse d’un dossier d’impayés.
- **[Modèles de courriers et de messages](/core-intelligence-hlm/ressources/modeles-documents/)** — Diagnostic social et financier, plan d’apurement, protocole de cohésion sociale, courrier postal et messages courts.
- **[Paramétrages de démarrage](/core-intelligence-hlm/ressources/parametrages/)** — Configurations complètes des modules et des assistants, personnalisables depuis l’administration.
- **[Base de connaissances partagée](/core-intelligence-hlm/ressources/base-connaissances/)** — Fonds réglementaire et pratique mutualisé, pour répondre aux questions de premier niveau.

## Comment vous l’approprier

1. **Reprenez les modèles de courriers.** Téléchargez-les, posez votre logo, chargez-les depuis l’administration. C’est l’étape la plus rentable : ces documents représentent plusieurs jours de rédaction.
2. **Adaptez les méthodes d’instruction à vos règles internes.** Chacune fonctionne telle quelle dès le premier jour, et s’ajuste en français ordinaire — sans écrire une ligne de code — pour refléter vos délais, votre ton ou vos seuils de relance.
3. **Activez, ou non, le fonds de connaissances mutualisé.** Une option sur chaque assistant l’embarque immédiatement ([Régler les assistants](/utiliser/administrer/agents/)). Complétez-le ensuite avec vos propres procédures ([Donner ses sources](/utiliser/administrer/encyclopedie/)).
