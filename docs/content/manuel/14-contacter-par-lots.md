---
title: 'Contacter par lots'
description: 'Préparer et exécuter des campagnes multicanal en masse (RCS, SMS, courriel, courrier) avec repli automatique et aperçu ligne à ligne.'
sidebar:
  order: 14
  label: 'Contacter par lots'
---

`Contacter par lots` prépare un **traitement de masse** : une audience de locataires, un enchaînement de canaux (RCS, SMS, courriel, courrier), un aperçu ligne à ligne, puis un envoi réel ou un simple avancement des dossiers.

Cette page décrit uniquement l’écran `Traitements de masse`. Les dossiers individuels se traitent dans [Piloter les impayés](/manuel/12-impayes/). La source active aujourd’hui est l’export des comptes locataires, déposé dans l’[encyclopédie](/manuel/20-admin-encyclopedie/).

## À quoi ça sert

Le module sert à **dire la même chose à beaucoup de monde**, avec le bon canal selon les coordonnées disponibles, et à garder une trace de qui a été contacté.

| Bouton                    | Effet                                                           |
| ------------------------- | --------------------------------------------------------------- |
| `Traiter sans envoyer`    | Avance les dossiers (phase, tags…) **sans** envoyer de message. |
| `Appliquer le traitement` | Envoie réellement, dans la limite des canaux configurés.        |

## Qui peut y accéder

Les personnes connectées dont le compte inclut le module `Contacter par lots`.

## Lire l’écran

Trois vues, jamais superposées :

| Vue        | Quand                             | En-tête                          |
| ---------- | --------------------------------- | -------------------------------- |
| Liste      | À l’arrivée                       | `Traitements de masse`           |
| Éditeur    | `Créer` ou clic sur une ligne     | `Nouveau traitement` ou le nom   |
| Historique | Bouton `Historique` sur une ligne | `Historique` + nom du traitement |

La liste montre le nom, la description, le dernier auteur de modification et la date du dernier run (tris : `Modification`, `Dernier run`, `Nom (A→Z)`). `Retour` quitte l’éditeur ou l’historique vers la liste.

## Composer un traitement

### Traitement

| Champ                  | Rôle                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `Nom` / `Description`  | Identité dans la liste. Le nom est obligatoire à l’enregistrement.                                                 |
| `Source`               | Aujourd’hui : `Comptes locataires`. `Lots locatifs`, `Candidats` et `Réclamations` affichent `Bientôt disponible`. |
| `Rapports conservés`   | Combien d’exécutions garder.                                                                                       |
| `Notifier le référent` | Prévenir le gestionnaire du dossier.                                                                               |

### Acheminement

- `Canaux successifs` — si un canal échoue, le suivant est tenté.
- `Parcours RCS` — enchaînement selon les réponses (`RCS enrichi bientôt disponible`).

Pour chaque canal (`Canal initial`, puis `Fallback N`) : canal, action, objet, message, éventuellement un `Modèle Word` et un `Résumé du courrier`. `Ajouter un fallback` ajoute une étape. Canaux possibles : `RCS`, `SMS`, `Courriel`, `Lettre postale simple`, `Lettre avec accusé de réception`, `Lettre recommandée électronique (LRE)`.

**Variables** : dans le texte, `/` ouvre `Insérer un champ` (colonnes de l’export, plus `Date du jour`).

`Phase d’arrivée` : phase vers laquelle avancent les dossiers après traitement (doit être une phase actuelle du paramétrage Impayés).

### Audience

Restreignez qui est visé : `Phases`, `Actions`, `Tags requis`, `Tags exclus`, fourchette de `Dette`, `Mois d’impayés`. Une phase, une action ou un tag retiré du paramétrage empêche d’enregistrer et d’exécuter le traitement tant qu’il y figure encore.

## Lire l’aperçu

Dès que la source est active, un résumé apparaît : nombre de lignes, d’éligibles, de dossiers `sans route exploitable`, et la répartition par canal. Le tableau détaille : locataire, dette, courriel, téléphone, `Canal résolu`, `Acheminement`. L’icône `Aperçu du message` montre le texte (ou le PDF du courrier) **pour cette personne**.

## Enregistrer, exécuter, supprimer

| Bouton                    | Confirmation                |
| ------------------------- | --------------------------- |
| `Enregistrer`             | —                           |
| `Traiter sans envoyer`    | `Traiter sans envoyer ?`    |
| `Appliquer le traitement` | `Appliquer le traitement ?` |
| `Supprimer`               | `Supprimer ce traitement ?` |

Après exécution : `N envoi(s) accepté(s)` ou `N dossier(s) avancé(s)`.

## Historique d’une exécution

`Historique` liste les runs : date, auteur, `Avec envoi` ou `Sans envoi`, compteurs `réussi(s)` / `échoué(s)` / `en cours`. Chaque run a un statut (`En cours`, `Réussi`, `Échoué`, `Partiel`) et un tableau détaillé : un clic ouvre le dossier locataire.

## Bonnes pratiques

- **Relisez l’aperçu avant d’appliquer.** Une coordonnée absente se voit ici, pas après l’envoi.
- **Testez d’abord `Traiter sans envoyer`** sur un petit filtre, pour vérifier la phase d’arrivée.
- **Un fallback n’est pas un doublon.** C’est le canal suivant si le premier ne peut pas partir.
- **Gardez un modèle Word simple** pour les courriers : les champs doivent correspondre aux colonnes liées.

## Si quelque chose ne va pas

| Situation                            | Que faire                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `Source bientôt disponible`          | Restez sur `Comptes locataires` jusqu’à l’ouverture des autres sources.         |
| Beaucoup de `Sans route exploitable` | Vérifiez e-mails et téléphones dans l’export, ou ajoutez un fallback.           |
| `Aucun champ trouvé.`                | Le nom tapé après `/` ne correspond à aucune colonne.                           |
| `RCS enrichi bientôt disponible`     | Utilisez `Canaux successifs` en attendant les parcours conversationnels.        |
| L’historique est vide                | Aucune application n’a encore eu lieu, ou les rapports n’ont pas été conservés. |
