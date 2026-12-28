---
title: 'Créer des automatisations'
description: "Programmer des rapports d'analyse périodiques générés par PIERRE à heure fixe et notifiés automatiquement aux collaborateurs concernés."
sidebar:
  order: 13
  label: 'Automatisations'
---

`Créer des automatisations` permet de faire travailler PIERRE **à heure fixe** pour produire un rapport d’analyse destiné à l’équipe.

Cette page décrit uniquement l’écran `Automatisations`. Les rapports aboutissent dans les [notifications](/manuel/01-accueil/).

## À quoi ça sert

Une automatisation est une **routine** : un nom, une fréquence, des collaborateurs à prévenir, et un travail que PIERRE recommence tout seul. Elle produit un `Rapport d'analyse` rédigé par PIERRE (points d’attention, revue de dossiers, graphiques…).

## Qui peut y accéder

Les personnes connectées dont le compte inclut le module `Créer des automatisations`.

**Seul le propriétaire** peut modifier, lancer, désactiver ou supprimer une automatisation. Les autres voient la ligne et peuvent ouvrir les **rapports** déjà produits.

## Lire l’écran

L’en-tête affiche `Automatisations` et le nombre. À droite : recherche (`Rechercher…`) et `Créer`. `Trier par` propose : `Dernière génération (récent)` ou `(ancien)`, `Prochaine exécution`, `Propriétaire (A→Z)`, `Nom (A→Z)`, `Type`.

Chaque ligne montre le nom, la description, les avatars des collaborateurs prévenus, le statut de la dernière exécution (`Succès` / `En échec`), la prochaine échéance et `Historique`. Vous pouvez `Épingler` une ligne pour la garder sous les yeux.

| Situation              | Titre                                | Suite                                                    |
| ---------------------- | ------------------------------------ | -------------------------------------------------------- |
| Liste vide             | `Commencez à automatiser vos tâches` | Bouton `Créer une automatisation`.                       |
| Recherche vide         | `Aucun résultat`                     | Élargissez les mots cherchés.                            |
| Sans être propriétaire | `Modification non autorisée`         | Les rapports restent disponibles dans les notifications. |

## Créer ou modifier

`Créer` ouvre `Créer une automatisation`. Un clic sur une ligne dont vous êtes propriétaire ouvre `Modifier l'automatisation`.

### Champs communs

| Champ            | Rôle                                                                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `Nom`            | Visible dans la liste et les notifications.                                                                                             |
| `Description`    | Résumé dans la liste seulement.                                                                                                         |
| `Fréquence`      | `Périodicité` : `Quotidien`, `Hebdomadaire`, `Mensuel`, `Annuel`, jours (`Tous les jours`, `Lun–ven.`, ou jour/date) et heure (`Vers`). |
| `Collaborateurs` | Personnes notifiées à chaque exécution (`Rechercher un collaborateur…`).                                                                |

### Rapport d’analyse

- `Rapports conservés` : combien d’éditions garder.
- `Instructions` : ce que PIERRE doit produire (texte mis en forme : titres, listes, tableaux).

À chaque exécution, PIERRE assemble automatiquement trois éléments sans paramétrage admin préalable :

1. son socle intégré (accès SQLite en lecture seule, qualifications `carl`, mise en forme HTML et graphiques ECharts) ;
2. les données et documents affectés au profil `Générer un rapport` dans [Administration · Encyclopédie](/manuel/20-admin-encyclopedie/) ;
3. le champ `Instructions` propre à l’automatisation.

### Actions du propriétaire

| Bouton                        | Effet                                                       |
| ----------------------------- | ----------------------------------------------------------- |
| `Programmer l'automatisation` | Crée la routine (création).                                 |
| `Sauvegarder`                 | Enregistre les modifications.                               |
| `Lancer maintenant`           | Exécute tout de suite ; le résultat arrive en notification. |
| `Désactiver` / `Réactiver`    | Met en pause ou reprend le calendrier.                      |
| `Supprimer`                   | Confirmation `Supprimer cette automatisation ?`             |
| `Annuler`                     | Ferme sans enregistrer.                                     |

## Historique et rapports

`Historique` ouvre `Historique des rapports` : dates et mention `Rapport`. Un clic ouvre le rapport (fenêtre dédiée ou notification). S’il n’y a encore rien : `Aucun élément généré`.

## Bonnes pratiques

- **Nommez par l’usage**, pas par la technique : `Points chauds avant astreinte`, pas `AUTO_17`.
- **Prévenez les bonnes personnes**, pas tout le service. Chaque exécution notifie la liste.
- **Lancez une fois à la main** après création, pour vérifier le rapport avant d’attendre lundi matin.
- **Gardez les instructions stables.** Un texte clair dans `Instructions` vaut mieux qu’une phrase trop longue à chaque révision.

## Si quelque chose ne va pas

| Situation                                           | Que faire                                                                                      |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `Création impossible` / `Enregistrement impossible` | Vérifiez le nom et la fréquence.                                                               |
| `Modification non autorisée`                        | Demandez au propriétaire, ou dupliquez l’idée dans une nouvelle routine.                       |
| Statut `En échec`                                   | Rouvrez l’automatisation, `Lancer maintenant`, puis lisez le message d’erreur en notification. |
| Personne n’a reçu le rapport                        | Vérifiez la liste `Collaborateurs` et vos notifications.                                       |
