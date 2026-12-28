---
title: 'Régler la relocation'
description: 'Décider quelles dates de rotation PIERRE peut saisir, quels paniers, gestes et messages les équipes utilisent, et quelles consignes l’assistant suit.'
audience: metier
sidebar:
  order: 4
  label: 'Régler la relocation'
---

Cet écran dit à PIERRE comment votre organisme suit une rotation. Il ne remplace pas le travail quotidien, décrit dans [Relocation](/utiliser/relocation/). Il fixe ce que les équipes voient et peuvent faire : d’où viennent les dates, comment les lots se rangent, quels gestes se consignent, et quels messages partent vers le sortant, un candidat ou l’entrant.

Le module fonctionne dès que le patrimoine et les baux sont livrés. Les valeurs par défaut suffisent pour ouvrir l’écran ; vous les ajustez ensuite.

## À quoi ça sert

Quatre décisions, selon les onglets de l’écran d’administration `Relocation`.

| Onglet           | Ce que vous y décidez                                                               |
| ---------------- | ----------------------------------------------------------------------------------- |
| `Configuration`  | Sources des dates, paniers, gestes consignables, étiquettes et adresse d’expédition |
| `Prompt système` | La méthode que suit l’assistant lorsqu’il instruit une rotation                     |
| `Messages`       | Les modèles adressés au locataire sortant, à un candidat ou au locataire entrant    |
| Consignes        | Ton et règles métier propres à votre organisme, facultatives                        |

## Les dates : progiciel ou PIERRE

Chaque date de parcours — visite-conseil, état des lieux de sortie, signature, état des lieux d’entrée — peut venir du progiciel ou être saisie dans PIERRE.

- **Progiciel** : la date livrée fait foi. Les équipes la lisent, elles ne la réécrivent pas ici.
- **PIERRE** : le gestionnaire enregistre la date depuis le dossier. C’est le bon choix lorsque le progiciel ne porte pas encore ce jalon, ou que le suivi opérationnel se fait dans PIERRE.

La disponibilité du logement reste calculée à partir des fins de travaux prévues, et peut toujours être corrigée à la main.

## Les paniers, les gestes et les étiquettes

Sans panier déclaré, tous les lots vivent dans `En cours`. Ajoutez des paniers seulement si votre organisation du travail l’exige : un panier de plus est une file de plus à tenir.

Les **gestes consignables** alimentent les tâches et les actions réalisées : planifier une visite-conseil, relancer un prestataire, inscrire en commission, préparer une signature. Les **étiquettes** qualifient la rotation — prioritaire, sinistre, attente de diagnostic, litige avec le sortant, logement encombré.

> [!WARNING]
> **Renommer un panier, un geste ou une étiquette ne réécrit pas le passé.** Le libellé est recopié dans l’historique au moment où il est appliqué. Fixez les libellés avant d’ouvrir le module aux équipes.

L’**adresse d’expédition** sert aux courriels du module. Sans elle, l’envoi de courriel est refusé.

## Les messages

Les modèles se collent dans l’onglet `Messages`. Chacun déclare à qui il s’adresse — sortant, candidat ou entrant —, son libellé, son objet et son corps. `Vérifier` signale les champs manquants. `Tester` envoie un exemplaire réel à l’administrateur connecté.

## Bien faire

**Décidez d’abord quelles dates restent dans le progiciel.** Un jalon saisi des deux côtés divergera, et les équipes ne sauront plus lequel croire.

**N’ouvrez pas dix paniers pour imiter l’ancien outil.** Un panier utile correspond à une responsabilité ou à une attente réelle.

**Testez chaque modèle sur un téléphone**, pas seulement à l’écran.

**Relisez les consignes de l’assistant** après les premières rotations réelles : c’est là que les écarts de vocabulaire apparaissent.

## Si quelque chose ne va pas

| Ce que vous constatez                     | Cause                                              | Ce que vous faites                                      |
| ----------------------------------------- | -------------------------------------------------- | ------------------------------------------------------- |
| La configuration est refusée              | Libellé vide, doublon, ou date inconnue            | Corrigez le champ signalé                               |
| Une date ne se saisit pas dans le dossier | Elle est encore déclarée comme venant du progiciel | Passez-la en source PIERRE si c’est bien le suivi voulu |
| L’envoi de courriel est refusé            | Aucune adresse d’expédition                        | Renseignez-la, sur un domaine autorisé                  |
| Un modèle n’apparaît pas dans `Contacter` | Destinataire ou format incorrect                   | Vérifiez le modèle, puis enregistrez à nouveau          |

## Qui peut y accéder

Les seuls comptes disposant du statut administrateur. L’usage quotidien se fait dans [Relocation](/utiliser/relocation/).
