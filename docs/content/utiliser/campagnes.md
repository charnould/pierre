---
title: 'Campagnes'
description: 'Préparer une campagne adressée à plusieurs centaines de locataires, vérifier chaque message avant l’envoi, et savoir ce qui ne se rattrape pas une fois parti.'
audience: metier
sidebar:
  order: 8
  label: 'Campagnes'
---

`Campagnes` prépare une campagne : un ensemble de locataires, un enchaînement de canaux, un aperçu message par message, puis un envoi réel ou un simple avancement des dossiers sans rien envoyer.

> [!CAUTION]
> **Un envoi par lots ne se rappelle pas.** Une fois `Appliquer la campagne` confirmé, les messages partent et il n’existe aucun moyen de les rattraper : ni dans PIERRE, ni chez le prestataire. Une variable mal choisie, c’est le mauvais montant ou le mauvais nom chez plusieurs centaines de foyers. Les trois précautions de la rubrique « Bien faire » ne sont pas des conseils de confort.

Les dossiers individuels se traitent dans [Impayés](/utiliser/impayes/).

## À quoi ça sert

Dire la même chose à beaucoup de monde, avec le bon canal selon les coordonnées réellement disponibles, et garder au dossier la trace de qui a été contacté.

Deux boutons, deux conséquences très différentes :

| Bouton                  | Effet                                                                         |
| ----------------------- | ----------------------------------------------------------------------------- |
| `Traiter sans envoyer`  | Avance les dossiers — phase, étiquettes — **sans envoyer le moindre message** |
| `Appliquer la campagne` | **Envoie réellement**, de façon irréversible                                  |

## Lire l’écran

Trois vues, jamais superposées : la **liste** des campagnes à l’arrivée, l’**éditeur** quand vous créez ou ouvrez une campagne, et l’**historique** des exécutions d’une campagne. `Retour` ramène toujours à la liste.

La liste affiche le nom, la description, le dernier auteur de modification et la date de la dernière exécution.

## Composer une campagne

### La campagne elle-même

| Champ                  | Rôle                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `Nom` et `Description` | Identité dans la liste. Le nom est obligatoire                                        |
| `Source`               | Aujourd’hui les comptes locataires. Les autres sources affichent `Bientôt disponible` |
| `Rapports conservés`   | Combien d’exécutions passées garder en historique                                     |
| `Notifier le référent` | Prévenir le gestionnaire de chaque dossier concerné                                   |

### L’acheminement

Vous déclarez un canal initial, puis autant de **canaux de repli** que nécessaire : si le premier ne peut pas aboutir, le suivant est tenté. Un canal de repli n’est pas un doublon — le locataire ne reçoit qu’un seul message.

Les canaux disponibles vont de la messagerie enrichie au SMS, au courriel, à la lettre simple, à la lettre avec accusé de réception et à la lettre recommandée électronique. Pour chaque canal, vous précisez l’action, l’objet, le message, et le cas échéant un modèle de courrier.

`Phase d’arrivée` indique vers quelle phase de recouvrement les dossiers avancent après la campagne. Elle doit exister dans le paramétrage actuel.

### Les variables du message

C’est le mécanisme le plus utile et le plus dangereux de l’écran. Dans le texte, **taper `/` ouvre la liste des champs insérables** : toutes les colonnes de la source, plus la date du jour. Le champ est remplacé, pour chaque destinataire, par la valeur de son propre dossier.

Concrètement, un message écrit ainsi :

> Bonjour, sauf erreur votre solde s’élève à `/solde` au `/date du jour`. Nous vous invitons à nous contacter avant le 15 pour convenir ensemble d’une solution.

devient, pour chaque locataire, un message portant **son** solde et la date d’envoi.

Deux pièges reviennent systématiquement. Choisir un champ voisin du bon — le solde total au lieu de la part exigible, le nom du titulaire au lieu de celui du contact — produit un message parfaitement formé et parfaitement faux. Et un champ vide pour certains dossiers laisse un blanc au milieu de la phrase : l’aperçu est le seul endroit où vous le verrez.

### Qui est visé

