---
title: 'Base de connaissances HLM partagée'
description: 'Quatre fonds documentaires communs activables en un clic (community_knowledge: true) pour équiper un agent conversationnel sur les fondamentaux du logement social.'
audience: metier
sidebar:
  order: 3
  label: 'Base de connaissances'
---

La base de connaissances partagée ([dossier `knowledge` sur GitHub](https://github.com/charnould/pierre/tree/master/docs/public/core-intelligence-hlm/knowledge)) permet à un agent conversationnel de répondre avec justesse aux questions récurrentes de premier niveau des locataires, candidats et nouveaux collaborateurs — sans que chaque bailleur ait à rédiger seul les mêmes fiches réglementaires.

## Les quatre fonds inclus

| Fonds                                   | Exemples de sujets couverts                                                                                                                                                | Utilité terrain                                                                    |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Connaissances générales HLM**         | Charges locatives récupérables, réparations locatives (décret 87-712), préavis, dépôt de garantie, SLS/RLS, assurance habitation, troubles de voisinage, aides au logement | Réponses fiables et pédagogiques aux questions quotidiennes des locataires         |
| **Spécificités locales**                | Structures d’accompagnement social, FSL, hébergement d’urgence, dispositifs départementaux                                                                                 | Orientation utile des locataires en difficulté vers les bons interlocuteurs locaux |
| **Organismes HLM**                      | Fiches publiques d’organismes et coordonnées publiques d’agences                                                                                                           | Orientation rapide des demandeurs et partenaires                                   |
| **Wikipédia (repères institutionnels)** | Histoire et cadre réglementaire du mouvement HLM (sous licence CC BY-SA 4.0)                                                                                               | Contexte institutionnel et vocabulaire du secteur                                  |

## Comment l’activer et la combiner avec vos propres documents

1. **Activation par profil** : dans `Administration → Agents conversationnels`, réglez `community_knowledge: true` sur les agents concernés (par exemple votre chatbot public locataires).
2. **Priorité à vos procédures internes** : ajoutez vos propres notes Word/Markdown (horaires d’agence, numéros d’astreinte, règlement intérieur, accords collectifs) dans `Administration → Encyclopédie` et affectez-les au même profil. L’assistant combine alors automatiquement le socle réglementaire commun et vos règles locales.
3. **Zéro donnée personnelle** : ce fonds ne contient que des informations publiques et génériques, indexées localement dans la table FTS5 `documents` de votre serveur.

## Enrichir ce bien commun

Vous repérez une fiche manquante, une imprécision ou une mise à jour réglementaire utile à l’ensemble du mouvement HLM ? Écrivez à [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org) ou ouvrez une [issue sur GitHub](https://github.com/charnould/pierre/issues). Chaque contribution bénéficie immédiatement à tous les bailleurs sociaux utilisant PIERRE.
