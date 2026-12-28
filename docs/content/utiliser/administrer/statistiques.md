---
title: 'Suivre la consommation'
description: 'Savoir ce que coûte réellement l’intelligence artificielle, quels modules sont adoptés par les équipes, et diagnostiquer une réponse anormale.'
audience: metier
sidebar:
  order: 8
  label: 'Suivre la consommation'
---

Cet écran répond à trois questions qu’une direction finit toujours par poser : **combien ça coûte**, **qui s’en sert vraiment**, et **pourquoi cette réponse-là était bizarre**.

Un sélecteur de période en haut à droite — sept jours, trente jours, mois en cours, année en cours — filtre simultanément les trois parties de la page.

## Ce que coûte l’intelligence artificielle

**Un jeton est l’unité de consommation d’un modèle de langage.** Plus une réponse demande de lecture, de raisonnement ou d’actions, plus elle en consomme. Les montants en euros sont convertis à partir des coûts remontés par votre fournisseur : ce ne sont pas des estimations internes, mais ce qu’il vous facturera.

Quatre usages sont additionnés : les **conversations** avec un assistant, les **générations** déclenchées depuis les modules métier comme une synthèse ou une proposition de réponse, les **mentions** de l’assistant sur une activité, et les **rapports**.

Quatre indicateurs en découlent : le coût et le volume **depuis le début du mois**, une **projection de fin de mois** et une **projection de fin d’année** obtenues par règle de trois sur le rythme observé, et le **coût moyen par million de jetons** sur la période.

Ce dernier chiffre est le plus utile pour comparer deux modèles : il neutralise les écarts de volume et ne laisse que le prix réel de la qualité que vous avez choisie.

La mention `Non mesuré` ne veut pas dire zéro : elle signifie qu’aucun traitement de la période n’a encore remonté de mesure.

## Qui s’en sert vraiment

La partie consacrée à l’activité compte les actions enregistrées par votre instance, jour par jour, et les classe par **brique** — c’est-à-dire par fonction de l’application : la discussion, un canal de contact, une qualification automatique, une livraison de données entrante.

C’est l’indicateur d’adoption le plus honnête dont vous disposiez, à une nuance près : consulter un dossier dans [Dossiers](/utiliser/dossiers/) sans interroger l’assistant n’y compte pas. Un module ouvert à trente personnes et utilisé par deux ne se voit nulle part ailleurs.

## Diagnostiquer une réponse anormale

Le journal des traitements liste chaque sollicitation du modèle, de la plus récente à la plus ancienne : date, usage — avec le module concerné pour une génération, par exemple `Générations · Dossiers` —, modèle, niveau de réflexion, issue — réussie, en échec, interrompue ou expirée —, jetons, coût, nombre d’actions et durée.

`Consulter` ouvre le détail, qui explique le plus souvent l’anomalie :

- **le modèle réellement employé**, qui peut différer de celui que vous avez demandé lorsque votre fournisseur bascule de lui-même sur un autre ;
- **le coût estimé et le coût annoncé par le fournisseur** ;
- **les reprises automatiques** : les fois où PIERRE a dû réessayer, ou réduire le contexte transmis parce qu’il devenait trop volumineux — un indice fréquent de réponse tronquée ;
- **le raisonnement du modèle et la liste de ses actions**, avec pour chacune sa durée, son issue, ce qu’elle a reçu et ce qu’elle a renvoyé.

C’est ici que vous verrez, par exemple, qu’une réponse insuffisante venait d’une recherche documentaire restée vide plutôt que du modèle.

> [!IMPORTANT]
> **Ce journal contient des données métier.** Les entrées et sorties des actions peuvent inclure des éléments de dossiers réels. Elles restent sur le serveur de votre organisme et ne sont visibles que des administrateurs, mais traitez cet écran avec la même précaution que [la relecture des conversations](/utiliser/administrer/conversations/) : ne recopiez pas ces contenus ailleurs.

## Bien faire

**Regardez cet écran une fois par mois, pas une fois par an.** La projection de fin d’année est le seul moyen d’anticiper un dépassement avant qu’il ne soit constaté.

**Commencez par l’activité, pas par le coût.** Un coût qui augmente parce que les équipes adoptent l’outil est une bonne nouvelle ; un coût qui augmente sans que l’activité bouge signale un rapport mal réglé.

**Croisez avec les conversations.** Quand un échange est marqué comme demandant une action dans [Relire les conversations](/utiliser/administrer/conversations/), ouvrez le traitement correspondant ici : vous y verrez ce que l’assistant a réellement cherché.

**Comparez deux modèles sur le coût par million de jetons**, pas sur le coût mensuel, et sur une période d’activité comparable.

## Si quelque chose ne va pas

| Ce que vous constatez                 | Cause                                                        | Ce que vous faites                                                                        |
| ------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `Non mesuré` sur une estimation       | Aucun traitement n’a encore remonté de mesure sur la période | Attendez qu’au moins une sollicitation aboutisse                                          |
| `Statistiques indisponibles`          | Le serveur n’est pas joignable                               | Cliquez sur `Réessayer`                                                                   |
| Un traitement en échec ou expiré      | La sollicitation n’a pas abouti                              | Ouvrez son détail et lisez le raisonnement et les actions pour identifier l’étape fautive |
| Le coût grimpe sans hausse d’activité | Un rapport trop fréquent ou trop large                       | Vérifiez les routines dans [Rapports](/utiliser/rapports/)                                |

## Qui peut y accéder

Les seuls comptes disposant du statut administrateur.
