---
title: 'Choisir son intelligence artificielle'
description: 'Arbitrer entre un fournisseur cloud européen, un fournisseur international et un modèle hébergé sur votre propre matériel, en connaissant le coût et la limite de chaque option.'
audience: decideur
sidebar:
  order: 4
  label: 'Choisir son IA'
---

**PIERRE ne s’interpose jamais entre votre organisme et l’intelligence artificielle.** Vous choisissez le modèle qui raisonne sur vos dossiers, vous contractualisez et payez directement votre fournisseur, et vous en changez quand vous voulez depuis un écran d’administration. Le projet ne revend pas d’accès et ne prend aucune marge.

Ce choix est le seul de la phase de décision qui engage à la fois le budget, la souveraineté et la qualité des réponses. Il se prend donc en comité, même s’il se met en œuvre en quelques minutes.

Quelle que soit l’option retenue, deux garanties ne changent pas : les informations qui identifient directement un locataire sont retirées avant tout appel au modèle, et les tâches répétitives — qualifier un message, contrôler une attestation, transcrire une note vocale — sont traitées par des modèles exécutés sur le processeur de votre serveur, sans jamais solliciter de fournisseur externe.

## Les trois options

| Option                       | Exemples                                                            | Flux réseau                                                                                   |              Matériel à acquérir              | Budget pour 10 000 logements                      |
| ---------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | :-------------------------------------------: | ------------------------------------------------- |
| **Cloud européen**           | Mistral, ou un hébergeur européen exposant une interface compatible | Union européenne uniquement, sans les colonnes identifiantes                                  |                     Aucun                     | ~20 € à 50 € / mois                               |
| **Cloud international**      | Anthropic, OpenAI                                                   | Hors Union européenne, encadré par contrat de sous-traitance, sans les colonnes identifiantes |                     Aucun                     | ~300 € à 900 € / mois                             |
| **Modèle hébergé chez vous** | Un moteur d’inférence sur votre propre serveur                      | **Aucun flux sortant**                                                                        | **Oui**, un serveur doté de cartes graphiques | Aucun coût par question, plus le coût du matériel |

Ces budgets supposent 10 000 générations par mois et découlent du coût par question mesuré pour chaque modèle par notre banc d’essai, daté. L’écart d’un facteur quinze entre les deux options cloud est donc une mesure, pas une estimation — et il compte davantage dans la décision que le serveur lui-même. [Coûts et budget](/decider/couts/) détaille le calcul complet.

## Ce que nous savons de la qualité, et ce que nous ignorons

Nous publions un banc d’essai ouvert, [OTTO-bench](/core-data-hlm/otto-bench/), qui pose 50 questions métier réelles sur un jeu de données et vérifie les réponses. Deux précautions s’imposent avant de s’en servir comme argument.

**Ce banc d’essai est conçu et publié par le projet lui-même, sur un parc fictif.** Ce n’est pas une évaluation indépendante. Son intérêt est d’être entièrement reproductible : le protocole, les questions et les réponses attendues sont publics, et vous pouvez le rejouer vous-même sur le modèle de votre choix avant de vous décider.

**Les modèles des fournisseurs cloud y obtiennent entre 48 et 50 bonnes réponses sur 50**, selon le modèle et selon qu’on leur fournit ou non une carte de lecture du schéma de données. Le détail par modèle figure dans le tableau de résultats, daté.

**Aucun modèle librement téléchargeable n’a été évalué à ce jour.** Nous ne pouvons donc pas vous dire ce que vaut un modèle hébergé sur votre matériel par rapport à un fournisseur cloud : ce serait une affirmation sans mesure. Si la souveraineté totale est votre priorité, évaluez vous-même le modèle candidat avec l’outil de banc d’essai fourni avant de commander le serveur.

## Ce qu’un modèle doit savoir faire

Les assistants de PIERRE ne se contentent pas de converser : ils interrogent une base de données, lisent une chronologie de dossier et extraient le contenu de documents. Trois exigences en découlent, et un modèle qui ne les remplit pas produira des réponses décevantes quelle que soit sa réputation.

1. **Un appel d’outils fiable**, pour que l’assistant interroge correctement les données sans tourner en boucle.
2. **Une fenêtre de contexte d’au moins 32 768 unités de texte**, pour absorber le schéma de la base, une chronologie complète et d’éventuelles pièces jointes.
3. **La capacité de s’abstenir** lorsqu’une donnée n’existe pas, plutôt que d’inventer. C’est le critère le plus important pour un usage HLM, et c’est précisément ce que mesurent les cinq dernières questions du banc d’essai.

## L’objection la plus dure : « nos données alimentent-elles un modèle ? »

Pour un modèle hébergé sur votre matériel, la question ne se pose pas : rien ne sort.

Pour un fournisseur cloud, **la réponse dépend du contrat que vous signez avec lui, pas de PIERRE.** Les offres professionnelles des principaux fournisseurs excluent contractuellement le réentraînement sur les données transmises par leurs clients, et prévoient une rétention nulle ou courte. C’est à vérifier dans votre contrat et à consigner dans votre registre des traitements — nous ne pouvons pas le garantir à votre place, et tout éditeur qui l’affirmerait sans voir votre contrat vous tromperait.

Ce que PIERRE garantit en revanche, et que votre direction informatique peut vérifier dans le code, c’est que les noms, adresses, courriels et téléphones ne sont pas dans ce qui est transmis.

## Comment mettre en œuvre

La mise en œuvre relève de votre direction informatique et se fait depuis un écran d’administration, sans éditer le moindre fichier sur le serveur. Avant d’enregistrer, PIERRE vérifie que l’adresse répond et que la clé est acceptée : une configuration invalide n’écrase jamais celle qui fonctionne.

Le détail des adresses, des moteurs d’inférence compatibles et des prérequis matériels — y compris la taille de mémoire graphique nécessaire selon le modèle visé — est documenté dans [Prestataires et fournisseurs](/installer/prestataires/).

Un changement de fournisseur se fait sans coupure : une réponse en cours se termine avec l’ancien réglage, puis la question suivante utilise le nouveau modèle, l’historique des conversations restant intact.

## Pour approfondir

- Situer chaque option sur l’échelle de souveraineté : [Souveraineté numérique](/decider/souverainete/)
- Chiffrer précisément : [Coûts et budget](/decider/couts/)
- Ce qui est transmis, et ce qui ne l’est pas : [Sécurité, DPO et RGPD](/decider/securite-rgpd/)
