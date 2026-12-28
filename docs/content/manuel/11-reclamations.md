---
title: 'Traiter les réclamations'
description: 'Piloter les demandes locataires dans PIERRE : paniers, tiroir dossier, rédaction assistée, envoi multicanal et actions par lot.'
sidebar:
  order: 11
  label: 'Réclamations'
---

`Traiter les réclamations` est le tableau des demandes locataires importées dans PIERRE. Vous y ouvrez un dossier, voyez le contexte, laissez une trace, répondez et faites avancer le travail.

Cette page décrit uniquement l’écran `Traiter les réclamations`. Les exports qui l’alimentent se déposent dans [Administration · Encyclopédie](/manuel/20-admin-encyclopedie/) (`core.reclamations.csv`). Les notifications correspondantes apparaissent sur l’[accueil](/manuel/01-accueil/).

## À quoi ça sert

Le module sert à **tenir le fil d’une réclamation** dans un seul endroit : qui est concerné, ce qui a déjà été dit, ce qui reste à faire, et la réponse envoyée au locataire.

PIERRE n’invente pas les dossiers : il affiche ceux qui ont été importés. La **qualification** (motif, type) vient automatiquement de [CARL](/core-models-hlm/carl/) sur ces données ; vous ne la saisissez pas à la main.

## Qui peut y accéder

Les personnes connectées dont le compte inclut le module `Traiter les réclamations`.

## Lire l’écran

Les paniers sont empilés. Un panier rempli indique son nom et le compte, par exemple `1–150 sur 420`. Un panier vide tient sur une ligne avec son nom et `0 réclamation`. Une seule barre, au-dessus du scroll, porte `Actualiser`. Dès qu’une réclamation est cochée, elle devient `Désélectionner` et `Agir sur N réclamations`.

Le bouton à côté du nom d’une colonne trie toutes les pages du panier. Le menu de la colonne permet aussi de la déplacer ou de la masquer (`Colonnes` la réaffiche). Le bord droit d’une colonne la redimensionne.

Au-dessus de chaque panier qui contient des réclamations :

| Commande                | Rôle                                                       |
| ----------------------- | ---------------------------------------------------------- |
| `Colonnes`              | Afficher ou masquer des colonnes.                          |
| `Effacer les filtres`   | Retirer tous les filtres du tableau.                       |
| `Précédent` / `Suivant` | Pages suivantes, seulement quand le panier en a plusieurs. |

La première colonne coche une ou plusieurs réclamations (la sélection persiste entre pages et paniers). La colonne suivante signale une **notification non lue**. Les autres colonnes viennent de vos données (`Réclamation`, `Locataire`, `Lot`, `Message`, `Dernier événement`, `Référent`…). L’ordre et la largeur des colonnes sont mémorisés.

`Agir sur N réclamations` peut changer le panier, ajouter ou retirer un tag, ou demander à Pierre une réponse possible, une synthèse ou un autre prompt système. Pierre traite les réclamations l’une après l’autre, n’envoie rien, et enregistre chaque résultat dans l’historique.

Cliquez une ligne pour ouvrir le dossier : les notifications de cette réclamation passent alors à l’état lu.

| Situation                | Message                                               |
| ------------------------ | ----------------------------------------------------- |
| Panier vide              | Une rubrique compacte `Nom du panier · 0 réclamation` |
| Le tableau ne charge pas | `Impossible de charger les réclamations.`             |

## Lire un dossier

Le tiroir s’ouvre sur le **numéro de réclamation**. `Fermer le dossier` le referme.

| Côté   | Contenu                                                                                                                                |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Gauche | `Contexte` (locataire, lot, site, date de réception, canal, qualification, état, avancement, panier, référent, tags) puis les actions. |
| Droite | Historique du dossier.                                                                                                                 |

S’il existe des tâches ouvertes, une rubrique `Actions à faire` les liste : échéance, assigné, auteur, note. Vous pouvez **cocher** (faite), `Ignorer` (motif optionnel), `Modifier` ou supprimer. Depuis une notification, le tiroir s’ouvre directement **sur l’événement** concerné.

## Agir sur un dossier

| Action                          | Usage                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------- |
| `Répondre au locataire`         | Rédiger et envoyer (ou préparer) une réponse.                                         |
| `Générer un point de situation` | Faire rédiger un point, puis `Enregistrer`.                                           |
| `Ajouter une note`              | Note interne. Tapez `@` pour mentionner un collègue.                                  |
| `Créer une tâche`               | Choisir une action métier, un destinataire, une échéance, une note, puis `Planifier`. |
| `Consigner une action réalisée` | Enregistrer ce qui a déjà été fait.                                                   |
| `Changer de panier`             | Déplacer le dossier, avec une note optionnelle.                                       |
| `Importer un email`             | Ajouter un fichier `.eml` à l’historique.                                             |
| `Changer les tags`              | Cocher les étiquettes du dossier (urgent, médiation, attente prestataire…).           |
| `Affecter à un référent`        | Désigner le collaborateur suivi, avec une note optionnelle.                           |

Les actions proposées à la planification sont des **verbes métier** (joindre le locataire, analyser le dossier, clôturer…).

### Répondre au locataire

Choisissez un **format** : `Via Aravis` (si votre organisme l’a branché), `SMS / RCS`, `Courriel`, ou `Via la poste`. Renseignez l’objet et le message. Pour un RCS : téléphone, message, actions proposées (`Réponse`, `Appel`, `Lien`), et le `SMS de secours`.

| Bouton                 | Rôle                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------- |
| `Rédiger avec {agent}` | Propose un texte à partir du dossier. **Un message locataire initial est nécessaire.** |
| `Exporter en DOCX`     | Courrier postal : télécharge le document.                                              |
| `Injecter dans Aravis` | Ouvre le logiciel externe, puis demande `Avez-vous envoyé cette réponse avec Aravis ?` |
| `Envoyer`              | Envoie depuis PIERRE lorsque le canal le permet.                                       |
| `Annuler`              | Ferme sans enregistrer.                                                                |

### Point de situation et notes

`Générer un point de situation` : le texte apparaît dans le champ, puis `Enregistrer` — confirmation `Point de situation enregistré`. Sur une note de l’historique dont vous êtes l’auteur : `Répondre`, `Modifier`, `Supprimer` (suppression définitive de tout le fil).

## Bonnes pratiques

- **Laissez une trace avant de changer de panier.** La note explique le passage au collègue suivant.
- **Mentionnez avec `@`** plutôt que d’envoyer un e-mail à côté : la personne est notifiée dans PIERRE.
- **Relisez la réponse générée** avant d’envoyer. L’assistant prépare ; vous validez.
- **Actualisez** après un nouvel import : le tableau ne se met pas à jour tout seul en continu.

## Si quelque chose ne va pas

| Situation                                      | Que faire                                                                              |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| `Aucune réclamation dans ce panier.`           | Un administrateur doit déposer `core.reclamations.csv` et reconstruire l’encyclopédie. |
| `Message locataire requis pour la génération.` | Saisissez ou importez d’abord le message du locataire.                                 |
| `Coordonnée du destinataire indisponible`      | Complétez téléphone ou e-mail dans vos données, ou changez de canal.                   |
| `Impossible d’envoyer le message`              | Vérifiez le canal et réessayez ; à défaut, passez par le courrier ou Aravis.           |
| La pastille de notification reste              | Rouvrez le dossier : l’ouverture marque la notification comme lue.                     |
