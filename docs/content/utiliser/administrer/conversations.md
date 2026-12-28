---
title: 'Relire les conversations'
description: 'Contrôler ce que les assistants répondent réellement aux équipes et aux locataires, et transformer chaque réponse insuffisante en correction des sources ou des instructions.'
audience: metier
sidebar:
  order: 7
  label: 'Relire les conversations'
---

C’est ici que la qualité de PIERRE se construit. Un assistant mal nourri produit des réponses plausibles et fausses, ce qui est plus dangereux qu’un assistant muet. L’écran `Conversations` vous permet de relire ce qui a réellement été demandé et répondu, puis de corriger la cause plutôt que le symptôme.

## À quoi ça sert

Trois choses : retrouver les questions posées aux assistants, juger si la réponse était utile, exacte et claire, et laisser une trace exploitable par la personne qui ira compléter les sources ou ajuster les instructions.

Ce n’est pas un écran de surveillance des collaborateurs. Ce que vous jugez, c’est la réponse de l’assistant, pas la question de votre collègue.

> [!IMPORTANT]
> **Vous allez lire des échanges de locataires.** Si votre organisme a ouvert un assistant au public, cet écran contient des conversations dans lesquelles des locataires ont pu évoquer leur logement, leur dette ou leur situation familiale. Trois conséquences : l’information des personnes sur l’existence de ce dispositif et sa durée de conservation relèvent de votre délégué à la protection des données ; l’accès à cet écran doit rester limité aux seules personnes qui en ont l’usage ; et **ne recopiez jamais dans un commentaire une donnée personnelle figurant dans l’échange** — décrivez le problème, pas le dossier.

## Lire l’écran

Chaque ligne montre la première question posée, la personne — ou `Public` pour un locataire anonyme —, l’assistant sollicité, la dernière activité, l’état de revue et la note attribuée.

La recherche porte sur le texte des messages et l’adresse de la personne. Trois filtres permettent de trier par état de revue, par origine publique ou interne, et par assistant.

Un clic ouvre le fil complet et son contexte. La consommation du modèle et le détail des outils utilisés se consultent dans [Suivre la consommation](/utiliser/administrer/statistiques/).

## Faire

### 1. Choisir un état

- `Revue` — lu, aucune suite nécessaire.
- `Action requise` — une connaissance est à compléter, une instruction à ajuster, ou un comportement à corriger.
- `Résolue` — la correction demandée a été appliquée.

### 2. Noter et catégoriser

Attribuez une appréciation de 1 à 5, ou laissez sans note, puis cochez les anomalies constatées : lacune de connaissance, réponse incorrecte, incomplète, hors sujet, manque de clarté, instruction ambiguë, échec technique.

Cette catégorisation n’est pas décorative : c’est elle qui vous dira, au bout de trente conversations, si votre problème vient des sources déposées ou de la façon dont les assistants sont réglés.

### 3. Commenter, puis enregistrer

Écrivez un commentaire pour quelqu’un qui n’a pas lu l’échange : ce qui manque, et où le corriger. Les commentaires s’empilent dans l’ordre chronologique.

## Que faire d’une pile d’« action requise »

C’est la question que pose tout administrateur au bout de deux semaines. La réponse tient à la catégorie que vous avez cochée.

| Anomalie dominante                                | Où est la cause                                                                                                      | Ce que vous corrigez                                                                                            |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Lacune de connaissance                            | L’information n’a jamais été déposée                                                                                 | Ajoutez le document manquant dans [Donner ses sources](/utiliser/administrer/encyclopedie/), en texte structuré |
| Réponse incorrecte alors que l’information existe | Le document existe mais il est illisible hors contexte : plaquette, tableau à cellules fusionnées, page web recopiée | Reprenez ce document, un sujet par document, titres explicites                                                  |
| Réponse hors sujet ou trop large                  | Le périmètre de l’assistant est mal délimité                                                                         | Resserrez ses instructions dans [Régler les assistants](/utiliser/administrer/agents/)                          |
| Manque de clarté, mauvais ton                     | Les instructions ne disent pas à qui l’assistant s’adresse                                                           | Précisez le public et le registre attendus dans ses instructions                                                |
| Échec technique                                   | Le dossier interrogé n’existe pas, ou une source est indisponible                                                    | Vérifiez la dernière livraison de données et la reconstruction des sources                                      |

Reprenez ensuite la conversation d’origine et passez-la en `Résolue`. C’est cette boucle — relire, classer, corriger à la source, clore — qui fait progresser l’outil ; relire sans corriger ne sert à rien.

## Bien faire

**Relisez beaucoup les premières semaines, puis par échantillon.** À l’ouverture d’un module, lisez tout. Une fois la qualité stabilisée, une dizaine de conversations par semaine suffisent à détecter une dérive.

**Corrigez la source, pas la conversation.** Une réponse insuffisante est le symptôme d’un document manquant ou mal rédigé. Reformuler la question ne résout rien pour le prochain collègue.

**Notez l’utilité réelle de la réponse, pas sa longueur.** Une réponse de trois lignes exacte vaut mieux qu’une page correcte et creuse.

**Traitez d’abord les réponses fausses, pas les maladroites.** Une réponse mal tournée fait perdre du temps ; une réponse fausse part chez un locataire.

## Si quelque chose ne va pas

| Message                                                   | Que faire                                                                                                                 |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `Cette revue a été modifiée par un autre administrateur.` | L’écran recharge la revue : relisez la dernière version, puis enregistrez de nouveau                                      |
| `Conversations indisponibles`                             | Cliquez sur `Réessayer` ; si le message persiste, vérifiez avec votre direction informatique que le serveur est joignable |

## Qui peut y accéder

Les seuls comptes disposant du statut administrateur. Compte tenu de ce que contiennent ces échanges, limitez ce statut aux personnes qui en ont réellement l’usage.
