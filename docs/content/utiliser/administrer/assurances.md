---
title: 'Régler les assurances'
description: 'Arrêter la fenêtre d’échéance, le parcours de relance, le degré d’autonomie du contrôle des attestations, et les messages ou courriers envoyés aux locataires.'
audience: metier
sidebar:
  order: 5
  label: 'Régler les assurances'
---

Cet écran écrit la politique de renouvellement des attestations d’assurance habitation. La fenêtre d’échéance décide quels baux apparaissent. Le parcours décide quand et par quel canal un locataire est relancé. Le mode d’autonomie enregistre jusqu’où votre organisme entend laisser aller le contrôle automatique. L’usage quotidien est décrit dans [Assurances](/utiliser/assurances/).

Ces réglages engagent votre organisme vis-à-vis des locataires : un courrier de mise en demeure n’est pas un simple rappel. Ils s’arrêtent avec la gestion locative, pas seul devant un écran.

## À quoi ça sert

| Onglet           | Ce que vous y décidez                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `Configuration`  | Activation du module, fenêtre d’échéance, mode d’autonomie, séquence de relances, gestes, étiquettes et décisions après validation ou rejet |
| `Prompt système` | La méthode que suit l’assistant sur un dossier d’assurance                                                                                  |
| `Messages`       | Les modèles de courriel et de message enrichi                                                                                               |
| `Documents`      | Les modèles Word des étapes courrier et recommandé                                                                                          |
| Consignes        | Ton et règles d’arbitrage propres à votre organisme, facultatives                                                                           |

Le module fonctionne avec des valeurs par défaut : fenêtre de quarante jours, mode assisté, six étapes de relance, du premier courriel jusqu’au recommandé.

## La fenêtre et l’autonomie

**La fenêtre d’échéance** est le nombre de jours avant l’échéance à partir duquel un bail entre dans le suivi. Trop courte, les premières relances partent tard. Trop longue, le tableau se remplit de dossiers encore lointains.

**Le mode d’autonomie** est enregistré dans la configuration : assisté, validation automatique, ou autonomie complète. Il dit l’intention de votre organisme. Sur l’écran, une attestation validée par le contrôle local apparaît comme renouvelée automatiquement ; un écart attend un gestionnaire. Le contrôle lui-même reste local : aucune pièce n’est envoyée à un service tiers. Son fonctionnement est documenté dans [les modèles spécialisés](/core-models-hlm/pepin/). Un soupçon de pièce falsifiée ou un écart d’identité reste un sujet d’arbitrage humain.

## Le parcours de relance

Chaque étape a un canal — courriel, message enrichi, courrier, recommandé — et un décalage en jours par rapport à l’échéance. Un décalage négatif part avant l’échéance ; un décalage positif, après.

Les étapes de courriel et de message enrichi s’appuient sur un modèle de l’onglet `Messages`. Les étapes de courrier et de recommandé s’appuient sur un modèle Word déposé dans `Documents`. PIERRE prépare alors le document ; l’envoi postal reste un acte de votre organisme.

Après une validation ou un rejet, vous décidez si un message part, si une tâche est créée, et si un rejet reprend un parcours mis en pause.

> [!WARNING]
> **Une étape de recommandé n’est pas une relance ordinaire.** Vérifiez le délai, le modèle et le motif avant d’ouvrir le module aux équipes.

## Les messages et les courriers

Les modèles de messages se vérifient et se testent comme dans les autres modules. Les modèles Word suivent les mêmes contraintes de fabrication que les courriers d’impayés : pas de macros, polices incorporées, poids limité. Le catalogue des champs figure dans la [référence technique des paramétrages](/core-intelligence-hlm/ressources/parametrages/).

## Bien faire

**Alignez la première relance sur votre pratique réelle.** Si vos équipes appellent avant d’écrire, le parcours doit le permettre, pas le contredire.

**Gardez le mode assisté tant que les premières attestations n’ont pas été relues.** C’est le seul moyen de voir comment le contrôle se comporte sur vos pièces.

**Testez le recommandé comme un acte juridique**, pas comme un courriel de plus.

**Prévenez les équipes avant de changer un délai.** Un locataire déjà relancé ne doit pas recevoir deux fois la même étape sous un autre nom.

## Si quelque chose ne va pas

| Ce que vous constatez                         | Cause                                                              | Ce que vous faites                              |
| --------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------- |
| La configuration est refusée                  | Fenêtre hors bornes, étape incomplète, ou mode d’autonomie inconnu | Corrigez le champ signalé                       |
| Aucun bail n’apparaît                         | Fenêtre trop courte, ou baux sans échéance livrée                  | Élargissez la fenêtre, ou vérifiez la livraison |
| Une étape courrier ne produit pas de document | Modèle Word manquant ou refusé                                     | Déposez un modèle conforme dans `Documents`     |
| L’envoi de courriel est refusé                | Aucune adresse d’expédition                                        | Renseignez-la, sur un domaine autorisé          |
| Un rejet ne relance pas                       | La notification n’a pas été cochée, ou aucun modèle n’est associé  | Vérifiez la décision paramétrée et le modèle    |

## Qui peut y accéder

Les seuls comptes disposant du statut administrateur. L’usage quotidien se fait dans [Assurances](/utiliser/assurances/).
