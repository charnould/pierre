---
title: 'Donner ses sources à PIERRE'
description: 'Déposer les procédures et les données de votre organisme, décider qui a le droit de s’en servir, et rédiger des documents qu’un assistant saura réellement exploiter.'
audience: metier
sidebar:
  order: 1
  label: 'Donner ses sources'
---

**PIERRE ne connaît pas votre organisme tant que vous ne lui avez pas donné vos sources.** L’encyclopédie est le catalogue des documents et des données que vous lui confiez : procédures internes, coordonnées d’agences, notes de service, modèles de courriers, et les exports métier que votre direction informatique livre depuis le progiciel de gestion. C’est de ce catalogue que l’assistant tire ses réponses.

C’est le premier écran à remplir, avant même d’ouvrir les comptes : un assistant parfaitement réglé qui puise dans une encyclopédie vide répondra poliment qu’il ne sait pas.

## À quoi ça sert

Trois gestes, dans cet ordre : **déposer** les fichiers, **décider qui a le droit de s’en servir** — quels assistants et quels modules métier —, puis **publier** une version à jour.

Deux conséquences à retenir. Tant qu’un document n’est affecté à personne, il reste visible dans la liste mais n’est transmis à aucun assistant. Et tant que vous n’avez pas reconstruit après une modification, les équipes continuent d’utiliser la version précédente : c’est volontaire, cela évite de publier un catalogue à moitié corrigé.

## Lire l’écran

La barre du haut porte une recherche, un message de statut — reconstruction en cours, réussie, échouée, ou republication nécessaire —, le bouton `Reconstruire` qui publie le catalogue, et `Ajouter des fichiers`.

En dessous, deux rubriques. **Les données du progiciel de gestion** réunissent les sept exports métier attendus, affichés même lorsqu’ils n’ont pas encore été déposés. **Les autres sources** réunissent tout le reste : documents de traitement de texte, notes, tableaux, onglets de classeurs.

### Les sept exports attendus du progiciel de gestion

Ce sont les sept photographies métier que PIERRE sait relier entre elles : le **patrimoine** en gestion et son occupation, les **baux** et dossiers locataires, le référentiel des **communes** et zonages, les **écritures comptables** des comptes locataires, les **réclamations** et demandes, les **candidatures** et propositions de logement, et les **prestations de travaux**, diagnostics et fournitures.

Leur contenu exact relève de votre direction informatique, et il est spécifié dans [le standard de données](/core-data-hlm/).

> [!WARNING]
> **Chaque livraison doit être complète, et remplace la précédente.** Un export ne doit pas contenir seulement les nouveautés : il doit décrire tout le périmètre à la date d’extraction. En fonctionnement normal, ces livraisons sont automatisées par votre direction informatique et vous n’avez rien à faire ici. Si vous devez déposer une livraison à la main depuis cet écran, **déposez l’archive complète produite par l’outil d’extraction**, et non des fichiers isolés, qui seront refusés. L’[intégration](/installer/erp-otto/) décrit la mise en place de l’rapport.

> [!CAUTION]
> **L’outil d’extraction peut produire un parc fictif de démonstration.** Ne déposez jamais ce jeu de démonstration sur l’instance que vos équipes utilisent : il remplacerait vos données réelles par celles d’un bailleur imaginaire. Réservez-le à une instance d’essai.

### Colonnes réservées

PIERRE qualifie automatiquement chaque réclamation et chaque prestation de travaux. Onze noms de colonnes lui sont donc réservés dans ces deux exports : `domaine`, `motif`, `integrite`, `ton`, `actes`, `metiers`, `ouvrages`, `lieux`, `espaces`, `imputations` et `signaux`. Votre direction informatique ne doit pas nommer ainsi une colonne libre. Le détail de cette qualification est documenté dans [les modèles spécialisés](/core-models-hlm/carl/).

## Faire

1. **Sélectionner les fichiers.** `Ajouter des fichiers` accepte plusieurs fichiers d’un coup. Les formats acceptés sont l’archive d’extraction, les documents de traitement de texte, les notes au format Markdown, les fichiers tabulaires simples et les classeurs. Les documents au format PDF et les images sont refusés.
2. **Régler le titre et la ligne d’en-tête.** Donnez un titre qu’un humain comprend — « Procédure trouble du voisinage », pas « DOC_VF2 ». Pour un classeur, chaque onglet non vide est défusionné automatiquement, et un aperçu numéroté vous laisse choisir la ligne d’en-tête.
3. **Affecter les assistants et les modules.** Cochez ceux qui ont le droit de lire cette source, puis enregistrez. Sans case cochée, la ligne reste `Non affecté` et ne sert à rien.
4. **Publier avec `Reconstruire`.** C’est ce geste qui rend la nouvelle version disponible aux équipes.

