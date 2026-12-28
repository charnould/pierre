---
title: 'Ouvrir les accès'
description: 'Créer les comptes des collaborateurs, répartir les droits par métier, et transmettre un mot de passe sans le mettre en danger.'
audience: metier
sidebar:
  order: 2
  label: 'Ouvrir les accès'
---

Cet écran décide qui entre dans PIERRE, ce que chacun voit, et qui a le droit d’administrer. Comme l’outil donne accès aux données personnelles de milliers de locataires, ces décisions engagent la responsabilité de votre organisme autant que son confort de travail.

## À quoi ça sert

Quatre choses : créer des **profils d’accès** qui préremplissent les droits, créer et tenir à jour les **comptes**, affecter un profil à plusieurs personnes d’un coup, et renouveler des mots de passe en lot.

Le statut **administrateur** est indépendant du profil : on peut être chargé de gestion locative _et_ administrateur, ou cadre _sans_ l’être.

## Les profils d’accès

Un profil est un gabarit : une liste de modules métier et d’assistants internes autorisés. Créez-en un par métier réel de votre organisme — chargé de gestion locative, recouvrement, direction de proximité — plutôt qu’un profil par personne.

1. **Créer le gabarit** avec un nom unique et explicite.
2. **Cocher les modules et les assistants internes** autorisés. L’assistant public, s’il est ouvert, reste disponible pour toute personne connectée, sans avoir à le cocher.
3. **Enregistrer.** Toute modification ultérieure d’un profil met à jour instantanément **tous les comptes qui y sont rattachés** — c’est l’intérêt des gabarits, et le piège si vous modifiez sans prévenir.

Un profil encore attribué à quelqu’un ne peut pas être supprimé : détachez d’abord les comptes concernés.

> [!NOTE]
> **Deux modules affichent une porte sans écran.** Cocher `Attributions` ou `Ventes` fait apparaître la porte sur l’accueil du collaborateur, mais l’écran est vide. Ne les cochez pas tant qu’ils ne sont pas ouverts, sauf à vouloir répondre à la question.

> [!WARNING]
> **Deux sortes de droits, à ne pas confondre.** Ce que vous réglez ici, ce sont les droits des **personnes** : quels modules et quels assistants elles peuvent ouvrir. Ce que les assistants ont le droit de **lire** se règle séparément dans [Donner ses sources](/utiliser/administrer/encyclopedie/). Les deux doivent concorder : un collaborateur autorisé sur un assistant dont aucune source ne lui est affectée obtiendra des réponses vides.

## Les comptes

Chaque ligne affiche l’identité, le profil — ou `Personnalisé` si les droits ont été cochés à la main —, le statut et les actions disponibles.

### Créer un compte

1. **Saisir l’adresse professionnelle**, qui ne sera plus modifiable ensuite, et relever le mot de passe généré.
2. **Choisir le profil et le statut.** Rattachez le compte à un gabarit, ou laissez `Personnalisé` pour cocher à la main. N’activez le statut administrateur que si la personne doit réellement accéder à l’administration.

> [!CAUTION]
> **Le mot de passe ne sera jamais réaffiché.** Copiez-le avant de fermer la fenêtre. Pour en définir un nouveau plus tard, rouvrez la fiche et saisissez-en un autre : vous ne pourrez pas relire l’ancien.

### Transmettre un mot de passe sans le mettre en danger

PIERRE ne transmet pas le mot de passe à la place de l’administrateur, et c’est donc à vous d’organiser cette remise. Le mot de passe donne accès à des données personnelles de locataires : traitez-le comme tel.

**Le plus sûr est de le remettre de vive voix ou en main propre**, et de demander à la personne de se connecter immédiatement devant vous, ce qui confirme que le compte fonctionne.

**Si vous devez le transmettre à distance**, utilisez deux canaux différents : l’adresse du serveur et l’identifiant par courriel, le mot de passe par téléphone ou message. Ne mettez jamais les deux dans le même courriel.

**Ne l’écrivez pas dans un fil de discussion d’équipe, une note partagée ou un reclamation** : ces supports sont conservés, indexés et lus par d’autres. Et **ne le réutilisez pas** d’un collaborateur à l’autre.

