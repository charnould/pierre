---
title: 'Régler son application'
description: 'Se connecter au serveur de son organisme, se rendre reconnaissable dans les dossiers, et ajuster l’affichage de son poste de travail.'
audience: metier
sidebar:
  order: 10
  label: 'Régler son application'
---

`Paramètres` est l’écran de **connexion** tant que vous n’êtes pas identifié, puis celui de **votre compte** : votre nom, votre photo, et quelques réglages d’affichage.

C’est le seul écran accessible sans être connecté.

## À quoi ça sert

Entrer dans PIERRE, vous rendre reconnaissable dans les dossiers et les mentions, et ajuster votre poste de travail. Votre mot de passe ne se change pas ici : c’est un administrateur qui le renouvelle.

## Se connecter

Au premier lancement, et chaque fois que votre session n’est plus valable, l’écran affiche le formulaire de connexion.

| Champ          | Rôle                                                                             |
| -------------- | -------------------------------------------------------------------------------- |
| `Serveur`      | L’adresse de l’instance de votre organisme, communiquée par votre administrateur |
| `Email`        | Votre adresse professionnelle, conservée d’une fois sur l’autre                  |
| `Mot de passe` | Jamais mémorisé. Une icône permet de l’afficher pour le vérifier                 |

Une case doit être cochée **à chaque connexion**, et ce n’est pas une formalité :

> Je confirme avoir pris connaissance de la charte d’utilisation de l’intelligence artificielle de mon organisme et l’accepter.
>
> Je reconnais que les réponses générées peuvent contenir des erreurs, des omissions ou des informations inexactes. Je m’engage à vérifier leur exactitude et leur pertinence avant toute utilisation ou transmission.

Cette seconde phrase est l’engagement central de votre usage de PIERRE. **L’assistant prépare, vous validez** : une réponse destinée à un locataire, un montant, une date ou une procédure doivent être vérifiés avant d’être transmis. Ce n’est pas une précaution juridique, c’est la façon dont l’outil est conçu pour fonctionner.

Il n’existe ici ni création de compte, ni récupération de mot de passe oublié : un administrateur crée votre compte et vous transmet votre mot de passe.

> [!NOTE]
> **Reconnexion automatique.** Si une session précédente est encore valable, PIERRE vous reconnecte au lancement. Sinon, le formulaire revient avec le serveur et votre adresse déjà remplis.

## Lire l’écran une fois connecté

L’adresse du serveur n’est plus modifiable : pour en changer, déconnectez-vous d’abord.

### Votre identité

Votre **photo** apparaît dans les historiques de dossiers et les mentions. Le bouton de modification ouvre un cadrage : choisissez une image, ajustez-la dans le cercle, enregistrez. Le bouton de réinitialisation de cette fenêtre annule le cadrage en cours, pas votre compte.

Votre **nom d’affichage** est celui que vos collègues verront. Il s’enregistre dès que vous quittez le champ. Le vider revient au nom par défaut déduit de votre adresse. Vous ne pouvez pas reprendre le nom de l’assistant de votre organisme.

### Le compagnon de bureau

Le compagnon est une petite icône flottante qui reste visible **par-dessus vos autres applications**, même quand PIERRE est en arrière-plan. Elle porte une pastille indiquant le nombre de notifications non lues, et un clic ramène l’application au premier plan.

C’est utile si vous travaillez la journée dans un autre logiciel et que vous voulez être alerté sans garder PIERRE à l’écran. Si cela vous encombre, laissez l’interrupteur sur arrêt.

Une fois affiché, vous pouvez en changer la forme, la couleur du corps, la couleur de la pastille et la taille. Un bouton propose une apparence au hasard, un autre revient à l’apparence d’origine.

### Le nombre de lignes de l’accueil

Quatre réglages, de 2 à 20, enregistrés immédiatement : combien de notifications, de tâches, de tâches assignées et d’activités s’affichent sur votre [accueil](/utiliser/accueil/). Au-delà, un panneau paginé donne accès à la suite.

### L’application

`Rechercher des mises à jour` affiche la version installée et lance une vérification. `Se déconnecter` ferme la session en conservant le serveur et votre adresse. `Réinitialiser` remet l’affichage d’origine, vous déconnecte et recharge l’application — **votre compte et les données du serveur ne sont pas touchés**.

## Bien faire

**Mettez un nom d’usage et une photo.** Les mentions et les historiques deviennent lisibles d’un coup d’œil, pour vous comme pour vos collègues.

**Ne partagez pas votre mot de passe.** Un administrateur en génère un nouveau en quelques secondes si besoin. Vos accès engagent votre responsabilité sur des données de locataires.

**Gardez l’adresse du serveur sous la main** pour votre prochain poste ; votre adresse professionnelle suffira ensuite.

## Si quelque chose ne va pas

| Message                                                 | Cause                                          | Ce que vous faites                                                               |
| ------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------- |
| `Champ obligatoire.`                                    | Un champ est vide                              | Complétez-le                                                                     |
| `URL invalide.`                                         | L’adresse du serveur n’est pas une adresse web | Vérifiez qu’elle commence bien par `https://`                                    |
| `Acceptez les conditions pour continuer.`               | La case n’est pas cochée                       | Lisez-la, puis cochez-la                                                         |
| `Email ou mot de passe incorrect.`                      | Identifiants refusés                           | Demandez un nouveau mot de passe à un administrateur                             |
| `Trop de tentatives. Réessayez dans quelques instants.` | Protection contre les essais répétés           | Patientez une minute                                                             |
| `Impossible de joindre ce serveur.`                     | Réseau, adresse erronée, ou instance arrêtée   | Vérifiez l’adresse et le réseau, puis signalez-le à votre direction informatique |
| `Votre session a expiré.`                               | Session trop ancienne                          | Reconnectez-vous                                                                 |
| `Ce nom est réservé…`                                   | Vous avez saisi le nom de l’assistant          | Choisissez un autre nom d’affichage                                              |
| La photo est refusée                                    | Le fichier n’est pas accessible localement     | Copiez-le sur votre poste, puis réessayez                                        |

## Qui peut y accéder

Tout le monde, y compris sans être connecté. Sans session, seul le formulaire de connexion est visible.
