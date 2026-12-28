---
title: 'Paramètres'
description: 'Connexion à votre instance PIERRE et réglages personnels : identité, avatar, compagnon de bureau, accueil et mises à jour.'
sidebar:
  order: 2
  label: 'Paramètres'
---

`Paramètres` est l’écran de **connexion** quand vous n’êtes pas encore identifié, puis celui de **votre compte** une fois connecté : nom, avatar, compagnon, extraits de l’accueil.

Cette page décrit uniquement l’écran `Paramètres`. Les mots de passe des autres personnes se gèrent dans [Administration · Utilisateurs](/manuel/21-admin-utilisateurs/). L’accueil que vous personnalisez ici est décrit dans [Accueil](/manuel/01-accueil/).

## À quoi ça sert

1. **Entrer dans PIERRE** (adresse du serveur, e-mail, mot de passe, engagement d’utilisation responsable).
2. **Vous reconnaître** dans les historiques et les mentions (nom d’usage, photo).
3. **Régler le compagnon** et le nombre de lignes visibles sur l’accueil.
4. **Vous déconnecter**, chercher une mise à jour, ou tout remettre comme à l’installation.

## Qui peut y accéder

Tout le monde, **même sans être connecté**. C’est le seul écran ouvert aux invités : sans session, vous ne voyez que le formulaire de connexion.

## Se connecter

Au premier lancement, et chaque fois que la session n’est plus valable, l’écran s’intitule `Connexion`.

| Champ          | Rôle                                                             |
| -------------- | ---------------------------------------------------------------- |
| `Serveur`      | Adresse de l’instance de votre organisme, du type `https://…`.   |
| `Email`        | Votre adresse professionnelle. Conservée d’une fois sur l’autre. |
| `Mot de passe` | Jamais mémorisé. Icône œil pour l’afficher.                      |

Une case **Utilisation responsable de l’IA** est obligatoire à chaque connexion :

- Je confirme avoir pris connaissance et accepter la charte ou les consignes d’utilisation de l’IA de mon organisme.
- Je reconnais que les réponses générées par l’IA peuvent contenir des erreurs, des omissions ou des informations inexactes. Je m’engage à vérifier leur exactitude et leur pertinence avant toute utilisation ou transmission.

Puis `Se connecter`. En cas de succès : message `Connexion réussie`, et vous arrivez sur l’[accueil](/manuel/01-accueil/).

| Message                                                 | Signification                             |
| ------------------------------------------------------- | ----------------------------------------- |
| `Champ obligatoire.`                                    | Un champ est vide.                        |
| `URL invalide. Exemple : http://localhost:3000`         | L’adresse du serveur n’est pas une URL.   |
| `Acceptez les conditions pour continuer.`               | La case n’est pas cochée.                 |
| `Email ou mot de passe incorrect.`                      | Identifiants refusés.                     |
| `Trop de tentatives. Réessayez dans quelques instants.` | Attendez avant de réessayer.              |
| `Impossible de joindre ce serveur.`                     | Réseau, adresse ou instance indisponible. |
| `Votre session a expiré. Reconnectez-vous.`             | Reconnectez-vous.                         |

Il n’y a pas de « mot de passe oublié » ni de création de compte ici. Un administrateur crée le compte et vous transmet le mot de passe.

> [!NOTE]
> **Reconnexion automatique** — Si une session précédente est encore valable, PIERRE vous reconnecte automatiquement au lancement. Sinon, le formulaire revient avec le serveur et l’e-mail déjà remplis.

## Lire l’écran une fois connecté

Changer de serveur se fait **après déconnexion**, dans le champ `Serveur` du formulaire. Une fois connecté, l’adresse n’est plus modifiable ici.

### Identité

- `Avatar` — photo affichée dans les timelines et les mentions. `Modifier votre avatar` ouvre le cadrage : choisissez une photo, cadrez-la dans le cercle (`Zoom`), puis `Enregistrer`. `Réinitialiser` dans cette fenêtre retire le cadrage en cours, pas votre compte.
- `Nom d’affichage` — jusqu’à 80 caractères. Il s’enregistre quand vous quittez le champ ou appuyez sur Entrée. Vider le champ (ou y remettre la partie avant `@`) revient au nom par défaut. Vous ne pouvez pas prendre le nom de l’assistant de l’instance : `Ce nom est réservé à {agent}.`

Le mot de passe **ne se change pas** dans `Paramètres`. Un administrateur le change dans votre fiche, ou vous le changez vous-même si vous êtes administrateur.

### Compagnon

- `Afficher sur le bureau` — interrupteur. Icône flottante avec pastille de non-lues ; un clic ramène Pierre.
- `Modifier le compagnon`, une fois l’icône affichée : `Modifier l’apparence` ouvre la forme (`Cercle`, `Galet`, `Squircle`, `Capsule`, `Triangle`, `Hexagone`, `Nuage`, `Goutte`), la `Couleur` du corps, la `Pastille` des non-lues et la `Taille` (80 à 240 px). `Aléatoire` propose un autre look. `Réinitialiser` revient à l’apparence d’origine. `Enregistrer` applique ; `Annuler` ignore les essais.

### Accueil (nombre de lignes)

Section `Accueil` — `Nombre d’éléments sur chaque colonne. Tout voir ouvre le tiroir paginé.` Quatre nombres, de 2 à 20, enregistrés immédiatement : `Notifications`, `Tâches`, `Tâches assignées`, `Activités`.

### Application

- `Rechercher des mises à jour` — la version installée s’affiche sous le libellé. Dans l’application installée, le bouton lance une vérification ; en développement, il ouvre la page des versions.
- `Se déconnecter` — ferme la session et ramène au formulaire (serveur et e-mail conservés).
- `Réinitialiser` — remet l’affichage d’usine, vous déconnecte et recharge l’application. Les comptes sur le serveur ne sont pas touchés.

### Fichier d’interface

C’est le fichier local qui mémorise la fenêtre, le compagnon, l’accueil et quelques largeurs de tableaux. Les équipes peuvent le **partager** pour aligner l’affichage. Dans l’usage courant, les sections ci-dessus suffisent ; n’éditez ce fichier que si on vous a transmis un modèle, puis `Enregistrer`.

## Bonnes pratiques

- **Gardez l’URL du serveur sous la main** pour les nouveaux postes ; l’e-mail suffit ensuite.
- **Mettez un nom d’usage et une photo** : les mentions et les historiques deviennent lisibles d’un coup d’œil.
- **Ne partagez pas votre mot de passe.** Un administrateur en crée un nouveau si besoin.
- **Laissez le fichier d’interface tranquille** sauf consigne d’équipe.

## Si quelque chose ne va pas

| Situation                                 | Que faire                                                                 |
| ----------------------------------------- | ------------------------------------------------------------------------- |
| `Impossible de joindre ce serveur.`       | Vérifiez l’URL, le réseau, et que l’instance est allumée.                 |
| `Email ou mot de passe incorrect.`        | Demandez un nouveau mot de passe à un administrateur.                     |
| `Ce nom est réservé à…`                   | Choisissez un autre nom d’affichage.                                      |
| La photo d’avatar est refusée             | Copiez le fichier en local (pas seulement dans le cloud), puis réessayez. |
| `Impossible de réinitialiser. Réessayez.` | Relancez l’application, puis `Réinitialiser` à nouveau.                   |
