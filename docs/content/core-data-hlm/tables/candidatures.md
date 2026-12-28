---
title: 'core.candidatures.csv'
description: 'Spécification du module optionnel core.candidatures.csv (20 colonnes) : attributions, gestion en flux, visites, refus et décisions CALEOL.'
audience: technique
sidebar:
  order: 5
  label: 'candidatures'
  badge:
    text: 'Optionnel'
    variant: 'default'
---

`v1.0.0-beta.8` · `Module optionnel`

Candidatures nominatives positionnées sur un lot : réservataires en gestion en flux, visites, refus, séance et décision CALEOL.

- **Clé primaire** : `id_candidature` (`1 ligne = 1 candidat nominatif positionné sur un lot` ; exclure les mises à disposition sans candidat).
- **Périmètre** : idéalement l’historique complet ; a minima toutes les candidatures en cours et celles référencées par [`core.baux.csv`](/core-data-hlm/tables/baux/).
- **Fraîcheur** : quotidienne recommandée.

> [!TIP]
> **Repère DSI : seulement 3 colonnes obligatoires et séparation prévu / réalisé** — Seules **`id_candidature`**, **`id_lot`** et **`proposition_emise_le`** sont strictement requises. Les 4 colonnes identifiantes (`numero_demande_sne`, `noms_candidats`, `emails_candidats`, `telephones_candidats`) sont optionnelles et automatiquement exclues des bases IA par `shared/pii.ts`. Pensez à bien séparer dates planifiées (`*_prevue_le`) et dates effectives (`*_realisee_le` / `*_tenue_le`).

## Exemple CSV

```csv title="core.candidatures.csv (extrait illustratif)"
id_candidature,id_lot,id_client_existant,numero_demande_sne,noms_candidats,emails_candidats,telephones_candidats,contingent_reservataire,proposition_emise_le,proposition_expire_le,visite_logement_prevue_le,visite_logement_realisee_le,acceptation_candidat_le,refus_candidat_le,motifs_refus_candidat,inscription_caleol_le,seance_caleol_prevue_le,seance_caleol_tenue_le,decision_caleol,rang_caleol
CAND-0811,LOT-0045,,021000018452,BERNARD Sophie,sophie.bernard@exemple.fr,+33645127890,action_logement,2026-11-05,2026-11-15,2026-11-09,2026-11-09,2026-11-10,,,2026-11-12,2026-11-24,2026-11-24,attribue,1
CAND-0812,LOT-0045,,021000019003,MOREAU Lucas,lucas.moreau@exemple.fr,+33677889900,prefecture,2026-11-06,2026-11-16,2026-11-10,2026-11-10,,2026-11-11,"Loyer trop élevé
Absence d'ascenseur",,,,,
```

## Cycle de vie des dates

```mermaid
flowchart LR
  Prop["proposition_emise_le<br/>(expire_le)"] --> Vis["Visite<br/>prevue → realisee"]
  Vis --> Acc["acceptation_candidat_le"]
  Acc --> Ins["inscription_caleol_le"]
  Ins --> Cal["Séance CALEOL<br/>prevue → tenue"]
  Cal --> Dec["decision_caleol + rang_caleol"]
  Dec --> Bail["baux.id_candidature"]
```

`refus_candidat_le` (et `motifs_refus_candidat`) peut survenir avant ou après la CALEOL, y compris en désistement post-attribution.

## Colonnes (20)

