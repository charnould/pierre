---
title: 'Construire un commun numérique pour le mouvement HLM'
description: 'Pourquoi le mouvement HLM gagnerait à faire du logiciel un actif partagé plutôt qu’une dépendance, et ce que cela suppose de changer dans la façon de concevoir ses outils métier.'
audience: decideur
sidebar:
  order: 1
  label: 'Manifeste'
---

Le mouvement HLM construit des communs immobiliers depuis plus d’un siècle et demi. À l’heure où l’intelligence artificielle rebat les cartes de l’outillage métier, il peut aussi construire ses communs numériques — et faire du logiciel un actif partagé plutôt qu’une dépendance subie.

Ce texte rassemble les convictions économiques, techniques et collectives qui fondent **PIERRE** et ses [trois communs ouverts](/communs/).

## 300 M€ par an, cinq milliards en vingt ans

Le mouvement HLM consacre chaque année environ **300 millions d’euros** à ses applications métier. Sur les vingt dernières années, à parc et à prix recalculés : [plus de cinq milliards d’euros](/comprendre/300-millions/).

Le problème n’est pas tant le montant que ce que le mouvement obtient en échange. Ni les locataires, ni les collaborateurs de terrain, ni les directions informatiques, ni les directions générales ne se déclarent satisfaits de leurs outils — et cela malgré l’engagement réel de celles et ceux qui ont porté ces systèmes, souvent dans des conditions budgétaires contraintes.

Les progrès de l’intelligence artificielle rendent aujourd’hui possible une nouvelle génération de logiciels HLM. L’enjeu cesse d’être purement technologique ; il devient collectif : organiser cette transformation sans reproduire les dépendances d’hier.

## On ne greffe pas l’IA sur les logiciels d’hier

Au fil des décennies, les logiciels HLM historiques ont beaucoup accumulé. Trop d’écrans, trop de dette technique, trop de feuilles de route qui s’étirent. Cette accumulation n’est la faute de personne en particulier : elle est la conséquence mécanique de vingt ans de demandes d’évolution empilées sur des socles conçus avant l’internet mobile. Mais elle a un effet, et il est mesurable : les outils divergent lentement des pratiques du quotidien.

Introduire l’intelligence artificielle dans les processus HLM ne consiste pas à superposer un assistant conversationnel à des logiciels inchangés. Il faut reprendre le logiciel lui-même, et d’abord la structure des données sur laquelle il repose.

PIERRE place donc l’intelligence artificielle aux côtés du collaborateur, et non à sa place : l’agent instruit les dossiers, vérifie les pièces et prépare les décisions ; l’humain conserve systématiquement le jugement et la validation. Ce n’est pas une précaution rhétorique, c’est un choix d’architecture — l’assistant produit des brouillons, jamais des actes.

## Pas de données métier, pas d’IA métier

Sans données structurées et à jour, aucun système ne peut interpréter sérieusement un dossier locatif. Sans données réelles, aucun modèle spécialisé ne peut être entraîné. **L’IA HLM ne se décrète pas : elle se construit, en commençant par la donnée.**

[Core Data HLM](/core-data-hlm/) pose cette fondation : un référentiel minimal, robuste, intelligible par les humains comme par les machines. Ce langage commun permet d’interpréter les situations transverses — aux coutures entre gestion locative, impayés, travaux et vacance — et ouvre la voie à des modèles spécialisés souverains comme à un savoir-faire procédural partagé.

## Le mouvement HLM n’a pas les contraintes de Wall Street

À l’échelle du mouvement, les volumes se comptent en millions de logements, de réclamations, de bons de commande et de quittances. Le « temps réel », lui, s’apprécie en minutes et non en millisecondes. Rapportée à un bailleur, cette échelle est anecdotique au regard de ce que peut traiter aujourd’hui un serveur unique.

Dans ce contexte, une architecture simple n’est pas un manque d’ambition : c’est un choix d’ingénierie assumé, qui privilégie la robustesse, l’auditabilité et la sobriété budgétaire. Ce parti pris est documenté en détail dans [SQLite et un harnais suffisent pour le logement social français](/installer/sqlite-et-harnais/) (en anglais).

Cette sobriété ne se fait pas au détriment de la sécurité. Chaque bailleur choisit son fournisseur d’intelligence artificielle et son niveau d’exposition, jusqu’à une inférence entièrement hébergée sur son propre matériel, sans aucun flux sortant ([les quatre paliers de souveraineté](/decider/souverainete/)).

Les informations qui identifient directement un locataire — nom, adresse, téléphone, courriel — sont retirées du dossier avant qu’il ne parte vers le modèle de langage. Ce qu’il en reste, une situation, des dates, des montants, suffit à raisonner sur le cas sans permettre d’identifier qui que ce soit. Chaque session de travail de l’agent s’exécute dans un environnement isolé et détruit après usage, et les échanges réseau imposent un chiffrement résistant aux futurs ordinateurs quantiques. La [page consacrée à la sécurité et au RGPD](/decider/securite-rgpd/) détaille chacun de ces mécanismes et désigne, pour chacun, le fichier du code qui l’implémente.

Auto-hébergeable, l’instance place vos données à Paris, à Dijon ou dans votre propre salle serveur, à votre discrétion. Auditable, son implémentation peut être éprouvée ligne à ligne.

## Le logiciel comme actif commun

Le modèle historique des logiciels HLM repose sur des licences onéreuses, des projets d’intégration coûteux et une forte dépendance à l’éditeur. PIERRE prend une autre voie.

Son code est accessible, auditable et auto-hébergeable. Tous les bailleurs sociaux peuvent le télécharger, l’installer et l’utiliser gratuitement pour leurs propres besoins, sans licence ni coût par utilisateur, et proposer des améliorations qui profitent à l’ensemble du mouvement. [Ce que la licence autorise exactement](/comprendre/licence/) est écrit noir sur blanc, seuil de revenus et clause de vérification compris — y compris le fait que le code bascule dans le domaine public si l’éditeur disparaît sans successeur.

Son modèle économique repose sur les contributions libres du mouvement HLM, dans l’esprit de nombreux projets ouverts. Sa gouvernance reste à inventer, à l’intersection de l’USH, des fédérations, des bailleurs et de leurs besoins.

## Rejoindre la co-construction

Un commun ne vaut que par celles et ceux qui s’en emparent. Un nouvel outil demande toujours un effort ; en utiliser une vingtaine, sans cohérence d’interface ni continuité entre les processus, en demande davantage encore, chaque jour.

PIERRE abaisse les obstacles à l’adoption en offrant une expérience cohérente d’un métier à l’autre. Mais un logiciel ne transforme pas à lui seul les pratiques : l’implication des équipes, l’exemplarité du management, la formation et l’accompagnement du changement demeurent décisifs.

PIERRE se construit aujourd’hui avec [Grand Dijon Habitat](https://www.granddijonhabitat.fr/). Les organismes qui souhaitent contribuer à ce commun numérique, éprouver un pilote ou en développer les usages sont invités à rejoindre la co-construction : [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org).