> [!TIP]
> **Mettre à jour sans perdre la configuration.** Pour actualiser un document déjà présent, redéposez un fichier portant **exactement le même nom** : son titre, ses droits et ses réglages d’onglets sont conservés. Les livraisons automatiques déjà affectées se reconstruisent toutes seules.

> [!NOTE]
> **Deux sortes de droits, à ne pas confondre.** Les affectations de cet écran déterminent qui a le droit de **lire une source**. Les accès des collaborateurs aux modules et aux assistants se règlent séparément dans [Ouvrir les accès](/utiliser/administrer/utilisateurs/).

### Ce que signifie l’état d’une ligne

| État           | Signification                                                               |
| -------------- | --------------------------------------------------------------------------- |
| `Absent`       | Aucun fichier n’a encore été déposé pour cet export                         |
| `À configurer` | La ligne d’en-tête d’un onglet reste à choisir, ou la structure a changé    |
| `Non affecté`  | Le fichier est là, mais aucun assistant ni module ne peut le lire           |
| `À construire` | Affecté, mais pas encore publié                                             |
| `En cours`     | Une reconstruction est en train de tourner                                  |
| `OK`           | Dernière reconstruction réussie                                             |
| `KO`           | Échec de la dernière tentative ; **la version précédente reste en service** |

Sur chaque ligne : `Modifier` ouvre la configuration, `Désaffecter` retire les droits sans supprimer le fichier, `Supprimer` efface définitivement un document, `Retirer` enlève un seul onglet d’un classeur.

## Bien faire

C’est ici que se joue la qualité de toutes les réponses futures, et la règle tient en une phrase : **rédigez chaque note comme pour un nouveau collègue.** Titres et sous-titres clairs, un sujet par document, acronymes définis ou évités, orthographe soignée.

**Un sujet par document.** Un document qui traite à la fois des troubles de voisinage, des nuisibles et de l’humidité répondra mal aux trois questions. Trois documents courts valent mieux qu’un long.

**Donnez à vos tableaux une structure de tableau**, et non une mise en page. Chaque ligne doit être une entrée autonome, avec des noms de colonnes explicites — « Solde locataire » plutôt que « 49_3 » — et sans colonne sans titre ni nom dupliqué. Évitez les cellules fusionnées : ajoutez plutôt une colonne de regroupement.

La raison est simple : l’assistant lit vos tableaux comme des données, pas comme une image. Un tableau dont le sens repose sur sa disposition visuelle — des cellules fusionnées qui groupent, des sous-totaux intercalés, un titre dans la marge — perd tout son sens une fois lu ligne par ligne.

![Exemple de tableau bien structuré pour PIERRE](/images/ok.png 'Bon exemple : un vrai tableau, une ligne par entrée, en-têtes explicites.')

![Exemple de feuille en mise en page visuelle inexploitable](/images/ko.png 'À éviter : une mise en page visuelle, dont le sens disparaît dès qu’on la lit ligne à ligne.')

**Les images ne sont pas lues.** Ni les fichiers image déposés tels quels, ni les images insérées dans vos documents. Un organigramme ou un logigramme en image sera invisible pour l’assistant : doublez-le d’une description en texte.

**Relisez ce que vous déposez dans une source publique.** Un document affecté à l’assistant ouvert aux locataires sera lu par eux. N’y placez pas un annuaire nominatif ni une note interne.

## Si quelque chose ne va pas

| Ce que vous constatez                          | Cause                                                                | Ce que vous faites                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `Encyclopédie indisponible`                    | L’application n’est pas connectée au serveur                         | Vérifiez la connexion, puis `Réessayer`                                                |
| Un export reste `Absent`                       | La livraison n’a pas eu lieu, ou le nom du fichier ne correspond pas | Demandez la livraison à votre direction informatique, ou déposez l’archive complète    |
| Une ligne reste `Non affecté`                  | Aucun assistant ni module n’a été coché                              | Ouvrez la configuration et cochez au moins un destinataire                             |
| Badge `KO`                                     | Le fichier n’a pas pu être lu                                        | La version précédente reste en service : corrigez le fichier, redéposez, reconstruisez |
| Un format est refusé                           | Le format n’est pas exploitable comme texte structuré                | Convertissez le document ; les PDF et images ne sont pas interprétés                   |
| L’assistant ignore un document pourtant déposé | Document mis en page comme une plaquette, ou jamais publié           | Reprenez-le en texte structuré, puis `Reconstruire`                                    |

## Qui peut y accéder

Les seuls comptes disposant du statut administrateur.
