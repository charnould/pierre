---
title: 'Obtenir une synthèse'
description: 'Générer un briefing 360° sur un bail, un client, un lot ou un bâtiment dans PIERRE avant un rendez-vous ou une commission.'
sidebar:
  order: 15
  label: 'Synthèse'
---

`Obtenir une synthèse` produit un **texte de briefing** sur un locataire, un client, un lot ou un bâtiment, pour une période donnée. Vous arrivez à un rendez-vous avec le contexte déjà rassemblé.

Cette page décrit uniquement l’écran `Obtenir une synthèse`. Les données utilisées sont celles publiées dans l’[encyclopédie](/manuel/20-admin-encyclopedie/). Pour une question libre, sans numéro interne, préférez [Discuter](/manuel/10-discuter/).

## À quoi ça sert

La synthèse sert à **préparer un échange** : visite, commission, appel d’un locataire. PIERRE relit les données mises à disposition sur l’identifiant que vous saisissez, dans la période demandée, et rédige un texte que vous pouvez copier.

Ce n’est pas un dossier vivant : il n’y a pas d’historique d’actions à y laisser. Pour agir, ouvrez ensuite le métier concerné.

## Qui peut y accéder

Les personnes connectées dont le compte inclut le module `Obtenir une synthèse`.

## Lire l’écran

Deux panneaux dès l’ouverture, séparés par une poignée de redimensionnement :

| Côté   | Titre utile | Contenu                                                               |
| ------ | ----------- | --------------------------------------------------------------------- |
| Gauche | Contexte    | Formulaire : objet, identifiant, période, précisions, pièces jointes. |
| Droite | Résultat    | La synthèse, ou l’état vide.                                          |

Si l’instance connaît vos exports, une carte `Données disponibles` liste les tables importées. Une table `absente` ne pourra pas nourrir la synthèse : `Les synthèses reflètent les données mises à disposition et peuvent donc être incomplètes.`

## Remplir le formulaire

### Objet de la synthèse

| Choix       | Champ d’identifiant   | Exemple de saisie |
| ----------- | --------------------- | ----------------- |
| `Locataire` | `Numéro du locataire` | `18732`           |
| `Client`    | `Numéro du client`    | `CLI-4521`        |
| `Lot`       | `Numéro du lot`       | `00297-00099`     |
| `Bâtiment`  | `Numéro du bâtiment`  | `00297`           |

L’identifiant est **interne** (celui de vos exports). Sans lui, le bouton de génération reste inactif. Changer d’objet **efface** une synthèse déjà produite.

### Période, contexte et pièces jointes

- **Période** (`Bornes incluses`) : curseur de 2000 à 2029, affiché sous la forme `2015 – 2020`.
- **Contexte additionnel** (optionnel) : précisions utiles pour orienter le texte (objet du rendez-vous, point de vigilance).
- **Pièces jointes** (optionnel) : jusqu’à 5 fichiers, PDF / Office / images / texte, 10 Mo chacun, 20 Mo au total.

## Générer et relire

| Commande                                              | Rôle                                                     |
| ----------------------------------------------------- | -------------------------------------------------------- |
| `Générer la synthèse`                                 | Premier lancement.                                       |
| `Regénérer la synthèse`                               | Relance avec le même formulaire (ou après modification). |
| <kbd>Cmd</kbd> ou <kbd>Ctrl</kbd> + <kbd>Entrée</kbd> | Équivalent du bouton.                                    |
| <kbd>Échap</kbd> pendant la génération                | Annule la génération en cours.                           |
| <kbd>Échap</kbd> avant toute synthèse                 | Revient à l’accueil et **vide** le formulaire.           |

> [!NOTE]
> **Paramétrage du prompt système** — Le prompt système suivi par l’agent n’est pas livré pré-rempli avec l’instance. Dans `Administration → Synthèses`, collez le fichier [`synthese.md`](/core-intelligence-hlm/parametrages/synthese.md) (documenté dans [Réaliser une synthèse](/core-intelligence-hlm/prompts/realiser-une-synthese/)), puis cliquez sur `Enregistrer`. Le module reste « non paramétré » tant que cette entrée n’est pas complétée.

`Copier` place le texte dans le presse-papiers (`Copié` le confirme). Il n’y a pas d’export Word sur cet écran.

## Bonnes pratiques

- **Utilisez le vrai identifiant interne**, pas le nom du locataire. La synthèse ne cherche pas « Mme Dupont ».
- **Resserrez la période** autour de ce dont vous avez besoin : vingt-neuf années produisent un texte plus dilué.
- **Dites l’objet du rendez-vous** dans le contexte additionnel : PIERRE oriente le briefing.
- **Regardez `Données disponibles` avant de vous étonner d’un trou.** Une table absente explique une synthèse courte.

## Si quelque chose ne va pas

| Situation                                       | Que faire                                                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Le bouton reste grisé                           | Saisissez un identifiant, et vérifiez que la période est cohérente.                        |
| `Erreur de génération.`                         | Réessayez ; si cela revient, contrôlez l’identifiant et les données publiées.              |
| La synthèse ignore tout un pan de la vie du lot | L’export correspondant n’est pas dans l’encyclopédie, ou n’est pas affecté à ce module.    |
| L’écran est blanc au premier instant            | Attendez une seconde : les largeurs de panneaux se chargent.                               |
| Vous vouliez garder le texte                    | `Copier` avant de quitter : <kbd>Échap</kbd> (sans synthèse) ou l’accueil referme l’écran. |
