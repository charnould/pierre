---
title: 'Impayés'
description: 'Suivre un dossier de recouvrement, lire une dette avant de relancer, et construire un plan d’apurement soutenable avec le locataire.'
audience: metier
sidebar:
  order: 4
  label: 'Impayés'
---

`Impayés` rassemble les dossiers de recouvrement, classés par **phase**. Vous y lisez la dette, contactez le locataire ou un partenaire, laissez une trace au dossier et construisez un plan d’apurement.

Les soldes proviennent des écritures comptables que votre direction informatique livre depuis le progiciel de gestion. Les envois à beaucoup de locataires d’un coup se font dans [Campagnes](/utiliser/campagnes/).

## À quoi ça sert

Voir où en est chaque situation, et agir sans perdre le fil : relancer, proposer un échéancier, changer de phase, mentionner un collègue. L’écran ne décide rien à votre place et n’envoie rien tout seul.

Les dossiers se rangent dans des phases — amiable, contentieux, surendettement… — définies par votre organisme. Vous pouvez changer la phase d’un dossier à la main, avec une note expliquant pourquoi. Si votre organisme retire une phase du paramétrage, ses dossiers ne sont pas perdus : ils apparaissent dans `À reclasser`, le temps que vous les rangiez dans une phase actuelle. `À reclasser` n’est pas une phase : on ne peut pas y déplacer un dossier volontairement.

## Lire l’écran

Les phases sont empilées. Une phase qui contient des dossiers affiche son nom, le **nombre de dossiers** et le **total des soldes** ; une phase vide tient sur une ligne. La barre supérieure porte `Actualiser`, et dès qu’un dossier est coché elle propose `Désélectionner` et `Agir sur N dossiers`. La sélection est conservée quand vous passez d’une phase à l’autre.

Sur chaque phase : `Colonnes`, `Effacer les filtres`, `Effacer les tris`. Le tableau montre d’abord `Locataire`, `Client`, `Dette`, `Dette / loyer`, `Courriel`, `Téléphone`, `Référent` et `Dernière action`. La colonne `Alertes` signale un dossier qui a reçu une notification.

| Ce que vous voyez             | Ce que ça veut dire                                                                    |
| ----------------------------- | -------------------------------------------------------------------------------------- |
| `Nom de la phase · 0 dossier` | La phase existe mais ne contient aucun dossier                                         |
| `Aucun dossier correspondant` | La phase contient des dossiers, mais vos filtres sont trop étroits                     |
| `Chargement des soldes…`      | Les écritures comptables sont en cours de lecture                                      |
| Les soldes ne s’affichent pas | Les écritures comptables n’ont pas encore été livrées par votre direction informatique |

## Lire un dossier

Cliquez une ligne. Le panneau de contexte, à gauche, résume la situation.

| Élément                    | Lecture                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| `Dette`                    | Montant, équivalent en mois de loyer, et **tendance** : en hausse, en baisse ou stable              |
| `Courriel`                 | Adresse, accompagnée d’un état de délivrabilité expliqué ci-dessous                                 |
| `Téléphone`                | Numéro, et canaux joignables                                                                        |
| `Référent`                 | Collaborateur en charge, ou `Non affecté`                                                           |
| `Phase`                    | Étape actuelle du recouvrement                                                                      |
| `Dernière tâche` et `Tags` | Dernier geste connu et étiquettes de situation (décès, plus de 65 ans, reprise d’aide au logement…) |

**Les états de délivrabilité méritent d’être compris, parce qu’ils changent ce que vous devez faire.** Une adresse ou un numéro marqué `Invalide` n’a jamais été joignable : la coordonnée est fausse. Un `Rejet temporaire` signale une boîte pleine ou un serveur indisponible : réessayer plus tard a du sens. Un `Rejet définitif` signale une adresse qui n’existe plus : réessayer ne servira jamais à rien, il faut une autre coordonnée.

Dans les trois cas, **la correction ne se fait pas dans PIERRE** : les coordonnées viennent du progiciel de gestion. Signalez-la à qui gère ce progiciel chez vous ; elle sera visible ici après la livraison suivante, généralement le lendemain. En attendant, utilisez un autre canal ou le courrier postal.

L’historique, à droite, mélange vos notes, les gestes consignés, les changements de phase et les **mouvements comptables** réels.

## Faire

| Action                                               | Usage                                                                 |
| ---------------------------------------------------- | --------------------------------------------------------------------- |
| `Laisser une note`                                   | Note interne, avec mention d’un collègue par `@`                      |
| `Créer une tâche` ou `Consigner une action réalisée` | Planifier un geste, ou enregistrer un geste déjà fait                 |
| `Contacter un tiers`                                 | Choisir un modèle de message, puis envoyer ou ouvrir votre messagerie |
| `Créer un plan d’apurement`                          | Ouvrir le formulaire de plan, ou modifier un plan existant            |
| `Importer un courriel`                               | Rattacher un échange reçu ailleurs                                    |
| `Changer la phase`                                   | Déplacer le dossier, avec une note                                    |
| `Changer les tags`                                   | Qualifier la situation du foyer                                       |
| `Affecter à un référent`                             | Désigner qui suit le dossier                                          |

### Contacter un tiers

Le menu propose les modèles que votre organisme a paramétrés : relance au locataire, rappel d’échéance de plan, ou courriel à la caisse d’allocations familiales pour un renvoi de quittances, un rétablissement d’aide au logement ou la transmission d’un plan signé.

