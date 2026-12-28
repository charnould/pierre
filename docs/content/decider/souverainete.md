---
title: 'Souveraineté numérique'
description: 'Situer votre organisme sur quatre paliers de souveraineté, du cloud européen à l’inférence entièrement interne, et savoir ce que vous pouvez reprendre si PIERRE s’arrête.'
audience: decideur
sidebar:
  order: 1
  label: 'Souveraineté numérique'
---

Dans le logement social, la souveraineté numérique ne se réduit pas à la conformité au RGPD. Elle touche à une réalité stratégique bien connue des directions générales et des conseils d’administration : **comment intégrer l’intelligence artificielle sans recréer une dépendance à un éditeur, sans céder ses données métier et sans exposer les informations des locataires à des lois extraterritoriales ?**

La réponse de PIERRE tient en deux idées. D’abord, rien n’est mutualisé : il n’existe aucun service central, aucune base partagée entre bailleurs, et votre instance fonctionne sans jamais interroger l’éditeur. Ensuite, le niveau d’exposition n’est pas imposé : c’est un curseur que vous placez, et que vous pouvez déplacer.

## Ce sur quoi vous gardez la main

**Le code.** L’intégralité du logiciel — serveur, application de bureau, outils en ligne de commande, schéma de données — est publique et auditable. Votre responsable de la sécurité ou un cabinet externe peut l’examiner ligne à ligne, y compris les mécanismes de protection des données et les tests qui les vérifient. [Ce que la licence autorise](/comprendre/licence/) est écrit noir sur blanc.

**Les données.** Elles vivent dans une base SQLite unique, sur votre serveur. Elles suivent le standard ouvert [Core Data HLM](/core-data-hlm/). Si vous quittez PIERRE demain, vous repartez avec l’intégralité de vos données, de vos activités et de vos documents en clair, immédiatement exploitables ailleurs.

**L’hébergement.** Votre instance tourne sur un serveur qui vous appartient : votre propre salle serveur, un hébergeur français ou un hébergeur européen. Aucune donnée ne transite par un service de l’éditeur.

**Le fournisseur d’intelligence artificielle et les canaux de contact.** Vous apportez vos propres accès, et vous en changez quand vous voulez : cloud européen, cloud international, ou modèle hébergé sur votre propre matériel. Les modèles spécialisés qui qualifient les messages, contrôlent les attestations et transcrivent les notes vocales s’exécutent déjà entièrement sur le processeur de votre serveur.

**La clé de chiffrement.** Une clé maître unique, détenue par votre seul organisme, chiffre les accès à vos prestataires. Même si vos sauvegardes sont déposées sur un espace externe, personne ne peut les exploiter sans cette clé. Les échanges réseau imposent par ailleurs un chiffrement conçu pour résister aux futurs ordinateurs quantiques, ce qui importe pour des dossiers locatifs qui gardent leur sensibilité pendant des décennies.

## Placer votre curseur : quatre paliers

| Palier                                    | Hébergement                                       | Modèle de langage                               | Flux sortants vers l’IA                                                                     | Exposition hors Union européenne                        |
| ----------------------------------------- | ------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **1 · Maîtrisé et performant**            | Serveur dédié dans l’Union européenne             | Cloud international, avec vos propres accès     | Le dossier, sans les informations identifiant directement le locataire                      | Encadrée par contrat de sous-traitance et clauses types |
| **2 · Entièrement européen**              | Serveur en France ou salle serveur interne        | Cloud européen                                  | Le dossier, sans les informations identifiant directement le locataire, traité dans l’Union | Aucune                                                  |
| **3 · Intelligence artificielle interne** | Votre salle serveur ou un serveur dédié en France | Modèle hébergé sur votre propre matériel        | Aucun                                                                                       | Aucune, et aucun sous-traitant d’IA                     |
| **4 · Confinement maximal**               | Salle serveur interne, flux sortants bloqués      | Modèle interne, sans canaux de contact externes | Aucun                                                                                       | Aucune                                                  |

```mermaid
flowchart LR
  P1["Palier 1<br/>Serveur UE<br/>+ cloud international"] --> P2["Palier 2<br/>Serveur FR<br/>+ cloud européen"]
  P2 --> P3["Palier 3<br/>Serveur FR<br/>+ IA interne"]
  P3 --> P4["Palier 4<br/>Salle serveur confinée<br/>zéro flux sortant"]
```

**Changer de palier ne migre aucune donnée.** Passer du palier 1 au palier 2, ou l’inverse, se fait en changeant un réglage : aucun collaborateur n’est dérangé et l’historique reste intact. En revanche, **monter au palier 3 ou 4 suppose d’acquérir et d’exploiter un serveur doté de cartes graphiques** — la page [Choisir son intelligence artificielle](/decider/intelligence-artificielle/) en donne les prérequis et les ordres de grandeur. Ce n’est pas un réglage, c’est un investissement : ne le présentez pas en comité comme une bascule instantanée.

Le palier 4 mérite une précision : PIERRE envoie des compteurs d’usage à l’éditeur, et il n’existe aucun réglage pour les désactiver. Sur un réseau dont les flux sortants sont bloqués, ces envois échouent sans conséquence et l’application continue de fonctionner. C’est la façon de s’y opposer, et nous le détaillons dans la [page sécurité](/decider/securite-rgpd/).

## L’objection la plus dure : « et si le projet s’arrête ? »

| Question posée en conseil d’administration            | Réponse                                                                                                                                                                                                                                                           |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Que se passe-t-il si le projet PIERRE s’arrête ?**  | Votre instance continue de fonctionner indéfiniment, sans mise à jour : aucune licence n’est vérifiée au démarrage et aucun service distant n’est nécessaire pour travailler.                                                                                     |
| **Et si l’éditeur est racheté ?**                     | La licence prévoit que tout successeur devient concédant et qu’elle continue de s’appliquer telle quelle. Vos droits d’usage sont préservés, mais votre interlocuteur change : ce n’est donc pas une indépendance totale, et nous ne le présentons pas comme tel. |
| **Et si l’éditeur disparaît sans successeur ?**       | Le code, les exécutables et les poids des modèles basculent automatiquement dans le domaine public à la clôture de la liquidation. N’importe quel prestataire pourrait alors en reprendre la maintenance.                                                         |
| **Nos données servent-elles à entraîner un modèle ?** | Jamais par PIERRE ni par les modèles exécutés sur votre serveur. Pour un fournisseur cloud, cela dépend du contrat que vous signez avec lui : les offres professionnelles des principaux fournisseurs l’excluent, et c’est à vérifier dans le vôtre.              |
| **Pouvons-nous faire auditer le code ?**              | Oui, intégralement, y compris par un cabinet externe de votre choix.                                                                                                                                                                                              |
| **La réversibilité est-elle garantie ?**              | Vos données sortent au format ouvert [Core Data HLM](/core-data-hlm/), et la base reste un fichier SQLite lisible par n’importe quel outil du marché.                                                                                                             |

Ce qui reste à votre charge, et que nous n’enjolivons pas : traiter PIERRE comme un outil que vous pourriez devoir reprendre ou quitter, et non comme un service dont la pérennité vous serait garantie par contrat.

## Pour approfondir

- Évaluer le coût de chaque palier : [Coûts et budget](/decider/couts/)
- Les flux, les sous-traitants et les limites connues : [Sécurité, DPO et RGPD](/decider/securite-rgpd/)
- Comparer les fournisseurs d’intelligence artificielle : [Choisir son intelligence artificielle](/decider/intelligence-artificielle/)
