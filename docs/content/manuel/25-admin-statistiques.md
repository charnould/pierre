---
title: 'Administration · Statistiques'
description: "Suivre l'activité locale par brique produit, la consommation IA en euros et en jetons, et inspecter le journal détaillé des traitements."
sidebar:
  order: 25
  label: 'Admin · Statistiques'
---

L’écran `Statistiques` rassemble sur une seule page l’**activité de votre instance**, la **consommation du modèle de langage** (en euros et en jetons) et le **journal détaillé des traitements IA** pour diagnostiquer une réponse anormale.

Cette page décrit uniquement l’écran `Administration → Statistiques`. La relecture et la qualification des échanges se font dans [Administration · Conversations](/manuel/24-admin-conversations/).

## Qui peut y accéder

Seuls les comptes **administrateur** voient `Administration → Statistiques`.

## Piloter la période

Un unique sélecteur de période en haut à droite (`7 jours`, `30 jours`, `Mois en cours`, `Année en cours`) filtre simultanément les trois cartes de la page : `Activité`, `Consommation IA` et `Journal des traitements IA`.

## Carte 1 · Activité

La carte `Activité` exploite les compteurs locaux de la table `telemetry` (voir [Télémétrie](/installation/exploiter/telemetrie/)) :

- **Trois indicateurs** : `Actions sur la période`, `Aujourd’hui` et `Briques utilisées` ;
- **`Activité quotidienne`** : évolution jour par jour du nombre d’actions enregistrées ;
- **`Activité par brique`** : classement horizontal par code `famille.brique` (`ia.discussion`, `canal.rcs`, `modele.carl`, `donnees.otto_entrant`…).

## Carte 2 · Consommation IA

Un **jeton** est l’unité de consommation du modèle de langage. Plus une réponse demande de lecture, de raisonnement ou d’actions, plus elle consomme de jetons. Les montants en **euros** sont convertis à partir des coûts remontés par le fournisseur.

Cet écran additionne les traitements des **quatre usages IA** :

- `Conversations` : les échanges avec un assistant ;
- `Générations` : les textes produits depuis les métiers (synthèse, proposition de réponse…) ;
- `Mentions` : les interventions déclenchées par `@pierre` sur une activité ;
- `Automatisations` : les rapports lancés automatiquement.

Quatre indicateurs synthétisent les coûts et volumes :

1. `Ce mois` : coût en euros et jetons consommés depuis le début du mois ;
2. `Estimation fin du mois` : projection linéaire (règle de trois) en euros et en jetons sur le rythme observé ;
3. `Estimation fin de l’année` : projection jusqu’au 31 décembre en euros et en jetons ;
4. `Coût / 1 M jetons` : coût moyen par million de jetons sur la période sélectionnée.

`Non mesuré` signifie qu’aucun traitement de la période n’a encore remonté de mesure (ce n’est pas un zéro). Les deux graphiques (`Consommation quotidienne` et `Consommation par usage`) affichent les jetons et le coût en euros au survol.

## Carte 3 · Journal des traitements IA

Le `Journal des traitements IA` liste, du plus récent au plus ancien : date, usage, modèle, niveau de réflexion, état (`Réussi`, `Échec`, `Interrompu`, `Délai dépassé`), jetons, coût en euros, nombre d’actions et durée.

`Consulter` affiche le détail complet :

- `Modèle effectif` : modèle réellement annoncé par le prestataire (utile en cas de fallback côté fournisseur) ;
- `Coût estimé` et `Coût fournisseur` convertis en euros ;
- `Récupérations automatiques` : tentatives de retry ou compaction de contexte ;
- `Raisonnement du modèle` et `Actions de l’assistant` (durée, statut, entrées et sorties de chaque outil).

> [!NOTE]
> **Confidentialité du journal** — Ces détails peuvent contenir des données métier. Ils restent strictement sur le serveur SQLite de l’organisme et ne sont visibles que des administrateurs.

## Bonnes pratiques

- Surveillez d’abord `Activité par brique` pour voir quels modules et canaux sont réellement adoptés par les équipes.
- Suivez `Estimation fin du mois` et `Coût / 1 M jetons` pour anticiper votre budget IA ou comparer deux modèles.
- Lorsqu’une conversation est marquée `Action requise`, ouvrez le traitement correspondant dans le journal pour diagnostiquer le raisonnement et les appels d’outils.

## Si quelque chose ne va pas

| Situation                             | Que faire                                                                                |
| ------------------------------------- | ---------------------------------------------------------------------------------------- |
| `Non mesuré` sur une estimation       | Attendez qu’au moins un traitement aboutisse avec une consommation remontée.             |
| `Statistiques indisponibles`          | Cliquez sur `Réessayer`.                                                                 |
| Traitement `Échec` ou `Délai dépassé` | Inspectez `Raisonnement du modèle` et `Actions de l’assistant` pour identifier la cause. |
