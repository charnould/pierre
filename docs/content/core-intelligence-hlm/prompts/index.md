---
title: 'Prompts procéduraux'
description: 'Comprendre et adapter les prompts procéduraux de PIERRE rédigés en français contrôlé (ASD STE-100), et maîtriser les balises injectées automatiquement.'
audience: metier
sidebar:
  order: 1
  label: 'Guide des prompts'
  group:
    label: 'Prompts procéduraux'
    icon: 'ph:chat-centered-text'
---

Un prompt procédural est la consigne donnée à l’IA pour analyser un dossier à partir des données de votre serveur. Contrairement à une simple phrase libre, ces prompts suivent une écriture en **« français contrôlé »** (inspirée de [ASD STE-100](https://fr.wikipedia.org/wiki/Anglais_technique_simplifi%C3%A9)) : phrases courtes, règles explicites, interdiction stricte d’inventer une information absente et séparation claire entre faits, constats et points d’attention.

## Les trois prompts publiés

- **[Réaliser une synthèse](/core-intelligence-hlm/prompts/realiser-une-synthese/)** — Consignes que votre organisme ajoute à l’assistant du module « Dossiers », avant un rendez-vous, une commission ou une passation.
- **[Répondre à une réclamation](/core-intelligence-hlm/prompts/repondre-a-une-reclamation/)** — Conseiller opérationnel du chargé de clientèle : proposition de réponse au locataire ou point de situation (module « Réclamations »).
- **[Analyser un dossier d’impayés](/core-intelligence-hlm/prompts/analyser-un-dossier-impayes/)** — Conseiller opérationnel du chargé de recouvrement : lecture financière, coupures APL et prochaine étape utile (module « Impayés »).

## Les trois balises techniques à conserver intactes

Lorsque vous copiez-collez et adaptez un prompt dans `Administration`, PIERRE remplace automatiquement ces balises au démarrage de chaque micro-VM :

| Balise                 | Ce que PIERRE injecte automatiquement                                                                                                              | Faut-il la modifier ?            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `{{workflow-payload}}` | L’identifiant du dossier ouvert (`id_bail`, `id_reclamation` ou `id_lot`) et, selon le module, la mission demandée (`context`)                     | **Non** — conserver telle quelle |
| `{{knowledge-schema}}` | La description annotée des données auxquelles l’assistant a accès : tables, clés, valeurs possibles, bornes et explications                        | **Non** — conserver telle quelle |
| `<session>`            | La date et l’heure courantes dans le fuseau déclaré par votre organisme, à défaut `Europe/Paris`, et la date d’extraction de chaque jeu de données | Injectée automatiquement         |

## Comment adapter un prompt à votre organisme sans coder

Vous pouvez modifier le texte en français ordinaire directement dans `Administration` pour refléter les pratiques de votre bailleur :

- **Ton et signature** : préciser le vouvoiement, la formule de politesse de votre organisme ou les coordonnées de votre centre de relation client ;
- **Seuils et délais internes** : indiquer par exemple votre délai d’engagement d’intervention ou le seuil à partir duquel proposer un accompagnement social ;
- **Rubriques de sortie** : préciser ce qu’une note de commission doit toujours rappeler dans votre organisme (CALEOL, comité impayés, revue de patrimoine).

> [!TIP]
> **Tester sans risque** — Les trois méthodes ci-dessous produisent des propositions affichées à l’écran : rien n’est envoyé à un locataire et aucun dossier n’est modifié sans validation humaine. Vous pouvez donc les ajuster librement et comparer le résultat en temps réel. Seules les rapports que vous planifiez vous-même s’exécutent sans personne devant l’écran, et elles sont limitées aux analyses et notifications internes ([sécurité et RGPD](/decider/securite-rgpd/)).
