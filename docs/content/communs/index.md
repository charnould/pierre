---
title: 'Trois communs ouverts pour le mouvement HLM'
description: 'Comprendre pourquoi un langage de données partagé, des modèles spécialisés et un savoir-faire mutualisé valent mieux, pour le mouvement HLM, que trois fois le même travail.'
audience: decideur
sidebar:
  order: 0
  label: "Vue d'ensemble"
---

Tous les bailleurs sociaux exercent, à quelques nuances près, les mêmes métiers. Ils rédigent les mêmes courriers de relance, instruisent les mêmes dossiers d’impayés, qualifient les mêmes réclamations et appliquent la même réglementation. Pourtant, chacun refait ce travail dans son coin, dans un système d’information différent, avec des nomenclatures différentes.

Trois choses gagnent à être faites une fois pour toutes et partagées : **un langage commun pour les données**, **des modèles d’intelligence artificielle spécialisés sur les tâches répétitives du métier**, et **le savoir-faire procédural** qui dit comment on instruit correctement un dossier. C’est l’objet de ces trois communs. Ils alimentent PIERRE, mais ne lui appartiennent pas : ils sont publiés sous licences ouvertes et s’utilisent sans lui.

## Pourquoi un langage commun, d’abord

Une conviction, forgée au contact du terrain chez [Grand Dijon Habitat](https://www.granddijonhabitat.fr/), tient dans une question. Si une intelligence artificielle ne sait pas y répondre, elle n’est d’aucune utilité au mouvement HLM :

> _Quels logements disposent d’un nouveau bail futur déjà signé, mais sont concernés par un bon de travaux de relocation non encore terminé dont la date de fin prévue dépasse la date d’entrée du locataire ?_

Si l’on attend d’une intelligence artificielle qu’elle épaule utilement les équipes, elle ne peut en savoir moins que ces mêmes équipes. Après coup, la proposition a tout d’une évidence : **l’IA HLM ne commence pas avec plus d’intelligence, mais avec de meilleures données.** Et pourtant, les réflexions actuelles sur le sujet semblent faire comme si la question de la donnée allait de soi.

Elle ne va pas de soi. Les réalités communes du métier vivent dans des progiciels distincts, dont les structures et les nomenclatures ont été conçues pour la gestion quotidienne — pas pour offrir un langage immédiatement intelligible à un programme qui raisonne.

Ce que cela change se mesure dans la pratique. Avant un entretien, un gestionnaire passe aujourd’hui d’un écran à l’autre pour réunir le logement, le bail, le solde exigible, les versements de la caisse d’allocations familiales, les réclamations, les travaux en cours et l’assurance habitation. Dès lors que ces faits cohabitent dans un format lisible, le dossier s’embrasse d’un seul tenant. Mais l’intérêt dépasse le confort de consultation : **les situations les plus coûteuses se nouent aux coutures entre les métiers** — une coupure d’aide au logement qui amorce un impayé, un logement vacant retenu par un bon de travaux non soldé, un écart persistant entre engagé et facturé sur une résidence. Ces faits existent déjà dans les bases ; il leur manquait une grammaire commune.

## Les trois communs

```mermaid
flowchart LR
  Data["1 · Core Data HLM<br/>Les faits de votre progiciel<br/>(7 tables normalisées)"] --> Models["2 · Core Models HLM<br/>Modèles spécialisés<br/>exécutés sur votre serveur"]
  Models --> Intel["3 · Core Intelligence HLM<br/>Le savoir-faire métier<br/>(méthodes · modèles · connaissances)"]
  Intel --> Action["Réponse préparée,<br/>synthèse ou courrier<br/>(relecture humaine obligatoire)"]
```

| Commun                                               | Ce que c’est                                                                                                                                                                                         | À qui cela sert d’abord                                                      |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **[Core Data HLM](/core-data-hlm/)**                 | Un standard ouvert de sept tables nommées en français explicite, compréhensibles sans dictionnaire caché, plus l’outil qui transforme un export de progiciel en données conformes                    | À votre direction informatique, et à tout éditeur qui voudrait s’y conformer |
| **[Core Models HLM](/core-models-hlm/)**             | Des modèles d’intelligence artificielle compacts et spécialisés, qui qualifient un message ou contrôlent une attestation sur le processeur de votre serveur, sans carte graphique ni appel extérieur | À votre direction informatique, pour la maîtrise des coûts et des flux       |
| **[Core Intelligence HLM](/core-intelligence-hlm/)** | Les méthodes d’instruction, les modèles de courriers, les paramétrages de départ et un fonds de connaissances réglementaires partagé                                                                 | À vos équipes métier et à l’administrateur fonctionnel de l’outil            |

## Ce que vous pouvez en faire sans adopter PIERRE

Un export conforme à Core Data HLM s’exploite librement dans n’importe quel environnement : un tableur, un entrepôt de données, un outil de pilotage, ou un assistant du commerce. Les trois communs sont publiés sous licence Creative Commons BY 4.0 pour les taxonomies et la documentation, et sous licence Apache 2.0 pour le schéma déclaratif et l’outillage — des licences qui n’imposent aucune contrepartie commerciale, contrairement à [celle de l’application elle-même](/comprendre/licence/).

Autrement dit, un bailleur peut adopter le langage commun sans adopter le logiciel, et un éditeur peut s’y conformer sans rien demander à personne. C’est la condition pour que ce soit un commun et non un produit d’appel.

## Contribuer

Une idée, une correction, une règle métier mal modélisée, une requête d’extraction qui a marché chez vous : [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org). Core Intelligence HLM est née en octobre 2026 des échanges avec Grand Dijon Habitat ; elle reste en alpha et évolue à chaque retour de terrain.