| Champ                         | Type      |  Exigence  | Définition                                                                                                                    |
| ----------------------------- | --------- | :--------: | ----------------------------------------------------------------------------------------------------------------------------- |
| `id_candidature`              | `TEXT`    | **Requis** | **PK** : identifiant unique et stable de la proposition sur ce lot.                                                           |
| `id_lot`                      | `TEXT`    | **Requis** | Clé vers [`core.patrimoine.csv`](/core-data-hlm/tables/patrimoine/) : lot proposé au candidat.                                |
| `id_client_existant`          | `TEXT`    | Optionnel  | Clé de corrélation d’un tiers déjà connu dans le SI (mutation interne, ancien locataire) ; `null` si externe.                 |
| `numero_demande_sne`          | `TEXT`    | Optionnel  | Numéro unique SNE (NUD/NUR, zéros en tête préservés) reliant les propositions d’un même ménage (PII).                         |
| `noms_candidats`              | `TEXT`    | Optionnel  | Liste multi-lignes (`\n`) des candidats : ligne 1 = demandeur principal (ou raison sociale), suivantes = co-demandeurs (PII). |
| `emails_candidats`            | `TEXT`    | Optionnel  | Liste multi-lignes (`\n`) des courriels des candidats en minuscules, valides (PII).                                           |
| `telephones_candidats`        | `TEXT`    | Optionnel  | Liste multi-lignes (`\n`) des téléphones des candidats au format E.164 strict (PII).                                          |
| `contingent_reservataire`     | `TEXT`    | Optionnel  | **Référentiel ouvert bailleur** : libellé canonique du réservataire ou de l’enveloppe en gestion en flux.                     |
| `proposition_emise_le`        | `DATE`    | **Requis** | Date de création ou d’envoi de la proposition au candidat.                                                                    |
| `proposition_expire_le`       | `DATE`    | Optionnel  | Date limite de validité de la proposition (`>= proposition_emise_le`).                                                        |
| `visite_logement_prevue_le`   | `DATE`    | Optionnel  | Date prévue de visite du logement (rendez-vous planifié, futur autorisé ; vider si annulée).                                  |
| `visite_logement_realisee_le` | `DATE`    | Optionnel  | Date réalisée de visite du logement (fait observé `<= date_ref`).                                                             |
| `acceptation_candidat_le`     | `DATE`    | Optionnel  | Date d’acceptation du logement par le candidat.                                                                               |
| `refus_candidat_le`           | `DATE`    | Optionnel  | Date de refus ou de désistement du candidat.                                                                                  |
| `motifs_refus_candidat`       | `TEXT`    | Optionnel  | Texte brut multi-lignes (`\n`) des motifs de **refus ou désistement du candidat** uniquement.                                 |
| `inscription_caleol_le`       | `DATE`    | Optionnel  | Date d’inscription du dossier à l’ordre du jour CALEOL.                                                                       |
| `seance_caleol_prevue_le`     | `DATE`    | Optionnel  | Date prévue de la séance CALEOL (planifiée, futur autorisé).                                                                  |
| `seance_caleol_tenue_le`      | `DATE`    | Optionnel  | Date tenue de la séance CALEOL (fait observé `<= date_ref` ; `WARNING` si absent dès `decision_caleol` prise).                |
| `decision_caleol`             | `TEXT`    | Optionnel  | Énumération fermée (CCH R441-9) : `attribue`, `attribue_sous_reserve`, `ajourne`, `non_attribue`, `rejete_irrecevable`.       |
| `rang_caleol`                 | `INTEGER` | Optionnel  | Rang prononcé par la CALEOL (`>= 1` ; `WARNING` si `< 1` ou hors `attribue` / `attribue_sous_reserve`).                       |

## Règles métier

- **Lien avant bail** : pas d’`id_bail` dans ce fichier ; dès signature, [`core.baux.csv`](/core-data-hlm/tables/baux/) porte `id_candidature` sur le même lot principal (`baux.id_lot_principal = candidatures.id_lot`).
- **Séparation prévu / réalisé (visites et CALEOL)** : `visite_logement_prevue_le` et `seance_caleol_prevue_le` portent les dates planifiées (futur autorisé), tandis que `visite_logement_realisee_le` et `seance_caleol_tenue_le` portent exclusivement les actes effectivement réalisés (`<= date_ref`), évitant qu’une visite ou une séance manquée ne soit comptée comme réalisée ; prévu et réalisé peuvent coexister si l’ERP conserve les deux dates.
- **Référentiel ouvert `contingent_reservataire` (gestion en flux)** : utiliser un seul libellé canonique par réservataire ou enveloppe réglementaire distincte (séparer les enveloppes d’un même réservataire), orthographe constante sur l’export, sans code ERP opaque.
- **CALEOL, ajournements, `sans_objet` et désistements** : en cas d’ajournement suivi d’un ré-examen, `seance_caleol_tenue_le` et `decision_caleol` portent la **dernière séance**. Les motifs d’une décision CALEOL vont dans `extra_motifs_caleol`. Mapper un dossier `irrecevable` vers `rejete_irrecevable` ; pour un dossier `sans_objet` (désistement avant séance ou lot déjà attribué sans examen effectif), laisser `decision_caleol` à `null` (en renseignant `refus_candidat_le` si désistement), ou utiliser `non_attribue` si la mention figure au PV CALEOL. Un désistement post-CALEOL peut légitimement renseigner `acceptation_candidat_le` (ou `decision_caleol = 'attribue'`) **et** `refus_candidat_le`.
- **Candidats et contacts** : dans `noms_candidats`, placer le demandeur principal en ligne 1 et les éventuels co-demandeurs sur les lignes suivantes (`\n`). Aucun alignement positionnel n’est garanti entre `noms_candidats`, `emails_candidats` et `telephones_candidats`.
