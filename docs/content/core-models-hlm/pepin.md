---
title: 'PÉPIN'
description: 'Modèle local CPU (~50 ms, sans GPU) qui audite les attestations d’assurance habitation au format PDF sur 5 contrôles structurés et délivre un verdict exploitable.'
audience: technique
sidebar:
  order: 2
  label: 'PÉPIN'
  badge:
    text: '~50 ms'
    variant: 'success'
---

`pepin` · `CPU · ~50 ms · 100 % local` · `PDF uniquement · 5 contrôles · 0 €`

**PÉPIN** audite en **50 millisecondes**, directement sur le processeur (CPU) de votre serveur et sans GPU, chaque **attestation d’assurance habitation transmise au format PDF** par un locataire. Il vérifie la conformité réglementaire du document, compare les informations extraites aux données de votre ERP (Core Data HLM) et produit un verdict structuré permettant la validation automatique ou l’escalade ciblée vers un gestionnaire.

Chaque année, un bailleur social doit formulairer et contrôler des milliers d’attestations d’assurance habitation. Un contrôle manuel monopolise les équipes, tandis que l’envoi de pièces justificatives vers une API cloud externe expose des données personnelles sensibles. **PÉPIN automatise ce contrôle localement, à coût nul et sans aucune sortie de données.**

Le nom **PÉPIN** repose sur un triple sens bien français : l’expression « en cas de pépin », qui résume à elle seule la raison d’être de l’assurance habitation ; le « pépin » de l’argot français, c’est-à-dire le parapluie, symbole universel de la couverture d’assurance ; et enfin [Pépin le Bref](https://fr.wikipedia.org/wiki/P%C3%A9pin_le_Bref), prénom historique qui inscrit le modèle dans la lignée de la famille PIERRE tout en faisant écho à la brièveté de l’audit (~50 ms).

> [!IMPORTANT]
> **Format officiel : PDF uniquement** — PÉPIN n’accepte que des pièces jointes au format **PDF**. Tout autre format est automatiquement rejeté (`KO`) afin de garantir une lecture fiable, traçable et archivable en GED.

## De la pièce jointe PDF au verdict métier : un exemple concret

Lorsqu’un locataire transmet une pièce jointe PDF (par exemple `avis_echeance_matmut.pdf`), PÉPIN l’analyse localement en ~50 ms, croise chaque élément lu avec les attendus du bail dans votre ERP et délivre une sortie structurée sur **5 contrôles** + verdict :

```json title="Sortie JSON de PÉPIN (exemple de rejet d’un avis d’échéance)"
{
  "nature_document": "avis_echeance",
  "risques_locatifs": "absent",
  "titulaire": "concordant",
  "adresse": "concordante",
  "periode_couverture": "2026",
  "attestation_valide": "non"
}
```

Dans cet exemple, le document transmis est un **avis d’échéance** et non une attestation couvrant les risques locatifs : PÉPIN rejette automatiquement la pièce avec le motif exact afin de déclencher une relance claire auprès du locataire, ou soumet l’anomalie à l’arbitrage du gestionnaire.

## Les 5 contrôles effectués par PÉPIN

| Contrôle             | Ce que vérifie PÉPIN                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `nature_document`    | Distingue une véritable attestation d’assurance habitation d’un avis d’échéance, d’un devis ou d’un autre document |
| `risques_locatifs`   | Vérifie la présence explicite de la garantie risques locatifs exigée pour un bail d’habitation                     |
| `titulaire`          | Compare le ou les titulaires figurant sur l’attestation aux titulaires du bail dans Core Data HLM                  |
| `adresse`            | Vérifie la concordance entre l’adresse du bien assuré et le lot principal du bail                                  |
| `periode_couverture` | Extrait les dates de validité / d’échéance pour vérifier que la couverture est active et à jour                    |

## Fonctionnement dans le suivi Assurances de PIERRE

```mermaid
flowchart LR
  Pdf["Pièce jointe PDF<br/>transmise par le locataire"] --> Pepin["PÉPIN (CPU local · ~50 ms)<br/>Extraction + 5 contrôles<br/>vs attendus ERP"]
  Pepin -->|"5 contrôles conformes"| Auto["Validation<br/>Automatique (PÉPIN)"]
  Pepin -->|"Écart ou document non conforme"| Review["Arbitrage gestionnaire<br/>Comparaison Attendu / Lu<br/>+ accès direct au PDF"]
```

Dans l’application Desktop PIERRE :

- **Validation automatique (`Automatique (PÉPIN)`)** : lorsque l’attestation PDF passe les 5 contrôles avec un niveau de confiance suffisant, le dossier est renouvelé automatiquement selon le niveau d’autonomie paramétré par l’organisme.
- **Arbitrage humain assisté (`À valider`)** : au moindre écart (document inadapté, date expirée, écart de nom, adresse divergente, anomalie sur le PDF), PÉPIN consigne dans la chronologie du dossier le comparatif détaillé **`Attendu (ERP)` ↔ `Lu (PÉPIN)`**, le motif précis et un accès direct à la visionneuse PDF. Le gestionnaire valide ou rejette en un clic, déclenchant la relance paramétrée.
- **Souveraineté totale** : aucune donnée nominative ni pièce PDF n’est envoyée à un service tiers pour l’audit PÉPIN.

## Fiche technique

| Caractéristique      | Détail                                                                                                                           |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Format d’entrée**  | Pièce jointe **PDF uniquement** (tout autre format est rejeté)                                                                   |
| **Contrôles**        | 5 contrôles (`nature_document`, `risques_locatifs`, `titulaire`, `adresse`, `periode_couverture`) + verdict `attestation_valide` |
| **Latence CPU**      | ~50 ms sur CPU standard, aucun GPU requis, 100 % local                                                                           |
| **Coût par analyse** | 0 € (embarqué sur votre serveur PIERRE)                                                                                          |
| **Impact RGPD**      | Aucun sous-traitant Art. 28 requis pour l’audit documentaire ([Sécurité, DPO & RGPD](/decider/securite-rgpd/))                   |