Demandez enfin à chaque personne de ne pas partager son accès : ses actions sont tracées à son nom dans les dossiers, et un accès prêté rend cette traçabilité fausse.

### Affecter un profil à plusieurs comptes

Cochez plusieurs lignes : un bouton d’affectation apparaît et bascule les comptes sélectionnés sur le gabarit choisi.

### Renouveler des mots de passe en lot

L’import d’un fichier tabulaire crée des comptes ou renouvelle des mots de passe en série. **Il ne pose aucun droit** : les comptes créés ainsi n’ont ni module, ni assistant, ni statut, et vous devrez leur affecter un profil ensuite.

Le fichier doit peser moins d’un mégaoctet, ne pas comporter de ligne d’en-tête et contenir exactement deux colonnes : l’adresse professionnelle, puis le mot de passe.

```csv title="utilisateurs.csv"
marie.dupont@organisme.fr,MotDePasseTemporaire1
jean.martin@organisme.fr,MotDePasseTemporaire2
```

| Règle           | Détail                                                                              |
| --------------- | ----------------------------------------------------------------------------------- |
| Format          | Une adresse valide, puis un mot de passe de 8 à 128 caractères                      |
| Unicité         | Aucun doublon, et votre propre adresse est interdite dans le fichier                |
| Compte existant | Seul le mot de passe change ; profil, modules et statut sont conservés              |
| Nouveau compte  | Créé sans aucun droit : affectez-lui un profil ensuite                              |
| Tout ou rien    | Une seule erreur annule l’import entier ; corrigez la ligne signalée et recommencez |

Ce fichier contient des mots de passe en clair : supprimez-le de votre poste une fois l’import réussi.

## Les garde-fous volontaires

Certaines actions sont refusées par conception, pour qu’une erreur d’administration ne vous enferme pas dehors.

| Action                                             | Résultat                                     |
| -------------------------------------------------- | -------------------------------------------- |
| Supprimer votre propre compte                      | Refusé                                       |
| Retirer votre propre droit d’administration        | Refusé                                       |
| Supprimer ou rétrograder le dernier administrateur | Refusé : il doit toujours en rester un       |
| Supprimer un profil encore attribué                | Refusé tant que des comptes y sont rattachés |
| Créer un compte avec une adresse déjà utilisée     | Refusé                                       |

## Bien faire

**Attribuez le statut administrateur avec parcimonie.** Un administrateur peut lire les conversations de tous les collaborateurs et de tous les locataires, modifier les règles d’apurement et ouvrir des accès.

**Fermez les accès le jour du départ.** La suppression d’un compte interrompt immédiatement ses sessions en cours et met ses rapports en pause. Intégrez ce geste à votre procédure de départ, au même titre que la restitution du badge.

**Revoyez les droits une fois par an.** Les mobilités internes laissent des droits dont plus personne ne se souvient.

**Créez un second administrateur dès le premier jour.** Sans cela, une absence ou un oubli de mot de passe bloque toute l’administration.

## Si quelque chose ne va pas

| Ce que vous constatez                         | Cause                                       | Ce que vous faites                                                               |
| --------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------- |
| `Utilisateurs indisponibles`                  | Le serveur n’est pas joignable              | Vérifiez la connexion, puis `Réessayer`                                          |
| `Aucun profil` ou `Aucun utilisateur`         | État normal au démarrage                    | Créez d’abord un ou deux gabarits, puis les comptes                              |
| L’import est refusé                           | Une ligne est invalide                      | Le message cite la ligne : adresse invalide, mot de passe trop court, ou doublon |
| Un collaborateur ne voit pas `Administration` | Son compte n’a pas le statut administrateur | Activez-le dans sa fiche, si c’est justifié                                      |
| Un collaborateur ne voit pas un module        | Le module n’est pas coché sur son profil    | Vérifiez son profil, et que ce profil est bien celui qui lui est rattaché        |

## Qui peut y accéder

Les seuls comptes disposant du statut administrateur.
