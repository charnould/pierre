---
title: 'Accueil'
description: 'Commencer sa journée au bon endroit : reconnaître ce qui attend une décision et ouvrir le bon dossier sans le chercher.'
audience: metier
sidebar:
  order: 1
  label: 'Accueil'
---

L’`Accueil` est le point d’entrée après la connexion : les métiers auxquels vous avez droit, quatre colonnes pour ce qui vous attend aujourd’hui et, en bas de l’écran, une barre pour ouvrir un dossier ou interroger l’assistant.

La connexion se fait dans [Régler son application](/utiliser/parametres/). Les droits — qui voit quels métiers — se règlent dans [Ouvrir les accès](/utiliser/administrer/utilisateurs/).

## À quoi ça sert

L’accueil n’est pas un tableau de bord à chiffres. C’est le point d’entrée de la journée :

1. **Ouvrir un dossier ou poser une question**, depuis la même barre.
2. **Ouvrir un métier** en un clic (réclamations, impayés…).
3. **Voir ce qui vous concerne** : notifications, vos tâches, les tâches que vous avez déléguées, l’activité des collègues suivis.
4. **Revenir au dossier** sans chercher : un clic sur une ligne ouvre le bon tiroir.

## Qui peut y accéder

Toute personne connectée. Les portes de métiers dépendent de **vos** droits : un collaborateur sans le module `Impayés` ne voit pas cette porte. La barre est toujours là ; elle ne cherche des dossiers que si votre compte inclut le module `Dossiers`.

## Lire l’écran

L’écran a toujours la même composition : le salut, les métiers, les colonnes, et la barre posée par-dessus, en bas au centre.

### La barre

En bas au centre, une seule barre : `Un nom, une adresse, une question…`

| Vous écrivez                               | Ce qui se passe                                                                                           |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Un nom, un téléphone, une adresse          | Les dossiers s’affichent juste au-dessus. `Entrée` ouvre celui qui est surligné, les flèches en changent. |
| Une question                               | Aucun dossier ne correspond : `Entrée` l’envoie à l’assistant, et la barre s’allonge en conversation.     |
| Un texte qui correspond à trop de dossiers | `42 résultats. Continuez à saisir.` `Entrée` n’envoie rien.                                               |

**Le bouton en forme de flèche envoie toujours à l’assistant**, même si des dossiers s’affichent. `Maj + Entrée` va à la ligne. À côté, le sélecteur choisit l’assistant qui répondra ; il ne change rien à la recherche.

**Déplacer la barre.** Faites-la glisser par son icône. Un double-clic au même endroit la remet à sa place, et elle y revient à chaque ouverture de l’application.

Sans le module `Dossiers`, la barre affiche `Comment puis-je vous aider ?` et ne sert qu’à l’assistant. Le dossier ouvert est décrit dans [Dossiers](/utiliser/dossiers/), la conversation dans [Discuter avec un assistant](/utiliser/discuter/).

### Les métiers

Sous le salut, les portes. Chaque porte porte le nom du module. Seuls les métiers que votre compte autorise sont affichés.

| Porte          | Ouvre                                                                            |
| -------------- | -------------------------------------------------------------------------------- |
| `Réclamations` | Le tableau des réclamations                                                      |
| `Impayés`      | Le tableau des dossiers d’impayé                                                 |
| `Rapports`     | Les routines programmées                                                         |
| `Campagnes`    | Les campagnes                                                                    |
| `Assurances`   | Le tableau des dossiers d’assurance habitation ([manuel](/utiliser/assurances/)) |
| `Relocation`   | Le tableau des rotations et vacances ([manuel](/utiliser/relocation/))           |
| `Attributions` | Un écran encore vide                                                             |
| `Ventes`       | Un écran encore vide                                                             |

Les deux dernières portes ouvrent un écran vide. L’[état du projet](/comprendre/etat-du-projet/) tient cette liste à jour.

### Les quatre colonnes

Sous les métiers, quatre colonnes côte à côte. Chacune montre un **extrait** (le nombre d’éléments se règle dans `Paramètres → Accueil`). `Tout voir` ouvre le tiroir complet.

