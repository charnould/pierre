---
title: 'Réclamations'
description: 'Tenir le fil d’une demande locataire du signalement à la réponse, et faire préparer cette réponse par l’assistant avant de la valider.'
audience: metier
sidebar:
  order: 3
  label: 'Réclamations'
---

`Réclamations` rassemble les demandes des locataires. Vous y ouvrez un dossier, lisez son contexte, laissez une trace, répondez et faites avancer le travail — sans jamais changer d’écran.

Les demandes proviennent des données que votre direction informatique livre depuis le progiciel de gestion ; PIERRE n’en invente aucune. Les notifications correspondantes apparaissent sur votre [accueil](/utiliser/accueil/).

## À quoi ça sert

Tenir le fil d’une réclamation dans un seul endroit : qui est concerné, ce qui a déjà été dit, ce qui reste à faire, et la réponse effectivement envoyée.

**La qualification est automatique.** Le motif, le domaine, le degré d’urgence et le ton du message sont déduits du texte du locataire par un modèle qui s’exécute sur votre serveur, sans que vous ayez à les saisir. Cette qualification est une proposition : vous pouvez la corriger, et c’est même souhaitable quand elle se trompe. Son fonctionnement est documenté dans [les modèles spécialisés](/core-models-hlm/carl/).

## Lire l’écran

Les demandes sont rangées dans des **paniers** définis par votre organisme, empilés à l’écran. Un panier rempli affiche son nom et le compte, par exemple `1–150 sur 420` ; un panier vide tient sur une ligne. La barre supérieure porte `Actualiser`, et dès qu’une demande est cochée elle propose `Désélectionner` et `Agir sur N réclamations`. La sélection est conservée d’un panier à l’autre.

Sur chaque panier : `Colonnes` pour afficher ou masquer, `Effacer les filtres`, et la pagination. Le bouton à côté d’un nom de colonne trie l’ensemble du panier, pas seulement la page affichée. Vous pouvez déplacer et redimensionner les colonnes : l’ordre et les largeurs sont mémorisés pour votre compte.

La première colonne coche les demandes, la suivante signale une **notification non lue**. Les autres viennent de vos données : numéro, locataire, logement, message, dernier événement, référent.

Cliquez une ligne pour ouvrir le dossier ; les notifications de cette demande passent alors à l’état lu.

## Lire un dossier

Le panneau s’ouvre sur le numéro de la réclamation. À gauche, le **contexte** : locataire, logement, site, date de réception, canal d’arrivée, qualification, état, panier, référent et étiquettes, puis les actions. À droite, l’**historique** complet du dossier.

S’il existe des tâches ouvertes, une rubrique les liste avec leur échéance, leur destinataire et leur note. Vous pouvez les cocher comme faites, les ignorer avec un motif, les modifier ou les supprimer. Depuis une notification, le panneau s’ouvre directement sur l’événement concerné.

## Faire

| Action                          | Usage                                                              |
| ------------------------------- | ------------------------------------------------------------------ |
| `Répondre au locataire`         | Rédiger puis envoyer, ou préparer, une réponse                     |
| `Générer un point de situation` | Faire rédiger un état des lieux du dossier, puis l’enregistrer     |
| `Ajouter une note`              | Note interne ; tapez `@` pour mentionner un collègue               |
| `Créer une tâche`               | Choisir un geste métier, un destinataire, une échéance et une note |
| `Consigner une action réalisée` | Enregistrer ce qui a déjà été fait hors de l’outil                 |
| `Changer de panier`             | Déplacer le dossier, avec une note                                 |
| `Importer un courriel`          | Rattacher un échange reçu ailleurs                                 |
| `Changer les tags`              | Qualifier le dossier : urgent, médiation, attente prestataire…     |
| `Affecter à un référent`        | Désigner qui suit le dossier                                       |

### Répondre au locataire

Choisissez le canal : messagerie enrichie ou SMS, courriel, courrier postal, ou le logiciel de gestion de la relation client de votre organisme s’il est raccordé. Renseignez l’objet et le message. Pour un message enrichi, vous pouvez proposer des actions au locataire — répondre, appeler, ouvrir un lien — et définir le texte de repli en SMS.

| Bouton                     | Rôle                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `Rédiger avec {assistant}` | Propose un texte à partir du dossier. **Un message initial du locataire est nécessaire** |
| `Exporter en document`     | Pour un courrier postal : télécharge le document à imprimer                              |
| `Envoyer`                  | Envoie depuis PIERRE lorsque le canal le permet                                          |
| `Annuler`                  | Ferme sans rien enregistrer                                                              |

Si votre organisme a raccordé un logiciel externe de relation client, un bouton l’ouvre avec la réponse, puis PIERRE vous demande de confirmer l’envoi afin de garder la trace au dossier.

### Traiter plusieurs demandes à la fois

`Agir sur N réclamations` permet de changer de panier, d’ajouter ou retirer une étiquette, ou de **demander à l’assistant de préparer quelque chose pour chaque demande** : une proposition de réponse, un point de situation, ou une autre analyse selon les méthodes paramétrées par votre organisme. L’assistant traite les demandes l’une après l’autre, **n’envoie rien**, et dépose chaque résultat dans l’historique du dossier concerné.

## Bien faire

**Relisez la réponse générée avant de l’envoyer.** L’assistant prépare ; vous validez. C’est la règle de tout le logiciel, et c’est ici qu’elle compte le plus : cette réponse part chez un locataire, au nom de votre organisme.

**Laissez une trace avant de changer de panier.** La note explique au collègue suivant pourquoi le dossier bouge. La seule mention du panier ne raconte rien.

**Mentionnez avec `@` plutôt que d’envoyer un courriel à côté.** La personne est notifiée dans PIERRE, et l’échange reste attaché au dossier au lieu de disparaître dans une boîte de réception.

**Corrigez une qualification fausse plutôt que de l’ignorer.** Elle alimente les statistiques de votre organisme, et elle oriente le travail de vos collègues.

**Actualisez après une nouvelle livraison.** Le tableau ne se met pas à jour continuellement.

## Si quelque chose ne va pas

| Ce que vous constatez                          | Cause                                         | Ce que vous faites                                                                                                  |
| ---------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `Aucune réclamation dans ce panier.`           | Les demandes n’ont pas été livrées            | Demandez à votre administrateur de déposer la livraison et de reconstruire les sources                              |
| `Message locataire requis pour la génération.` | L’assistant n’a rien à partir de quoi rédiger | Saisissez ou importez d’abord le message du locataire                                                               |
| `Coordonnée du destinataire indisponible`      | Téléphone ou courriel absent du dossier       | Changez de canal. La coordonnée se corrige dans le progiciel de gestion, pas ici : signalez-la à qui en a la charge |
| `Impossible d’envoyer le message`              | Le canal est indisponible                     | Réessayez, puis passez par un autre canal ou par le courrier                                                        |
| La pastille de notification reste affichée     | Le dossier n’a pas été ouvert                 | Ouvrez-le : l’ouverture marque la notification comme lue                                                            |

## Qui peut y accéder

Les collaborateurs dont le compte inclut le module `Réclamations`.
