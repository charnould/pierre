---
title: 'Administration · Conversations'
description: "Relire, filtrer et qualifier les échanges des assistants PIERRE pour enrichir l'encyclopédie et améliorer les prompts système."
sidebar:
  order: 24
  label: 'Admin · Conversations'
---

L’écran `Conversations` sert à relire ce que les personnes ont demandé à un assistant, puis à qualifier la qualité de l’échange pour les administrateurs qui amélioreront ensuite l’encyclopédie ou les prompts système.

Cette page décrit uniquement l’écran `Administration → Conversations`. La consommation du modèle se lit dans [Administration · Statistiques](/manuel/25-admin-statistiques/).

## À quoi ça sert

1. Retrouver les questions posées aux assistants, par les collaborateurs ou par le public.
2. Juger si la réponse était utile, exacte et claire.
3. Laisser une trace qu’un autre administrateur pourra lire avant de compléter l’encyclopédie ou un prompt système.

## Qui peut y accéder

Seuls les comptes **administrateur** voient `Administration → Conversations`.

## Lire la liste et ouvrir un échange

Chaque ligne montre la première question, la personne ou `Public`, l’assistant, la dernière activité, puis l’état de revue (`Non revue`, `Revue`, `Action requise`, `Résolue`) et la note. La recherche porte sur le texte des messages et l’adresse de la personne, avec trois filtres : état de revue, public et assistant.

Un clic ouvre le fil complet et son contexte. La consommation en jetons et les appels d’outils internes se consultent dans [Statistiques](/manuel/25-admin-statistiques/).

## Qualifier un échange

### 1. Choisir un statut

- `Revue` : lu, aucune suite nécessaire ; - `Action requise` : connaissance à compléter, prompt
  à ajuster ou comportement à corriger ; - `Résolue` : la correction demandée a été appliquée.

### 2. Noter et catégoriser si nécessaire

Attribuez une appréciation de 1 à 5 (ou `Sans note`) et cochez les catégories d’anomalie
éventuelles (lacune de connaissance, réponse incorrecte, incomplète, hors sujet, manque de
clarté, prompt ambigu, échec d’outil).

### 3. Commenter et enregistrer

Ajoutez un commentaire exploitable par un autre administrateur (les commentaires s’empilent dans
l’ordre chronologique), puis cliquez sur `Enregistrer`.

## Bonnes pratiques

- Qualifiez d’abord les conversations `Non revue`, puis reprenez régulièrement le filtre `Action requise` avant de passer chaque sujet à `Résolue`.
- Écrivez le commentaire pour un collègue qui n’a pas lu l’échange : ce qui manque et où le corriger.
- Notez l’utilité réelle de la réponse, pas sa longueur.

## Si quelque chose ne va pas

| Situation                                                 | Que faire                                                                              |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `Cette revue a été modifiée par un autre administrateur.` | L’écran recharge la revue : relisez la dernière version, puis enregistrez de nouveau.  |
| `Conversations indisponibles`                             | Cliquez sur `Réessayer` ; si le message persiste, vérifiez la joignabilité du serveur. |
