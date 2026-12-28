---
title: 'Relocation'
description: 'Suivre une rotation du préavis à la prochaine entrée, lire la vacance et les travaux, et faire avancer le logement sans perdre le fil entre gestion locative et remise en état.'
audience: metier
sidebar:
  order: 5
  label: 'Relocation'
---

`Relocation` rassemble les logements en rotation : un départ annoncé ou déjà réalisé, la remise en état, puis la prochaine entrée. Vous y lisez où en est le lot, contactez le sortant, un candidat ou l’entrant, et laissez une trace au dossier.

Les rotations se calculent à partir du patrimoine et des baux que votre direction informatique livre depuis le progiciel de gestion. Les candidatures et les bons de travaux de relocation s’y ajoutent lorsqu’ils ont été livrés. Les règles de dates, d’étapes et de messages se règlent dans [Régler la relocation](/utiliser/administrer/relocation/).

## À quoi ça sert

Coordonner, sur un même logement, ce que la gestion locative et la remise en état savent chacune de leur côté : qui part, quels travaux retiennent le lot, qui candidate, et si la date d’entrée tient encore.

**Ce n’est pas le module d’attribution.** L’instruction des candidatures et les séances de commission restent, pour l’instant, hors de cet écran. Ici, vous suivez la rotation jusqu’à la signature du bail et l’entrée.

Deux processus avancent en parallèle. Le départ et les travaux n’attendent pas toujours la commercialisation, et une candidature peut aboutir alors que le logement n’est pas encore disponible. L’écran les montre ensemble pour que le conflit se voie.

## Lire l’écran

Les lots sont rangés dans des **paniers**. Par défaut, un seul panier s’appelle `En cours`. Si votre organisme en a déclaré d’autres, ils apparaissent en onglets, avec le nombre de lots. La barre supérieure porte le compte, le total de perte de vacance lorsqu’il y en a, `Actualiser`, et dès qu’un lot est coché `Désélectionner` et les actions de lot.

Sur le tableau : `Colonnes`, `Effacer les filtres`, `Effacer les tris`. Les colonnes affichées d’abord sont la commune, le bâtiment, le nombre de pièces, le locataire sortant, le statut, `vac/j`, `vac/e`, les travaux et la commercialisation.

| Ce que vous voyez                             | Ce que ça veut dire                                                                                         |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `vac/j`                                       | Nombre de jours de vacance, positif une fois le logement vacant, négatif tant que le départ n’a pas eu lieu |
| `vac/e`                                       | Perte de vacance estimée, en euros                                                                          |
| `Vacant`, `Préavis en cours`, `Bail signé`    | Statut de la rotation                                                                                       |
| `Aucun lot dans ce panier.`                   | Le panier existe, mais aucun lot n’y figure                                                                 |
| `Aucun lot ne correspond aux filtres actifs.` | Des lots existent, vos filtres sont trop étroits                                                            |
| `Données Core Data HLM manquantes`            | Le patrimoine ou les baux n’ont pas encore été livrés                                                       |

Cliquez une ligne pour ouvrir le dossier. La pastille de notification non lue se lit dans la marge de la case à cocher.

## Lire un dossier

Le panneau s’ouvre sur l’identifiant du lot. À gauche, le **contexte** : `vac/j`, `vac/e`, commune, locataire sortant, bail, coordonnées, référent, panier, statut et étiquettes.

Deux rubriques suivent.

**Technique** liste les bons de travaux de relocation, les jalons de départ — visite-conseil et état des lieux de sortie — le montant des travaux, et la **disponibilité du logement**. Cette date est en principe la plus tardive des fins de travaux prévues. Un gestionnaire peut la corriger : la date calculée apparaît alors barrée. Si la disponibilité tombe après l’entrée prévue, l’écran le signale.

**Commercialisation** liste les candidatures, les jalons d’inscription et de séance de commission, et la signature du bail lorsqu’elle a eu lieu.