Un message envoyé par messagerie enrichie ou SMS part depuis PIERRE. Un courriel à un partenaire ouvre le plus souvent **votre propre messagerie**, puis PIERRE vous demande de confirmer que vous l’avez bien envoyé, afin de garder la trace au dossier.

### Sélectionner plusieurs dossiers

`Agir sur N dossiers` permet de changer la phase d’un lot, d’ajouter ou retirer une étiquette, ou de **demander à l’assistant de préparer quelque chose pour chaque dossier** : une proposition de réponse, une synthèse, ou une autre analyse selon les méthodes que votre organisme a paramétrées. L’assistant traite les dossiers l’un après l’autre, **n’envoie rien**, et dépose chaque résultat dans l’historique du dossier concerné, où vous le relirez.

## Créer un plan d’apurement

C’est l’acte le plus lourd de conséquences du module : un échéancier engage un ménage en difficulté sur plusieurs mois, parfois plusieurs années. Le formulaire réunit en un seul dossier l’identification, la dette, la procédure en cours, l’accompagnement social, le bail, la composition du foyer, le budget et l’échéancier.

### Les deux chiffres qui décident de la soutenabilité

PIERRE calcule deux indicateurs à partir du budget que vous saisissez, et les compare aux seuils que votre organisme a fixés.

**Le taux d’effort** rapporte ce que le ménage consacre au logement — loyer et charges, déduction faite des aides — à ses ressources. Au-delà du plafond retenu par votre organisme, la part du budget absorbée par le logement rend l’échéancier intenable, et le plan échouera.

**Le reste-à-vivre** est ce qu’il demeure chaque jour, par unité de consommation, une fois le logement et l’échéance du plan payés. L’unité de consommation est une façon de comparer des foyers de tailles différentes : le premier adulte compte pour une unité, les autres personnes de plus de quatorze ans pour une demie, les enfants plus jeunes pour trois dixièmes. Un couple avec deux jeunes enfants représente ainsi 2,1 unités. En dessous du plancher retenu par votre organisme, le ménage ne peut pas se nourrir ni se déplacer, et il cessera de payer.

Ces deux seuils sont des **décisions de votre organisme**, pas des réglages techniques : ils se fixent dans [Fixer les règles d’apurement](/utiliser/administrer/impayes/), avec la direction du recouvrement et au regard de la charte départementale de prévention des expulsions, lorsqu’il en existe une.

### Construire l’échéancier

`Ajouter un adulte`, `Ajouter un enfant`, les lignes de budget et `Ajouter une échéance` complètent le dossier. `Enregistrer` le conserve ; `Modifier le plan d’apurement` rouvre le dernier dossier enregistré. `Retour` ramène à la liste sans rien écrire.

## Bien faire

**Lisez la tendance de dette avant de relancer.** Une dette en baisse n’appelle pas le même geste qu’une dette qui file. La première demande un encouragement, la seconde une prise de contact rapide.

**Construisez le plan avec le ménage, pas pour lui.** Un échéancier calculé sur un budget déclaratif approximatif se rompt au deuxième mois. Prenez le temps du relevé réel des ressources et des charges : c’est ce qui distingue un plan tenu d’un plan signé.

**Notez pourquoi vous changez de phase.** La phase seule ne raconte rien. Dans six mois, c’est votre note qui permettra de comprendre la décision — à vous ou à un collègue.

**Méfiez-vous d’un taux d’effort juste sous le plafond.** Le respect du seuil n’est pas une garantie de soutenabilité : c’est un minimum. Un ménage à 34 % d’effort avec un reste-à-vivre au plancher reste en grande fragilité.

## Si quelque chose ne va pas

| Ce que vous constatez                                        | Cause                                                       | Ce que vous faites                                                                                                                                 |
| ------------------------------------------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Les soldes ne se chargent pas                                | Les écritures comptables n’ont pas été livrées              | Demandez à votre administrateur de déposer la livraison et de reconstruire les sources ([Donner ses sources](/utiliser/administrer/encyclopedie/)) |
| `Impossible d’ouvrir le client mail`                         | Aucune messagerie associée sur votre poste                  | Copiez le modèle, ou passez par la messagerie enrichie                                                                                             |
| `Modèle de message invalide`                                 | Le modèle a changé depuis l’ouverture de l’écran            | Resélectionnez-le dans `Contacter un tiers`                                                                                                        |
| Courriel ou téléphone rejeté                                 | Coordonnée erronée ou obsolète dans le progiciel de gestion | Signalez-la à qui gère ce progiciel : elle sera corrigée ici après la livraison suivante                                                           |
| `L’envoi d’e-mails depuis Pierre n’est pas encore configuré` | Le canal courriel n’est pas branché                         | Utilisez votre messagerie ou la messagerie enrichie, et signalez-le à votre administrateur                                                         |
| Le plan ne s’enregistre pas                                  | Un champ obligatoire du foyer ou de l’échéancier est vide   | Complétez la composition du foyer et au moins une échéance                                                                                         |

## Qui peut y accéder

Les collaborateurs dont le compte inclut le module `Impayés`. Ce module est cloisonné : un collaborateur qui n’en dispose pas ne voit aucun dossier social, et aucun assistant ne peut lui en restituer le contenu.
