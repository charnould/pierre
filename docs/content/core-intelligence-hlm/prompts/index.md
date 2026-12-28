---
title: 'Prompts procéduraux'
description: 'Comprendre et adapter les prompts procéduraux de PIERRE rédigés en français contrôlé (ASD STE-100), et maîtriser les balises injectées automatiquement.'
sidebar:
  order: 1
  label: 'Guide des prompts'
  group:
    label: 'Prompts procéduraux'
    icon: 'ph:chat-centered-text'
---

Un prompt procédural est la consigne donnée à l’IA pour analyser un dossier à partir des données de votre serveur. Contrairement à une simple phrase libre, ces prompts suivent une écriture en **« français contrôlé »** (inspirée de [ASD STE-100](https://fr.wikipedia.org/wiki/Anglais_technique_simplifi%C3%A9)) : phrases courtes, règles explicites, interdiction stricte d’inventer une information absente et séparation claire entre faits, constats et points d’attention.

## Les trois prompts publiés

- **[Réaliser une synthèse](/core-intelligence-hlm/prompts/realiser-une-synthese/)** — Synthèse opérationnelle 360° d’un bail, d’un client, d’un logement ou d’un bâtiment avant un rendez-vous ou une commission (module « Obtenir une synthèse »).
- **[Répondre à une réclamation](/core-intelligence-hlm/prompts/repondre-a-une-reclamation/)** — Conseiller opérationnel du chargé de clientèle : proposition de réponse au locataire ou point de situation (module « Traiter les réclamations »).
- **[Analyser un dossier d’impayés](/core-intelligence-hlm/prompts/analyser-un-dossier-impayes/)** — Conseiller opérationnel du chargé de recouvrement : lecture financière, coupures APL et prochaine étape utile (module « Piloter les impayés »).

## Les trois balises techniques à conserver intactes

Lorsque vous copiez-collez et adaptez un prompt dans `Administration`, PIERRE remplace automatiquement ces balises au démarrage de chaque micro-VM :

| Balise                 | Ce que PIERRE injecte automatiquement                                                                                                            | Faut-il la modifier ?            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| `{{workflow-payload}}` | L’identifiant du dossier ouvert (`id_bail`, `id_reclamation`, `id_lot`, `batiment`) et la consigne libre saisie par le collaborateur (`context`) | **Non** — conserver telle quelle |
| `{{knowledge-schema}}` | La carte DDL SQLite annotée (`_readme`) déduite de votre base (tables, clés, valeurs discrètes, bornes, descriptions)                            | **Non** — conserver telle quelle |
| `<session>`            | La date/heure courante dans le fuseau de `core.meta.json` (sinon `Europe/Paris`) et la date d’extraction de chaque table Core Data               | Injectée automatiquement         |

## Comment adapter un prompt à votre organisme sans coder

Vous pouvez modifier le texte en français ordinaire directement dans `Administration` pour refléter les pratiques de votre bailleur :

- **Ton et signature** : préciser le vouvoiement, la formule de politesse de votre organisme ou les coordonnées de votre centre de relation client ;
- **Seuils et délais internes** : indiquer par exemple votre délai d’engagement d’intervention ou le seuil à partir duquel proposer un accompagnement social ;
- **Rubriques de sortie** : ajuster les titres de la synthèse 360° à l’ordre du jour de vos commissions (CALEOL, comité impayés, revue de patrimoine).

> [!TIP]
> **Tester sans risque** — Tous les prompts produisent des propositions affichées à l’écran : PIERRE n’envoie jamais un message et ne modifie jamais un dossier sans validation humaine. Vous pouvez donc ajuster vos prompts librement et comparer le résultat en temps réel.
