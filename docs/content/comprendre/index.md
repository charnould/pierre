---
title: 'Qu’est-ce que PIERRE'
description: 'Comprendre ce que PIERRE change concrètement au travail des équipes d’un bailleur social, ce qu’il ne fait pas, et où en est réellement le projet.'
audience: decideur
sidebar:
  order: 0
  label: "Vue d'ensemble"
---

**PIERRE est un logiciel métier unique pour les équipes d’un bailleur social, dans lequel une intelligence artificielle travaille à côté du collaborateur : elle instruit le dossier, croise les faits et prépare la réponse ; le collaborateur relit, arbitre et valide.** Il est gratuit pour les organismes de logement social, son code est auditable, et il s’installe sur un serveur que vous choisissez.

Il est aujourd’hui en version alpha et se construit avec [Grand Dijon Habitat](https://www.granddijonhabitat.fr/). L’ensemble des modules ouverts est en cours de test, y compris sur le terrain. L’[état du projet](/comprendre/etat-du-projet/) dit précisément où en est chaque module.

## Le problème que PIERRE prend au sérieux

Un gestionnaire qui prépare un entretien ouvre cinq ou six écrans. Le logement dans un outil, le bail dans un autre, le solde exigible dans le progiciel comptable, les versements de la caisse d’allocations familiales dans un export, les réclamations dans une messagerie, les travaux en cours dans un module de commandes, l’attestation d’assurance dans un dossier partagé. Il reconstitue à la main, chaque fois, une situation que le système d’information connaît déjà par morceaux.

Ce n’est pas un problème de confort. **Les situations les plus coûteuses se nouent précisément aux coutures entre ces écrans** : une coupure d’aide au logement qui amorce un impayé et que personne ne relie à temps ; un logement vacant retenu par un bon de travaux non soldé ; un écart persistant entre ce qui est engagé et ce qui est facturé sur une résidence.

Ajouter un assistant conversationnel à cet empilement ne résout rien : il parlerait, sans rien savoir. C’est la raison pour laquelle PIERRE commence par réunir les métiers dans une même application et par donner aux données [un langage commun](/communs/), avant de faire intervenir la moindre intelligence artificielle.

## Ce que font les équipes dans PIERRE

| Ce que fait le collaborateur                      | Ce que PIERRE prépare pour lui                                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| [Réclamations](/utiliser/reclamations/)           | Qualification automatique du message entrant, dossier complet du locataire, proposition de réponse à relire   |
| [Impayés](/utiliser/impayes/)                     | Suivi par phase, détection des coupures d’aide au logement, diagnostic de situation, plan d’apurement chiffré |
| [Relocation](/utiliser/relocation/)               | Suivi d’une rotation : départ, travaux, disponibilité du logement et prochaine entrée                         |
| [Assurances](/utiliser/assurances/)               | Suivi des échéances, contrôle local des attestations et relances graduées                                     |
| [Dossiers](/utiliser/dossiers/)                   | Fiche et historique d’un locataire ou d’un logement, et discussion avec l’assistant sur ce dossier            |
| [Campagnes](/utiliser/campagnes/)                 | Campagne multicanal avec repli automatique d’un canal sur l’autre, et aperçu dossier par dossier              |
| [Rapports](/utiliser/rapports/)                   | Contrôles et rapports périodiques exécutés seuls, diffusés aux équipes concernées                             |
| [Discuter avec un assistant](/utiliser/discuter/) | Réponses adossées à vos propres procédures, pour les équipes comme pour les locataires                        |

Deux modules sont annoncés et vides, les attributions et les ventes. L’[état du projet](/comprendre/etat-du-projet/) tient cette liste à jour.

La collaboration n’est pas un module à part : mentions, tâches, notes vocales transcrites sur votre serveur, messages, courriels, courriers postaux et recommandés fonctionnent dès le premier jour, sans ressaisie ni option payante.

## Ce que PIERRE ne fait pas

Le dire franchement fait gagner du temps à tout le monde.

**PIERRE ne remplace pas votre progiciel de gestion locative.** Il le lit, l’enrichit et lui rend ce que les équipes ont produit. Son coût s’ajoute donc au vôtre, il ne s’y substitue pas — et [le budget](/decider/couts/) le présente ainsi.

**PIERRE ne décide pas.** Il prépare. Chaque réponse, chaque courrier et chaque plan d’apurement passe par une relecture humaine avant d’exister pour un locataire. La seule exception, les rapports que vous planifiez vous-même, est nommée et encadrée dans la page consacrée à la [sécurité et au RGPD](/decider/securite-rgpd/).

**PIERRE ne se déploie pas seul.** Un logiciel ne transforme pas des pratiques : l’implication des équipes, l’exemplarité du management, la formation et l’accompagnement du changement restent décisifs, et ne figurent dans aucune ligne de notre grille budgétaire.

## L’objection la plus fréquente : et si l’intelligence artificielle se trompe ?

Elle se trompera. La question n’est pas de l’éviter mais de savoir ce que cela coûte, et la réponse tient à une règle d’architecture : **l’assistant produit des brouillons, jamais des actes.** Une qualification de réclamation est modifiable d’un clic ; une réponse préparée s’affiche pour relecture avant envoi ; un plan d’apurement est un document que le gestionnaire valide et signe. Tout ce qui est produit, proposé, modifié ou envoyé est tracé au dossier, avec son auteur et son horodatage.

Ce qui reste à votre charge, et que nous n’enjolivons pas : former les équipes à relire plutôt qu’à accepter, et relire les conversations des premières semaines pour corriger les sources et les instructions. La page [sécurité et RGPD](/decider/securite-rgpd/) traite ce sujet en détail, parce que c’est celui qui engage votre responsabilité.

## Par où continuer

- **[Le manifeste](/comprendre/manifeste/)** — pourquoi le mouvement HLM gagnerait à faire du logiciel un actif commun plutôt qu’une dépendance.
- **[300 millions d’euros par an](/comprendre/300-millions/)** — l’estimation sourcée de ce que coûtent aujourd’hui les applications métier du secteur.
- **[Ce que la licence autorise](/comprendre/licence/)** — ce que « gratuit pour les bailleurs » veut dire exactement.
- **[Le dossier de comité](/decider/)** — souveraineté, budget, sécurité et choix du modèle d’intelligence artificielle.
