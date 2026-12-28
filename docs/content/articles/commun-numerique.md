---
title: 'Construire un commun numérique pour le mouvement HLM'
description: 'Manifeste du projet PIERRE : sortir des 300 M€/an de dépendance logicielle, ne pas greffer l’IA sur les outils d’hier et faire du logiciel un actif commun du logement social.'
sidebar:
  order: 1
  label: 'Un commun numérique HLM'
---

Depuis 1853, le mouvement HLM construit des communs immobiliers. À l’heure où l’intelligence artificielle rebat les cartes de l’outillage métier, il peut désormais construire ses communs numériques — et faire du logiciel un actif partagé plutôt qu’une dépendance subie.

Ce texte rassemble les convictions économiques, techniques et collectives qui fondent **PIERRE** et ses trois socles ouverts ([Core Data HLM](/core-data-hlm/), [Core Models HLM](/core-models-hlm/) et [Core Intelligence HLM](/core-intelligence-hlm/)).

## 300 M€/an. Depuis plus de vingt ans

Le mouvement HLM consacre chaque année près de **300 millions d’euros** à ses applications métier. Sur vingt ans, au rythme actuel : [six milliards d’euros](/articles/2026-08-19-300m-for-it/).

Le problème n’est pas tant le montant que ce qu’en obtient en échange le mouvement. Nul ne s’en satisfait, malgré l’engagement réel de celles et ceux qui ont porté ces systèmes. Ni les locataires, ni les collaborateurs, ni les directions informatiques, ni les directions générales.

Les progrès de l’intelligence artificielle rendent aujourd’hui possible une nouvelle génération de logiciels HLM. L’enjeu cesse d’être purement technologique ; il devient collectif : organiser et conduire cette transformation sans reproduire les dépendances d’hier.

## On ne greffe pas l’IA sur les logiciels d’hier

Au fil des décennies, **les logiciels HLM historiques ont trop accumulé**. Trop d’interfaces, trop de dette technique, trop de code spaghetti, trop de feuilles de route qui s’étirent à l’infini. Cette accumulation frustre les utilisateurs, complexifie les processus, introduit des lenteurs et, progressivement mais sûrement, fait diverger les outils des pratiques du quotidien.

À l’image d’un directeur général HLM qui oublierait ce qu’est le métier de gardien, les éditeurs logiciels ont oublié le terrain.

Introduire l’IA dans les processus HLM ne consiste pas à superposer un chatbot à des logiciels inchangés. **Il faut réinventer le logiciel lui-même**, ainsi que la structure des données sur laquelle il repose.

PIERRE est un applicatif **« User-First × IA-First »** : l’intelligence artificielle n’est utile que lorsqu’elle simplifie concrètement le travail et renforce la capacité d’action des équipes. Son principe directeur — **« Human + IA : side-by-side »** — place l’agent aux côtés du collaborateur pour instruire les dossiers, vérifier les pièces et préparer les décisions, tout en laissant systématiquement à l’humain le jugement et la validation.

## Pas de données métier, pas d’IA métier

Sans données structurées et à jour, il n’existe pas de systèmes agentiques capables d’interpréter sérieusement un dossier locatif. Sans données réelles, il n’existe pas non plus de modèles de langage spécialisés. **L’IA HLM ne se décrète pas : elle s’invente et se construit.**

[Core Data HLM](/core-data-hlm/) pose cette fondation : un référentiel de données minimal, robuste et intelligible par les humains comme par les machines. Ce langage commun permet aux agents d’interpréter les situations transverses — aux coutures entre gestion locative, impayés, travaux et vacance — et ouvre la voie à des modèles spécialisés souverains ([Core Models HLM](/core-models-hlm/)) comme à un savoir-faire procédural partagé ([Core Intelligence HLM](/core-intelligence-hlm/)).

## Le mouvement HLM n’a pas les contraintes de Wall Street

À l’échelle du mouvement, les volumes se comptent en millions de logements, de réclamations, de bons de commande et de quittances. Le « temps réel », quant à lui, s’apprécie et se mesure en minutes, non en millisecondes. Divisée par le nombre de bailleurs, cette échelle est — quoi qu’en dise le gotha HLM informatique — anecdotique.

Dans ce contexte, une architecture simple n’est pas un manque d’ambition. C’est un choix d’ingénierie : privilégier la robustesse, l’auditabilité et la sobriété plutôt qu’une complexité inutile et datée. Ce parti pris est documenté en détail dans « [SQLite et un harnais suffisent pour le logement social français](/articles/2026-05-27-rag-sqlite/) » (en anglais).

**La simplicité ne se fait pas au détriment de la sécurité.** PIERRE propose nativement une approche BYOK (_Bring Your Own Key_) graduée jusqu’au 100 % local : chaque bailleur choisit son modèle d’IA, maîtrise ses clés et fixe son niveau d’exposition ([voir les quatre paliers de souveraineté](/installation/decider/souverainete/)). Les colonnes directement identifiantes sont physiquement exclues avant tout appel IA (`shared/pii.ts`), chaque session agentique tourne dans une micro-VM jetable à isolation matérielle stricte (`smolVM`), et les échanges sont protégés par chiffrement TLS 1.3 hybride post-quantique.

Auto-hébergeable, l’instance place vos données à Paris, à Dijon ou dans votre propre datacenter, à votre discrétion. Auditable, son implémentation peut être éprouvée ligne à ligne. Cette architecture a fait l’objet d’une analyse d’impact relative à la protection des données (AIPD) conduite avec [Grand Dijon Habitat](https://www.granddijonhabitat.fr/). Souveraineté et sécurité des données _by design_.

## Le logiciel comme actif commun

Le modèle historique des logiciels HLM repose sur des licences onéreuses, des projets d’intégration coûteux et une forte dépendance à l’éditeur. **PIERRE propose une orthogonale.**

**PIERRE est disponible en open code** : son code est accessible, auditable et auto-hébergeable. Tous les bailleurs sociaux peuvent le télécharger, l’installer et l’utiliser **gratuitement** pour leurs propres besoins (sans licence ni coût par utilisateur), et suggérer des améliorations qui profitent à l’ensemble du mouvement.

Son **modèle économique** repose sur les contributions libres du mouvement HLM, dans l’esprit de très nombreux projets open source. Sa **gouvernance** reste à inventer à l’intersection de l’USH, des fédérations, des bailleurs et de leurs besoins.

PIERRE entend constituer cette première brique de **souveraineté numérique** du mouvement HLM. Parce que l’époque est au _build_.

## Rejoindre la co-construction

Un commun ne vaut que par celles et ceux qui s’en emparent. Un nouvel outil demande toujours un effort ; en utiliser une vingtaine, sans cohérence d’interface ni continuité entre les processus, en demande davantage encore, chaque jour.

PIERRE abaisse les obstacles à l’adoption en offrant une expérience cohérente d’un métier à l’autre. Mais un logiciel ne transforme pas à lui seul les pratiques : l’implication des équipes, l’exemplarité du management, la formation et l’accompagnement du changement demeurent décisifs.

PIERRE se construit aujourd’hui avec [Grand Dijon Habitat](https://www.granddijonhabitat.fr/). Les organismes qui souhaitent contribuer à ce commun numérique, éprouver un pilote ou en développer les usages sont invités à rejoindre la co-construction : [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org).