| Colonne                     | Contenu                                                                       | Vide                                         |
| --------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------- |
| `Notifications`             | Ce qui vous a été signalé (dossiers, rapports, campagnes).                    | `Aucune notification` — `Vous êtes à jour.`  |
| `Mes tâches`                | Actions ouvertes **qui vous sont assignées**, regroupées en retard / à venir. | `Aucune tâche` — `Rien d’ouvert.`            |
| `Tâches que j’ai assignées` | Actions que **vous** avez déléguées à un collègue.                            | `Aucune tâche assignée` — `Rien de délégué.` |
| `Activités`                 | Ce que font les collègues que vous avez choisi de suivre.                     | `Aucune activité`                            |

Une **activité** est une trace laissée au dossier : une note, une tâche, un message envoyé, un changement d’étape. Suivre un collègue, c’est voir passer les siennes — utile quand vous travaillez à deux sur les mêmes dossiers, inutile autrement.

Un clic sur une notification de réclamation ou d’impayé ouvre le dossier. Un clic sur une notification de rapport ouvre le **rapport** correspondant. Un clic sur une tâche ouvre le dossier auquel elle est rattachée.

## La barre de titre

Toujours visible une fois connecté, à côté des contrôles de fenêtre :

| Bouton                 | Rôle                                                                                                                                    |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Accueil                | Revient à cet écran.                                                                                                                    |
| Tâches                 | Ouvre le tiroir `Mes tâches` / `Tâches assignées`.                                                                                      |
| Notifications          | Ouvre le tiroir `Notifications` / `Activités`. Une pastille indique les non-lues.                                                       |
| Rechercher ou demander | La loupe. Ouvre la barre de recherche et de discussion sur n’importe quel écran, puis la referme. Un point indique une réponse non lue. |
| Paramètres             | Compte, compagnon, déconnexion.                                                                                                         |
| Administration         | Visible seulement si vous êtes administrateur.                                                                                          |
| Manuel-utilisateur     | Ouvre ce manuel dans le navigateur. Toujours en dernier.                                                                                |

Les deux tiroirs (tâches et notifications) ne sont jamais ouverts en même temps.

### Tiroir Notifications

Deux onglets : `Notifications` et `Activités`.

- Filtre : `Afficher uniquement les non-lues` ou tout voir.
- `Tout lu` marque d’un coup ce qui reste à lire.
- Survol d’une ligne lue : `Marquer comme non lue`.
- `Fermer les notifications` referme le tiroir.

L’onglet `Activités` demande de choisir **qui suivre** (`Qui suivre` : collègues et, si vous le souhaitez, vous-même). Sans personne suivie, la colonne reste vide.

### Tiroir Tâches

Deux onglets : `Mes tâches` et `Tâches assignées`. Dans chaque onglet, les actions sont groupées en `En retard` et `Prochaines`.

## Bonnes pratiques

- **Commencez ici le matin.** Les colonnes disent ce qui attend une décision, pas ce qui est déjà clos.
- **Ouvrez `Tout voir` plutôt que de tout afficher sur l’accueil.** L’accueil est un extrait ; le tiroir est la liste complète.
- **Suivez les collègues avec qui vous travaillez vraiment.** Trop de suivis noie la colonne `Activités`.
- **Cliquez la notification, ne cherchez pas le dossier.** PIERRE ouvre le bon tiroir et, le cas échéant, l’événement concerné.

## Si quelque chose ne va pas

| Situation                                           | Que faire                                                                                            |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Une porte métier manque                             | Votre compte n’a pas ce module (ou aucun chatbot, pour la discussion). Demandez à un administrateur. |
| Les colonnes sont vides alors que le travail tourne | Vérifiez le filtre « non-lues » dans le tiroir, et qui vous suivez.                                  |
| Une notification de rapport n’ouvre rien            | Le rapport s’ouvre dans une fenêtre à part ; s’il est vide, relancez le rapport.                     |
| Le compagnon n’apparaît pas sur le bureau           | Il est peut-être désactivé dans `Paramètres → Compagnon`.                                            |
