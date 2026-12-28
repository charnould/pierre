---
title: 'Le dossier de comité de direction'
description: 'Réunir les quatre pièces qu’une direction générale, une direction financière et un délégué à la protection des données doivent avoir lues avant d’autoriser un pilote PIERRE.'
audience: decideur
sidebar:
  order: 0
  label: "Vue d'ensemble"
---

Avant d’ouvrir un serveur ou de mobiliser la direction informatique, quatre personnes doivent pouvoir se prononcer sur le même socle factuel : la direction générale, la direction financière, le délégué à la protection des données et la direction informatique. Cette rubrique rassemble les quatre pièces nécessaires, et elle est écrite pour être imprimée.

Si vous ne savez pas encore ce que fait PIERRE, commencez par [Comprendre](/comprendre/) : cette page suppose la question réglée et traite de la décision.

## Les quatre faits à présenter

**La licence ne coûte rien à un bailleur, et il n’y a rien à signer.** Un organisme qui installe PIERRE pour sa propre activité ne paie ni licence, ni droit par utilisateur. Un seuil de revenus existe, mais il ne concerne que le fait de revendre PIERRE ou un service qui en dépend : [ce que la licence autorise exactement](/comprendre/licence/) est détaillé, clause de vérification comprise.

**PIERRE coûte environ 0,40 € par logement et par an** sur un parc de 10 000 logements — un serveur et un fournisseur d’intelligence artificielle, et rien d’autre. Ce montant s’ajoute au coût de votre progiciel de gestion locative, qu’il ne remplace pas, et il n’inclut pas le temps de vos équipes. Les canaux de contact, eux, restent un budget tiers facturé par le prestataire que vous choisissez, selon votre usage. [La grille complète](/decider/couts/) le dit ainsi.

**Vos données restent chez vous, dans une base SQLite et au format ouvert [Core Data HLM](/core-data-hlm/), et vous choisissez votre fournisseur d’intelligence artificielle** — jusqu’à une inférence entièrement hébergée sur votre propre matériel, sans aucun flux sortant de votre réseau. Les informations qui identifient directement un locataire sont retirées du dossier avant tout appel au modèle. [Quatre paliers de souveraineté](/decider/souverainete/) vous situent.

**Le déploiement n’est pas un grand projet informatique.** Pas de refonte de votre progiciel, pas d’interface à développer : une commande pour installer le serveur, un premier export pour démarrer, et une application de bureau qui ne stocke aucune donnée métier sur les postes.

> [!WARNING]
> **Ce que vous autorisez aujourd’hui est un pilote.** PIERRE est en version alpha. L’ensemble des modules ouverts est en cours de test, y compris sur le terrain. L’avancement module par module est publié dans [l’état du projet](/comprendre/etat-du-projet/).

## Les quatre pièces du dossier

| Pièce                                                                            | Ce qu’elle tranche                                                                           | Qui la lit                                                      |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| [1 · Souveraineté numérique](/decider/souverainete/)                             | Où vivent les données, qui voit quoi, ce qu’il advient si l’éditeur disparaît                | Direction générale, conseil d’administration                    |
| [2 · Coûts et budget](/decider/couts/)                                           | Ce que cela coûte réellement, y compris ce que notre grille n’inclut pas                     | Direction financière                                            |
| [3 · Sécurité, DPO et RGPD](/decider/securite-rgpd/)                             | Les flux, les sous-traitants, la responsabilité en cas d’erreur de l’IA, les limites connues | Délégué à la protection des données, responsable de la sécurité |
| [4 · Choisir son intelligence artificielle](/decider/intelligence-artificielle/) | Cloud européen, cloud international ou inférence sur votre matériel                          | Direction informatique, avec arbitrage de la direction générale |

## Qui fait quoi

| Interlocuteur                                     | Décisions et actions                                                                           | Temps à prévoir                                    |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| **Direction générale / conseil d’administration** | Arbitrer le palier de souveraineté, le mode d’hébergement et le budget                         | Une réunion                                        |
| **Direction financière**                          | Valider la grille de coûts et le seuil de revenus de la licence                                | Une heure                                          |
| **Délégué à la protection des données / RSSI**    | Valider le choix du fournisseur d’IA, les sous-traitants et l’analyse d’impact                 | Une à deux heures                                  |
| **Direction informatique**                        | Provisionner le serveur, diffuser l’application, planifier l’alimentation et ouvrir les canaux | Une demi-journée, plus une à deux heures par canal |
| **Métiers et administrateur fonctionnel**         | Déposer les procédures, créer les comptes, fixer les règles d’apurement                        | Une demi-journée                                   |

Ces durées sont des estimations issues du déploiement conduit avec Grand Dijon Habitat, et non des moyennes observées sur un panel d’organismes. Elles excluent les délais de commande du serveur et de propagation du nom de domaine.

## L’objection la plus dure : pourquoi faire confiance à un projet d’une seule personne ?

C’est la question que tout conseil d’administration doit poser, et elle mérite mieux qu’une réponse rassurante.

PIERRE est aujourd’hui porté par un éditeur de très petite taille. Si cet éditeur disparaît, un organisme qui aurait bâti sa relation locataire dessus se retrouverait sans support. Trois éléments limitent ce risque, aucun ne l’annule.

Le code est lisible, auditable et s’installe sans aucune dépendance à un service de l’éditeur : une instance continue de fonctionner indéfiniment sans mise à jour. Les données vivent dans une base SQLite et au format ouvert [Core Data HLM](/core-data-hlm/), réexportables à tout moment vers n’importe quel autre outil — c’est précisément l’objet des [communs ouverts](/communs/). Et la licence prévoit qu’en cas de dissolution sans successeur, le code bascule automatiquement dans le domaine public, ce qui permettrait à n’importe quel prestataire d’en reprendre la maintenance.

Ce qui reste à votre charge : considérer PIERRE comme un outil que vous pourriez devoir reprendre ou quitter, et non comme un service dont la pérennité vous est garantie. Un pilote sur un périmètre restreint, avec des données réexportables, est la bonne façon de s’en assurer.

## Calendrier réaliste d’un premier pilote

1. **Cadrage, une heure** — Direction, délégué à la protection des données et direction informatique choisissent le palier de souveraineté, arbitrent auto-hébergement ou hébergement géré, et retiennent un fournisseur d’intelligence artificielle.
2. **Mise en ligne et premier essai sans données nominatives** — La direction informatique installe le [serveur](/installer/serveur/) et charge soit le parc fictif fourni, soit un premier export de votre progiciel débarrassé des informations nominatives, pour juger la qualité des réponses sans aucun risque.
3. **Ouverture à une équipe pilote** — Diffusion de l’[application](/installer/desktop/) sur cinq à dix postes, dépôt de vos premières procédures, relecture des conversations pendant deux à trois semaines, puis décision d’ouvrir les [canaux locataires](/installer/canaux/) et l’alimentation quotidienne.
