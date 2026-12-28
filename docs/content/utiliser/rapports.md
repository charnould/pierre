---
title: 'Rapports'
description: 'Faire produire à PIERRE un contrôle ou un rapport périodique, et écrire des instructions qui donnent un résultat exploitable.'
audience: metier
sidebar:
  order: 9
  label: 'Rapports'
---

Un rapport est une **routine** : un nom, une fréquence, des collègues à prévenir, et un travail que PIERRE recommence tout seul. Il produit un rapport d’analyse — points d’attention, revue de dossiers, indicateurs — qui arrive en notification.

C’est le seul endroit de PIERRE où l’assistant travaille **sans personne devant l’écran**. Il n’envoie jamais rien à un locataire dans ce cadre : il produit des analyses et des notifications internes.

## À quoi ça sert

Remplacer les contrôles que quelqu’un fait à la main chaque lundi, et qu’il finit par oublier. Les usages les plus utiles sont ceux qui regardent une situation plutôt que ceux qui comptent : « quels dossiers ont bougé dans le mauvais sens cette semaine » vaut mieux que « combien de réclamations ont été créées ».

## Lire l’écran

L’en-tête affiche le nombre de rapports, une recherche et le bouton `Créer un rapport`. Le tri propose la dernière génération, la prochaine exécution, le propriétaire ou le nom.

Chaque ligne montre le nom, la description, les personnes prévenues, le résultat de la dernière exécution, la prochaine échéance et son historique. Vous pouvez épingler une ligne pour la garder sous les yeux.

## Faire

`Créer un rapport` ouvre le formulaire. Un clic sur une ligne dont vous êtes propriétaire l’ouvre en modification.

| Champ                | Rôle                                                                      |
| -------------------- | ------------------------------------------------------------------------- |
| `Nom`                | Visible dans la liste et dans les notifications                           |
| `Description`        | Résumé, dans la liste seulement                                           |
| `Fréquence`          | Quotidienne, hebdomadaire, mensuelle ou annuelle, avec le jour et l’heure |
| `Collaborateurs`     | Les personnes notifiées à chaque exécution                                |
| `Rapports conservés` | Combien d’éditions passées garder                                         |
| `Instructions`       | **Ce que PIERRE doit produire**                                           |

### Écrire les instructions

C’est le seul champ qui détermine réellement ce que fait le rapport, et le plus souvent mal rempli. Une instruction trop courte — « analyse des impayés » — donne un texte vague et différent chaque semaine. Une bonne instruction dit **ce qu’il faut regarder, selon quel critère, et sous quelle forme**.

Un exemple qui fonctionne :

> Passe en revue les dossiers d’impayés dont la dette a augmenté de plus de 15 % depuis le rapport précédent.
>
> Pour chacun, indique en une ligne : le numéro de dossier, le montant de la dette, son équivalent en mois de loyer, la phase actuelle et la date du dernier contact.
>
> Classe-les par montant décroissant. Présente le tout sous forme de tableau, précédé de deux phrases de synthèse. Signale séparément les dossiers où aucun contact n’a eu lieu depuis plus de soixante jours.

Quatre principes s’en dégagent. **Donnez un critère chiffré** plutôt qu’un adjectif, sans quoi l’assistant choisira le sien. **Listez les informations attendues**, dans l’ordre. **Dites la forme** : tableau, liste, synthèse en tête. Et **demandez ce qui doit ressortir en priorité**, car un rapport où tout se vaut ne se lit pas.

Une instruction stable vaut mieux qu’une instruction réécrite chaque mois : c’est la stabilité qui rend deux rapports comparables.

### Ce que le rapport a le droit de lire

À chaque exécution, PIERRE assemble vos instructions avec les données et documents que votre organisme a affectés au profil de génération de rapports dans [Donner ses sources](/utiliser/administrer/encyclopedie/). Un rapport ne voit donc que ce périmètre, et ses droits sont revérifiés à chaque exécution contre ceux de son propriétaire : si votre compte est supprimé, vos rapports s’arrêtent proprement.

### Les actions du propriétaire

| Bouton                      | Effet                                                      |
| --------------------------- | ---------------------------------------------------------- |
| `Programmer le rapport`     | Crée la routine                                            |
| `Sauvegarder`               | Enregistre les modifications                               |
| `Lancer maintenant`         | Exécute immédiatement ; le résultat arrive en notification |
| `Désactiver` et `Réactiver` | Met en pause ou reprend le calendrier                      |
| `Supprimer`                 | Après confirmation                                         |

## Bien faire

**Lancez une fois à la main après création.** C’est le seul moyen de voir ce que donnent vos instructions sans attendre lundi matin. Relisez le rapport, ajustez, relancez.

**Nommez par l’usage, pas par la technique.** « Points chauds avant astreinte » se comprend dans six mois ; « AUTO_17 » non.

**Prévenez les bonnes personnes, pas tout le service.** Chaque exécution notifie toute la liste, et un rapport qui n’intéresse personne finit par être ignoré par ceux qu’il concerne.

**Surveillez la fréquence.** Un rapport quotidien sur un large périmètre consomme bien davantage qu’un hebdomadaire, et c’est le moyen le plus simple de faire grimper le budget d’intelligence artificielle sans s’en apercevoir. Votre administrateur le verra dans [Suivre la consommation](/utiliser/administrer/statistiques/).

## Si quelque chose ne va pas

| Ce que vous constatez                                | Cause                                                               | Ce que vous faites                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `Création impossible` ou `Enregistrement impossible` | Nom ou fréquence incomplets                                         | Complétez les deux champs                                                |
| `Modification non autorisée`                         | Vous n’êtes pas propriétaire de cette routine                       | Demandez au propriétaire, ou créez la vôtre                              |
| Statut `En échec`                                    | Une source est indisponible, ou les instructions sont irréalisables | `Lancer maintenant`, puis lisez le message d’erreur dans la notification |
| Personne n’a reçu le rapport                         | La liste des collègues prévenus est vide                            | Complétez-la et relancez                                                 |
| Le rapport est vague ou change à chaque fois         | Instructions trop générales                                         | Ajoutez un critère chiffré et la forme attendue                          |

## Qui peut y accéder

Les collaborateurs dont le compte inclut le module `Rapports`. **Seul le propriétaire** peut modifier, lancer, désactiver ou supprimer un rapport ; les autres voient la ligne et peuvent ouvrir les rapports déjà produits.