Restreignez l’audience par phase, par action, par étiquettes requises ou exclues, par fourchette de dette et par nombre de mois d’impayés. Si une phase, une action ou une étiquette disparaît du paramétrage, la campagne refuse de s’enregistrer et de s’exécuter tant qu’elle y fait référence : c’est volontaire, cela évite d’envoyer sur un critère qui n’existe plus.

## Lire l’aperçu

Dès que la source est active, un résumé apparaît : nombre de lignes, de dossiers éligibles, de dossiers **sans canal utilisable**, et la répartition par canal. Le tableau détaille chaque destinataire, sa dette, ses coordonnées et le canal retenu pour lui.

**L’icône d’aperçu ouvre le message tel que cette personne le recevra**, variables remplacées. C’est la seule vérification qui compte vraiment.

## Faire

| Bouton                  | Confirmation demandée        |
| ----------------------- | ---------------------------- |
| `Enregistrer`           | Aucune                       |
| `Traiter sans envoyer`  | `Traiter sans envoyer ?`     |
| `Appliquer la campagne` | `Appliquer la campagne ?`    |
| `Supprimer`             | `Supprimer cette campagne ?` |

Après exécution, PIERRE indique le nombre d’envois acceptés, ou le nombre de dossiers avancés.

L’historique liste chaque exécution : date, auteur, avec ou sans envoi, et compteurs de réussites, d’échecs et d’envois en cours. Un clic sur une ligne ouvre le dossier du locataire concerné.

## Bien faire

**Ouvrez trois aperçus au hasard avant d’appliquer.** Pas un : trois, pris dans des situations différentes — un dossier à forte dette, un dossier récent, un dossier sans courriel. C’est ainsi qu’on repère une variable mal choisie ou un blanc au milieu d’une phrase.

**Faites une première exécution avec `Traiter sans envoyer`**, sur un filtre restreint à quelques dossiers. Vous vérifiez la phase d’arrivée et l’écriture au dossier sans qu’aucun locataire ne reçoive rien.

**Relisez l’audience avant de confirmer.** Le nombre affiché de dossiers éligibles est votre dernier garde-fou : s’il vous surprend, ne confirmez pas. Un filtre mal refermé transforme une relance ciblée en campagne générale.

**Évitez les envois en fin de journée et en fin de semaine.** Un message qui annonce une échéance ou une difficulté arrive chez des personnes qui ne pourront joindre personne avant lundi.

**Gardez une trace de la décision.** Qui a validé cette campagne, sur quel périmètre et pourquoi : l’historique conserve l’auteur et la date, mais pas la raison. Une note au dossier ou dans la description de la campagne la conserve.

**Gardez les modèles de courrier simples.** Les champs du document doivent correspondre aux colonnes de la source, sans mise en page élaborée.

## Si quelque chose ne va pas

| Ce que vous constatez                      | Cause                                                              | Ce que vous faites                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `Source bientôt disponible`                | Seuls les comptes locataires sont ouverts à ce jour                | Restez sur cette source                                                                        |
| Beaucoup de dossiers sans canal utilisable | Coordonnées absentes ou invalides dans le progiciel de gestion     | Ajoutez un canal de repli postal, et signalez les coordonnées erronées à qui gère ce progiciel |
| `Aucun champ trouvé.`                      | Le nom tapé après `/` ne correspond à aucune colonne               | Effacez et laissez la liste s’afficher pour choisir                                            |
| `RCS enrichi bientôt disponible`           | Les parcours conversationnels ne sont pas encore ouverts           | Utilisez l’enchaînement de canaux successifs                                                   |
| L’historique est vide                      | Aucune exécution, ou rapports non conservés                        | Vérifiez le nombre de rapports conservés dans la campagne                                      |
| Une campagne refuse de s’enregistrer       | Elle référence une phase ou une étiquette supprimée du paramétrage | Retirez la référence obsolète dans l’audience ou la phase d’arrivée                            |

## Qui peut y accéder

Les collaborateurs dont le compte inclut le module `Campagnes`. Compte tenu du caractère irréversible des envois, ce droit mérite d’être attribué avec parcimonie ([Ouvrir les accès](/utiliser/administrer/utilisateurs/)).