À droite, l’**historique** mélange vos notes, les tâches, les messages et les événements du logement.

## Faire

| Action                                                | Usage                                                                       |
| ----------------------------------------------------- | --------------------------------------------------------------------------- |
| `Ajouter une note`                                    | Note interne ; tapez `@` pour mentionner un collègue                        |
| `Créer une tâche`                                     | Choisir un geste métier, un destinataire, une échéance et une note          |
| `Consigner une action réalisée`                       | Enregistrer ce qui a déjà été fait hors de l’outil                          |
| `Enregistrer une date` ou `Modifier la disponibilité` | Saisir une date que PIERRE pilote, ou corriger la disponibilité du logement |
| `Contacter`                                           | Envoyer un modèle au sortant, à un candidat ou à l’entrant                  |
| `Changer de panier`                                   | Déplacer le lot, avec une note, lorsque plusieurs paniers existent          |
| `Importer un email`                                   | Rattacher un échange reçu ailleurs                                          |
| `Changer les tags`                                    | Qualifier la rotation : prioritaire, sinistre, logement encombré…           |
| `Affecter à un référent`                              | Désigner qui suit le lot                                                    |

### Contacter

Le menu propose les modèles que votre organisme a paramétrés. Selon le modèle, le destinataire est le locataire sortant, un candidat ou le locataire entrant. S’il y a plusieurs candidats, vous choisissez lequel avant l’envoi.

Un message enrichi ou un SMS part depuis PIERRE. Un courriel peut partir depuis PIERRE lorsque le canal est branché.

### Traiter plusieurs lots à la fois

La sélection permet de changer de panier, d’ajouter ou retirer une étiquette, ou de **demander à l’assistant de préparer quelque chose pour chaque lot** : une proposition de message, une synthèse de rotation, ou une autre analyse selon les méthodes paramétrées. L’assistant traite les lots l’un après l’autre, **n’envoie rien**, et dépose chaque résultat dans l’historique du lot concerné.

## Bien faire

**Lisez `vac/j` et la disponibilité avant de promettre une date.** Un bail signé ne rend pas le logement disponible si les travaux finissent après l’entrée.

**Traitez le départ et la commercialisation comme deux fils, pas comme une file.** Une visite-conseil en retard n’empêche pas d’instruire une candidature ; elle empêche de remettre les clés.

**Corrigez la disponibilité seulement lorsque le calcul des travaux ne dit plus la réalité.** La date barrée rappelle alors d’où l’on vient.

**Laissez une trace avant de changer de panier.** La note explique au collègue suivant pourquoi le lot bouge.

**Actualisez après une nouvelle livraison.** Le tableau ne se met pas à jour continuellement.

## Si quelque chose ne va pas

| Ce que vous constatez                                           | Cause                                                                           | Ce que vous faites                                                                                                  |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `Données Core Data HLM manquantes`                              | Le patrimoine ou les baux n’ont pas été livrés                                  | Demandez à votre administrateur de déposer la livraison ([Donner ses sources](/utiliser/administrer/encyclopedie/)) |
| Aucun bon de travaux alors que le logement se remet en état     | Les prestations n’ont pas été livrées, ou leur contexte n’est pas la relocation | Signalez-le à qui prépare l’export                                                                                  |
| Aucune candidature alors qu’un candidat visite                  | Les candidatures n’ont pas été livrées                                          | Même geste                                                                                                          |
| `Coordonnée du destinataire indisponible`                       | Téléphone ou courriel absent                                                    | Changez de canal. La coordonnée se corrige dans le progiciel, pas ici                                               |
| `Impossible d’envoyer le message`                               | Le canal est indisponible                                                       | Réessayez, puis passez par un autre canal                                                                           |
| La disponibilité reste théorique alors que le chantier a glissé | La date n’a pas été corrigée                                                    | `Modifier la disponibilité`, avec une note                                                                          |

## Qui peut y accéder

Les collaborateurs dont le compte inclut le module `Relocation`.
