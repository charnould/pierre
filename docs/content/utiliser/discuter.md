---
title: 'Discuter avec un assistant'
description: 'Interroger l’assistant de votre organisme sur une procédure ou une donnée, et savoir ce qu’il faut vérifier dans sa réponse.'
audience: metier
sidebar:
  order: 2
  label: 'Discuter'
---

`Discuter` est la conversation avec l’assistant de votre organisme. Vous posez une question, joignez un document si besoin, et il répond à partir des procédures déposées par votre organisme et des données auxquelles votre compte a droit.

## À quoi ça sert

Obtenir une information ou une aide à la rédaction **sans ouvrir de dossier** : retrouver une procédure interne, vérifier une coordonnée d’agence, comprendre une règle, reformuler un message.

**Ce n’est pas le lieu pour traiter une réclamation ou un impayé.** Pour cela, ouvrez le module correspondant : l’échange y reste attaché au dossier, ce qui n’est pas le cas ici.

> [!IMPORTANT]
> **Une réponse peut être fausse, et elle aura l’air juste.** C’est l’engagement que vous prenez à chaque connexion. Un assistant ne dit pas « je ne suis pas sûr » : il formule avec le même aplomb ce qu’il sait et ce qu’il déduit mal. Avant de transmettre à un locataire ou de fonder une décision sur une réponse, vérifiez les trois choses qui coûtent le plus cher quand elles sont fausses : **les montants, les dates et les étapes d’une procédure**. Pour le reste, la réponse vous fait gagner du temps ; pour celles-là, remontez à la source.

## Lire l’écran

La conversation se tient dans une barre posée en bas de l’écran. Sur l’[Accueil](/utiliser/accueil/), elle est toujours là ; ailleurs, la loupe de la barre de titre (`Rechercher ou demander`) l’ouvre. Après votre premier message, elle s’allonge vers le haut et le fil s’installe au-dessus de la saisie.

À droite de la saisie, un menu permet de **changer d’assistant** si plusieurs vous sont ouverts. Un trombone apparaît si l’assistant accepte les documents.

En haut de la conversation, `Nouvelle discussion` repart de zéro, `Agrandir` lui donne toute la hauteur et `Replier` la range. **Replier n’efface rien** : changez d’écran, ouvrez un dossier, puis revenez-y avec `Reprendre la discussion`. Si la réponse arrive entre-temps, un point s’affiche sur la loupe.

Pendant qu’il prépare sa réponse, un indicateur de réflexion s’affiche, parfois accompagné du nombre d’**outils utilisés**. Ces outils sont les opérations que l’assistant enchaîne pour répondre : lire vos documents, interroger les données, consulter la chronologie d’un dossier. Le nombre est purement indicatif — il signale que l’assistant a travaillé sur vos données plutôt que répondu de mémoire. Selon le réglage choisi par votre organisme, le détail peut être masqué, résumé ou déplié.

Vous pouvez `Arrêter` une génération en cours, puis `Regénérer` si elle a échoué ou été interrompue.

<kbd>Entrée</kbd> envoie le message ; <kbd>Maj</kbd> + <kbd>Entrée</kbd> passe à la ligne ; <kbd>Échap</kbd> replie la conversation. Quand vous tapez un nom ou une adresse, la barre propose aussi les [dossiers correspondants](/utiliser/accueil/#la-barre).

## Faire

### Changer d’assistant

Le menu de profil affiche le nom de chaque assistant ouvert à votre compte. **Changer d’assistant arrête la génération en cours et efface la conversation** : une nouvelle discussion commence. Le texte que vous étiez en train d’écrire, lui, est conservé. Ce n’est pas un bogue — chaque assistant a ses propres sources et ses propres instructions, et mélanger les deux produirait des réponses incohérentes.

### Joindre un document

Si l’assistant l’autorise, cliquez sur le trombone ou glissez vos fichiers sur la conversation. Les documents, tableurs, images et fichiers texte sont acceptés, dans la limite de cinq fichiers, 10 Mo par fichier et 20 Mo au total. Un message explicite vous avertit si l’une de ces limites est dépassée, si le format n’est pas pris en charge, ou si le fichier est déjà joint.

Ces documents servent à la conversation en cours et ne sont pas ajoutés aux sources de votre organisme.

### Répondre à un questionnaire

Quand l’assistant a besoin d’une précision, une carte s’affiche au-dessus de la saisie avec une ou plusieurs questions et leurs propositions, plus la possibilité de répondre librement. S’il y en a plusieurs, une progression vous indique où vous en êtes.

## Bien faire

**Une question, un sujet.** Deux messages clairs valent mieux qu’un paragraphe qui mélange trois dossiers : l’assistant répondra bien au premier et mal aux deux autres.

**Demandez la source.** « Sur quel document te fondes-tu ? » est la question la plus utile que vous puissiez poser. Si l’assistant ne sait pas répondre, traitez sa réponse avec prudence et signalez-le à votre administrateur.

**Pour un dossier identifié, préférez le module métier.** Dans une réclamation ou un impayé, l’assistant connaît déjà le dossier, et votre échange reste dans son historique.

**Signalez une mauvaise réponse.** Votre administrateur relit les conversations et corrige les sources à partir de ce qu’il y trouve ([Relire les conversations](/utiliser/administrer/conversations/)). Une réponse insuffisante que personne ne signale se reproduira chez un collègue.

## Si quelque chose ne va pas

| Message                                                    | Cause                                                          | Ce que vous faites                                                                |
| ---------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `L’assistant est indisponible.`                            | Réseau coupé, session expirée ou incident serveur              | `Réessayer` ; si cela persiste, reconnectez-vous, puis prévenez un administrateur |
| `La nouvelle discussion n’a pas pu s’ouvrir.`              | Même cause ; la discussion en cours est intacte                | Recommencez dans un instant                                                       |
| `Une erreur s'est produite chez le fournisseur de modèle.` | Le fournisseur d’intelligence artificielle est indisponible    | `Réessayer` ; si l’échec revient, patientez quelques minutes                      |
| `Génération interrompue.`                                  | La réponse a été coupée                                        | `Regénérer`, ou reformulez plus simplement                                        |
| La barre ne propose que `Un nom, une adresse…`             | Aucun assistant n’est en service dans votre organisme          | Demandez à votre administrateur d’en mettre un en service                         |
| L’assistant ignore une procédure pourtant en vigueur       | Le document n’a pas été déposé, ou pas affecté à cet assistant | Signalez-le à votre administrateur                                                |

## Qui peut y accéder

Toute personne connectée. Les assistants visibles dépendent de ceux que votre organisme a ouverts et de ceux qui ont été attribués à votre compte.
