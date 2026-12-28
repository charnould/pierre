---
title: 'Réaliser une synthèse'
description: 'Savoir ce que fait déjà l’assistant du module Dossiers, et lui ajouter les consignes propres à votre organisme.'
audience: technique
sidebar:
  order: 1
  label: 'Réaliser une synthèse'
---

L’assistant du module « Dossiers » fonctionne dès l’installation : sa méthode est intégrée au serveur. Votre organisme peut y ajouter ses propres consignes. Elles complètent la méthode, elles ne la remplacent pas.

## Ce que la méthode intégrée garantit

- Le dossier ouvert est un bail (`id_bail`) ou un logement (`id_lot`). Il est lu sur le serveur avant la première réponse.
- Quatre demandes ont un format fixe : rendez-vous, note de commission, passation, point sur tous les baux du client. Toute autre question reçoit une réponse courte.
- Chaque affirmation importante porte une date ou un montant. Une donnée absente est dite absente.
- Contesté, l’assistant relit les données, puis corrige ou maintient en citant un fait.
- Il ne propose aucune décision de commission et ne porte aucun jugement sur la personne.

Le texte complet est public : [`about.md`](https://github.com/charnould/pierre/blob/master/server/utils/prompts/dossiers.md).

## Ajouter vos consignes

Déposez-les dans `Administration → Dossiers`. Le fichier de départ est [`synthese.md`](/core-intelligence-hlm/parametrages/synthese.md) :

```markdown title="Consignes de départ"
- Cite l’agence et le gestionnaire du logement quand ils figurent dans les données.
- Pour une commission, rappelle les engagements pris avec le locataire et leur date.
- Pour une passation, termine par les trois actions à reprendre en premier.
- Signale tout signalement d’humidité ou de chauffage resté sans intervention depuis plus de 30 jours.
```

Une bonne consigne dit quoi rappeler, dans quel cas, et avec quel seuil. N’y répétez ni les balises `{{workflow-payload}}` et `{{knowledge-schema}}`, ni les règles ci-dessus : elles sont déjà en place.

## Vérifier

Ouvrez un dossier que vous connaissez bien, cliquez sur `Rédige une note pour une commission`, et cherchez votre consigne dans la réponse. Contestez ensuite un fait exact : l’assistant doit le maintenir et citer sa date.

## Si la consigne n’est pas suivie

| Constat                                  | Cause probable                                           | Geste                                                                                  |
| ---------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| L’information demandée n’apparaît jamais | Elle n’est pas dans vos données                          | Vérifiez la table concernée dans l’[Encyclopédie](/utiliser/administrer/encyclopedie/) |
| L’ancienne consigne s’applique encore    | La discussion ouverte a démarré avant votre modification | Rouvrez le dossier                                                                     |
| La réponse devient longue ou mécanique   | Trop de consignes, ou des consignes contradictoires      | Gardez-en cinq au plus                                                                 |
