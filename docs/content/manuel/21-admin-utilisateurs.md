---
title: 'Administration · Utilisateurs'
description: "Gérer les profils d'accès, les comptes collaborateurs, l'import CSV en lot et les droits administrateur dans PIERRE."
sidebar:
  order: 21
  label: 'Admin · Utilisateurs'
---

L’écran `Utilisateurs` sert à ouvrir PIERRE aux collaborateurs de l’organisme : qui peut se connecter, quels modules il voit, quels assistants il peut interroger, et qui a le droit d’administrer.

Cette page décrit uniquement l’écran `Administration → Utilisateurs`. Les documents que PIERRE a le droit de lire se règlent dans [Administration · Encyclopédie](/manuel/20-admin-encyclopedie/). Chaque personne règle ensuite son nom et son avatar dans [Paramètres](/manuel/02-parametres/).

## À quoi ça sert

1. **Créer des profils d’accès** — des gabarits (`Chargé de gestion locative`, `Recouvrement`, `Direction de proximité`…) qui préremplissent les droits.
2. **Créer et tenir à jour les comptes** — e-mail, mot de passe, rattachement à un profil ou droits individuels, statut administrateur.
3. **Affecter un même profil à plusieurs personnes** en une fois.
4. **Importer un fichier CSV** pour créer des comptes ou renouveler des mots de passe en lot.

Le statut **administrateur** est indépendant du profil : on peut être chargé de gestion _et_ administrateur, ou cadre _sans_ être administrateur.

## Qui peut y accéder

Uniquement les **administrateurs**, depuis `Administration → Utilisateurs`.

## Les profils d’accès

Un profil est un **gabarit d’accès** (modules + agents internes autorisés). Ce n’est pas un profil documentaire de l’[encyclopédie](/manuel/20-admin-encyclopedie/).

1. **Créer le gabarit** — Dans la rubrique `Profils`, cliquez sur `Créer` et saisissez un nom unique et explicite (`Chargé de gestion locative`, `Recouvrement`…).
2. **Cocher les modules métier et les chatbots internes** — Sélectionnez les modules autorisés (`Traiter les réclamations`, `Piloter les impayés`, `Créer des automatisations`, `Contacter par lots`, `Obtenir une synthèse`…) et les agents internes configurés dans [Agents conversationnels](/manuel/23-admin-chatbot/). L’agent public `default` est disponible automatiquement pour toute personne connectée.
3. **Enregistrer** — Cliquez sur `Créer`. Toute modification ultérieure d’un profil met à jour instantanément **tous les comptes qui y sont rattachés**.

> [!NOTE]
> **Modules en cours de développement** — Cocher `Piloter les attributions` ou `Piloter les ventes` affiche la porte sur l’accueil, mais l’écran est encore vide.

Un profil encore attribué à au moins un utilisateur ne peut pas être supprimé (`Ce profil est encore affecté à des utilisateurs.`). Détachez d’abord ces personnes avant de le supprimer.

## Les utilisateurs

Chaque ligne affiche la case à cocher (affectation en lot), l’identité (avatar, nom d’usage, e-mail), le profil (`Personnalisé` ou nom du gabarit), le statut (`Administrateur` ou `Utilisateur`) et les actions.

### Créer ou modifier un compte

1. **Saisir l’adresse professionnelle et le mot de passe** — Dans `Utilisateurs`, cliquez sur `Créer`, indiquez l’adresse e-mail professionnelle (non modifiable ensuite) et copiez le mot de passe généré (8 à 128 caractères).
2. **Choisir le profil et le statut** — Rattachez le compte à un profil nommé ou laissez `Personnalisé` pour cocher à la main. Activez `Administrateur` uniquement si la personne doit accéder à `Administration`.

> [!CAUTION]
> **Copier le mot de passe avant de fermer** — PIERRE ne réaffichera jamais le mot de passe après fermeture de la fenêtre. Pour en définir un nouveau plus tard, rouvrez la fiche et saisissez un `Nouveau mot de passe`.

### Affecter un profil en lot

Cochez plusieurs comptes dans la liste : le bouton `Affecter un profil` apparaît et bascule immédiatement les comptes sélectionnés sur le gabarit choisi.

### Importer un CSV

`Importer un CSV` crée des comptes ou renouvelle des mots de passe en lot (sans poser les droits). Le fichier doit peser **moins de 1 Mo**, **sans ligne d’en-tête**, avec **exactement deux colonnes** :

```csv title="utilisateurs.csv"
marie.dupont@organisme.fr,MotDePasseTemporaire1
jean.martin@organisme.fr,MotDePasseTemporaire2
```

| Règle           | Détail                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------ |
| Format          | Colonne 1 : e-mail valide ; Colonne 2 : mot de passe de 8 à 128 caractères.                      |
| Unicité         | Aucun doublon ; votre propre adresse est interdite dans le CSV.                                  |
| Compte existant | Seul le mot de passe change ; profil, modules et statut admin sont **conservés**.                |
| Nouveau compte  | Créé sans profil, sans module, sans chatbot et non administrateur : affectez un profil ensuite.  |
| Atomicité       | Une seule erreur dans le fichier annule tout l’import ; corrigez la ligne signalée et réessayez. |

## Garde-fous volontaires

| Action                                                 | Résultat                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------------------------ |
| Supprimer **votre** propre compte                      | Refusé (`Vous ne pouvez pas supprimer votre propre compte.`)             |
| Retirer **votre** propre droit administrateur          | Refusé (`Vous ne pouvez pas retirer votre propre accès administrateur.`) |
| Supprimer ou rétrograder **le dernier** administrateur | Refusé (au moins un administrateur doit subsister)                       |
| Supprimer un profil encore attribué                    | Refusé tant que des comptes y sont rattachés                             |
| Créer un compte avec une adresse déjà utilisée         | Refusé                                                                   |

## Si quelque chose ne va pas

| Situation                            | Que faire                                                                              |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| `Utilisateurs indisponibles`         | Vérifiez la connexion à l’instance, puis `Réessayer`.                                  |
| `Aucun profil` / `Aucun utilisateur` | États normaux au démarrage : créez d’abord un ou deux gabarits, puis les comptes.      |
| L’import CSV est refusé              | Le message cite la ligne en cause (e-mail invalide, mot de passe trop court, doublon). |
| Vous ne voyez pas `Administration`   | Votre compte n’est pas administrateur : demandez à un administrateur de l’activer.     |
