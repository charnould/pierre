---
title: 'Core Models HLM'
description: 'Comprendre pourquoi trois modèles spécialisés exécutés sur le processeur du serveur valent mieux qu’un grand modèle généraliste pour les tâches répétitives du métier HLM.'
audience: technique
sidebar:
  order: 0
  label: "Vue d'ensemble"
---

**Core Models HLM** est une famille de modèles d’intelligence artificielle librement téléchargeables, auto-hébergeables et spécialisés sur des tâches précises du logement social. Ils fonctionnent directement sur le **processeur** du serveur PIERRE, sans carte graphique et sans aucun appel externe.

Trois modèles la composent aujourd’hui, et chacun fait une chose : **qualifier** les messages entrants et les prestations de travaux, **contrôler** les attestations d’assurance habitation, et **transcrire** les notes vocales. Leurs noms, expliqués en fin de page, renvoient chacun à leur fonction.

## Pourquoi des petits modèles plutôt qu’un grand partout

Un grand modèle de langage excelle à raisonner sur un dossier complexe et à rédiger une réponse nuancée. L’appeler pour classer 50 000 réclamations, 80 000 bons de travaux ou des dizaines de milliers d’attestations serait en revanche lent, coûteux, et instable d’un jour à l’autre — le même message pouvant recevoir deux classements différents à une semaine d’intervalle.

PIERRE combine donc les deux approches.

| Tâche                                                      | Modèle                                    | Coût par appel                                                       | Temps             | Où il s’exécute                               |
| ---------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------- | ----------------- | --------------------------------------------- |
| **Qualifier une réclamation ou une prestation de travaux** | **CARL**                                  | Aucun                                                                | 33 ms             | Sur le processeur de votre serveur            |
| **Contrôler une attestation d’assurance habitation**       | **PÉPIN**                                 | Aucun                                                                | ~50 ms            | Sur le processeur de votre serveur            |
| **Transcrire une note vocale**                             | **MORSE**                                 | Aucun                                                                | Quasi temps réel  | Sur le processeur de votre serveur            |
| **Raisonner sur un dossier, rédiger, dialoguer**           | Le modèle de langage que vous avez choisi | Selon votre fournisseur, ou aucun si le modèle est hébergé chez vous | Quelques secondes | Chez votre fournisseur, ou sur votre matériel |

« Aucun coût par appel » s’entend par sollicitation : le serveur qui les exécute, lui, est payé — il est chiffré dans [Coûts et budget](/decider/couts/). L’intérêt n’est pas seulement budgétaire : en structurant les textes bruts, les pièces et les notes vocales dans une nomenclature **stable et reproductible**, ces trois modèles rendent possibles des tableaux de bord fiables, des alertes immédiates et des analyses croisées entre réclamations et travaux, ce qu’un classement variable d’un jour à l’autre interdirait.

## Les trois modèles

- **[CARL](/core-models-hlm/carl/)** — Qualifie en 33 ms, médiane mesurée sur processeur, aussi bien les messages entrants de locataires ou de candidats que les prestations unitaires de travaux, dans un contrat unifié de 11 clés couvrant les métiers, ouvrages, lieux, espaces, actes, imputations et signaux, plus un arbre de qualification de relation client à 267 codes.
- **[PÉPIN](/core-models-hlm/pepin/)** — Contrôle en environ 50 ms les attestations d’assurance habitation au format PDF sur cinq points — nature du document, risques locatifs couverts, titulaire, adresse, période de couverture — et rend un verdict structuré.
- **[MORSE](/core-models-hlm/morse/)** — Transcrit les notes vocales en français, entièrement en mémoire sur votre serveur, sans qu’aucun flux audio ne sorte de l’organisme.

| Modèle                               | Entrée                                | Sortie                                |          Latence |
| ------------------------------------ | ------------------------------------- | ------------------------------------- | ---------------: |
| **[CARL](/core-models-hlm/carl/)**   | Message brut ou libellé de prestation | Contrat unifié à 11 clés              |            33 ms |
| **[PÉPIN](/core-models-hlm/pepin/)** | Attestation d’assurance au format PDF | Cinq contrôles, extraction et verdict |           ~50 ms |
| **[MORSE](/core-models-hlm/morse/)** | Enregistrement vocal                  | Texte français transcrit en mémoire   | Quasi temps réel |

Les latences sont des médianes mesurées sur le serveur de référence décrit dans [Installer](/installer/serveur/) ; elles varient avec le processeur.

> [!NOTE]
> **Deux niveaux de maturité à ne pas confondre.** CARL publie ses mesures de fiabilité : jeu de test, taux d’erreur, comportement en cas de doute. **PÉPIN ne les publie pas encore**, alors qu’il contrôle des pièces justificatives. MORSE, enfin, n’est pas un modèle spécialisé conçu pour le logement social : c’est un modèle généraliste de transcription, embarqué et exécuté localement.

## Pourquoi ces noms

Chaque modèle porte un nom court qui renvoie à sa fonction.

- **CARL**, en hommage à [Carl von Linné](https://fr.wikipedia.org/wiki/Carl_von_Linn%C3%A9), le « grand nomenclateur » qui a posé les bases de la nomenclature binominale moderne : CARL ordonne et classe dans un langage commun les réclamations et les bons de travaux.
- **PÉPIN**, pour un triple sens français autour de l’assurance habitation : l’expression « en cas de pépin », le pépin qui désigne familièrement le parapluie — symbole universel de la couverture —, et [Pépin le Bref](https://fr.wikipedia.org/wiki/P%C3%A9pin_le_Bref), dont le surnom fait écho à la brièveté du contrôle.
- **MORSE**, en hommage à [Samuel Morse](https://fr.wikipedia.org/wiki/Samuel_Morse), qui a établi le premier pont universel entre un signal et le texte écrit.
