---
title: 'Manuel utilisateur'
description: "Guide quotidien de l'application Desktop PIERRE : prise en main, modules métier (réclamations, impayés, synthèses, automatisations) et administration."
sidebar:
  order: 0
  label: "Vue d'ensemble"
---

Ce manuel décrit l’usage quotidien de l’**application Desktop PIERRE** : se connecter, ouvrir un métier, traiter un dossier, et — pour les administrateurs — ouvrir PIERRE aux collègues et lui confier les documents de l’organisme.

Il s’adresse aux **collaborateurs** et aux **référents** qui utilisent l’outil. L’installation serveur et la création du premier compte administrateur sont détaillées dans [Installation & Paramétrage](/installation/). La préparation des fichiers avant dépôt figure dans [Préparer vos documents pour PIERRE](/manuel/20-admin-encyclopedie/#preparer-vos-documents-pour-pierre).

## Prendre en main

1. **Se connecter au serveur de l’organisme** — Au premier lancement, [Paramètres](/manuel/02-parametres/) affiche le formulaire de connexion (serveur, e-mail professionnel, mot de passe).
2. **Retrouver ses métiers et tâches sur l’accueil** — Après connexion, l’[Accueil](/manuel/01-accueil/) affiche les métiers autorisés pour votre compte et vos quatre colonnes de suivi quotidien.
3. **Ouvrir l’administration (administrateurs uniquement)** — L’entrée `Administration` n’apparaît dans la barre de titre que si votre compte dispose du statut **administrateur**.

- **[Accueil](/manuel/01-accueil/)** — Portes métier autorisées et quatre colonnes de suivi : notifications, tâches, tâches assignées et activités.
- **[Paramètres](/manuel/02-parametres/)** — Connexion au serveur, avatar, nom d’affichage, compagnon de bureau, extraits de l’accueil et mises à jour.

## Modules métier

- **[Discuter](/manuel/10-discuter/)** — Interroger l’assistant de l’organisme à partir de l’encyclopédie et des profils ouverts à votre compte.
- **[Traiter les réclamations](/manuel/11-reclamations/)** — Tableau par paniers des demandes locataires, tiroir dossier, rédaction assistée et actions en lot.
- **[Piloter les impayés](/manuel/12-impayes/)** — Suivi du recouvrement par phase, tendance de dette, relances multicanal et plan d’apurement.
- **[Créer des automatisations](/manuel/13-automatisations/)** — Programmer des rapports d’analyse périodiques générés par PIERRE et diffusés en notification.
- **[Contacter par lots](/manuel/14-contacter-par-lots/)** — Campagnes multicanal avec repli automatique (RCS, SMS, courriel, courrier) et aperçu ligne à ligne.
- **[Obtenir une synthèse](/manuel/15-synthese/)** — Générer un briefing 360° sur un bail, un client, un lot ou un bâtiment avant un rendez-vous.

## Administration

- **[Encyclopédie](/manuel/20-admin-encyclopedie/)** — Déposer Core Data HLM et documents internes, gérer les affectations et publier via Reconstruire.
- **[Utilisateurs](/manuel/21-admin-utilisateurs/)** — Gabarits de profils, création de comptes, import CSV en lot et gestion du statut administrateur.
- **[Prestataires](/manuel/22-admin-prestataires/)** — Nom de l’organisme, fuseau horaire, modèle de langage (BYOK), canaux CM.com et gabarit email.
- **[Agents conversationnels](/manuel/23-admin-chatbot/)** — Configurer le chatbot public (default) et les agents internes spécialisés (JSON, prompt, icône).
- **[Conversations](/manuel/24-admin-conversations/)** — Relire et qualifier les échanges des assistants afin d’enrichir l’encyclopédie et les prompts.
- **[Statistiques](/manuel/25-admin-statistiques/)** — Suivre la consommation en jetons du modèle et inspecter le journal détaillé des traitements.
- **[Paramétrer les impayés](/manuel/26-admin-repayment/)** — Configurer repayment.json, les messages RCS/courriel et les balises des modèles Word.

## Comment lire ces pages

Chaque écran suit exactement le même plan :

| Rubrique                   | Ce que vous y trouvez                                      |
| -------------------------- | ---------------------------------------------------------- |
| À quoi ça sert             | Le travail que l’écran permet de faire.                    |
| Qui peut y accéder         | Compte connecté, module, chatbot ou statut administrateur. |
| Lire l’écran               | Ce que vous voyez : colonnes, tiroirs, états vides.        |
| Les actions                | Les boutons, dans l’ordre d’un vrai usage.                 |
| Bonnes pratiques           | Quelques habitudes qui évitent les allers-retours.         |
| Si quelque chose ne va pas | Les messages de l’application et la suite à donner.        |

> [!NOTE]
> **Modules encore en construction** — Les modules `Piloter les attributions` et `Piloter les ventes` apparaissent dans les droits et l’administration, mais leur écran de travail est encore vide : ils auront leur page dès leur ouverture.
