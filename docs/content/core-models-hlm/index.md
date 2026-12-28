---
title: 'Core Models HLM'
description: 'Famille de modèles d’IA open-weight, auto-hébergeables, frugaux et sans GPU conçus pour le logement social français : CARL, PÉPIN et MORSE.'
sidebar:
  order: 0
  label: "Vue d'ensemble"
---

**Core Models HLM** est une famille de modèles d’IA open-weight, auto-hébergeables et hyper-spécialisés, conçus pour les besoins concrets des bailleurs sociaux. Frugaux et souverains, ils fonctionnent directement sur le processeur (CPU) de votre serveur PIERRE, **sans GPU** et **sans aucun appel externe**.

## Pourquoi des petits modèles spécialisés plutôt qu’un gros LLM partout ?

Un grand modèle de langage (Claude, GPT, Mistral…) excelle pour raisonner sur un dossier complexe et rédiger une réponse nuancée. En revanche, l’appeler pour classer 50 000 réclamations, 80 000 bons de travaux ou des dizaines de milliers d’attestations d’assurance serait lent, coûteux et instable d’un jour à l’autre.

**L’approche de PIERRE combine le meilleur des deux mondes :**

| Tâche                                                                         | Modèle utilisé                                         | Coût par appel                          | Temps             | Où il tourne                      |
| ----------------------------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------- | ----------------- | --------------------------------- |
| **Qualifier automatiquement chaque réclamation et chaque prestation travaux** | **CARL** (Core Models HLM)                             | **0 €**                                 | **33 ms**         | **100 % sur votre serveur (CPU)** |
| **Auditer chaque attestation d’assurance habitation (PDF)**                   | **PÉPIN** (Core Models HLM)                            | **0 €**                                 | **~50 ms**        | **100 % sur votre serveur (CPU)** |
| **Transcrire une note vocale de collaborateur ou de locataire**               | **MORSE** (transcription locale embarquée dans PIERRE) | **0 €**                                 | Quasi temps réel  | **100 % sur votre serveur (CPU)** |
| **Raisonner sur un dossier 360°, rédiger un courrier ou dialoguer**           | **Votre LLM choisi (BYOK)**                            | Selon fournisseur (ou 0 € en IA locale) | Quelques secondes | Cloud choisi ou serveur GPU local |

En structurant instantanément vos textes bruts, pièces PDF et notes vocales dans une nomenclature stable et reproductible, **CARL**, **PÉPIN** et **MORSE** rendent possibles des tableaux de bord fiables, des alertes de sécurité immédiates, des contrôles automatisés et des analyses croisées (réclamations ↔ travaux) sans dépendre d’une ressaisie manuelle dans l’ERP.

## Modèles embarqués et publiés

- **[CARL](/core-models-hlm/carl/)** — Qualifie en **33 ms** (médiane CPU) aussi bien les messages entrants de locataires ou candidats que les prestations unitaires de travaux dans un **contrat unifié à 11 clés** (métiers, ouvrages, lieux, espaces, actes, imputations, signaux et arbre GRC à 267 codes).
- **[PÉPIN](/core-models-hlm/pepin/)** — Audite en **50 ms** (CPU) les attestations d’assurance habitation au format **PDF** sur **5 contrôles** (nature du document, risques locatifs, titulaire, adresse, période de couverture) et rend un verdict structuré.
- **[MORSE](/core-models-hlm/morse/)** — Transcrit 100 % localement sur CPU (GGUF / `libtranscribe`) les notes vocales sans aucun flux audio sortant.

## Comparatif technique

| Modèle                               | Entrée analysée                                                     | Sortie produite                                                |      Latence CPU |           Format local |
| ------------------------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------: | ---------------------: |
| **[CARL](/core-models-hlm/carl/)**   | Message brut (`reclamations`) ou prestation (`prestations_travaux`) | Contrat unifié à 11 clés (technique, spatial, juridique, GRC)  |            33 ms |     ONNX FP32 (524 Mo) |
| **[PÉPIN](/core-models-hlm/pepin/)** | Pièce jointe PDF d’assurance habitation                             | 5 contrôles structurés + extraction + verdict conforme / rejet |           ~50 ms |      Local CPU (0 GPU) |
| **[MORSE](/core-models-hlm/morse/)** | Enregistrement vocal                                                | Texte français transcrit en mémoire                            | Quasi temps réel | GGUF (`libtranscribe`) |

## Pourquoi ces noms ?

Chaque modèle de **Core Models HLM** porte un nom court qui renvoie directement à sa fonction :

- **[CARL](/core-models-hlm/carl/)** — En hommage à [Carl von Linné](https://fr.wikipedia.org/wiki/Carl_von_Linn%C3%A9), le « grand nomenclateur » qui a posé les bases de la nomenclature binominale moderne : CARL ordonne et classe dans un langage commun les réclamations et les bons de travaux.
- **[PÉPIN](/core-models-hlm/pepin/)** — Un triple sens français autour de l’assurance habitation : l’expression « en cas de pépin », le « pépin » qui désigne en argot le parapluie (symbole universel de la couverture d’assurance), et [Pépin le Bref](https://fr.wikipedia.org/wiki/P%C3%A9pin_le_Bref), prénom historique qui fait aussi écho à la brièveté du contrôle (~50 ms).
- **[MORSE](/core-models-hlm/morse/)** — En hommage à [Samuel Morse](https://fr.wikipedia.org/wiki/Samuel_Morse), qui a posé le premier pont universel entre un signal sonore et le texte écrit.
