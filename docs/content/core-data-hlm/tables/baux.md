---
title: 'core.baux.csv'
description: 'Spécification de la table socle core.baux.csv (22 colonnes) : contrats locatifs, annexes, jalons entrée/sortie, contacts et assurance habitation.'
audience: technique
sidebar:
  order: 2
  label: 'baux'
  badge:
    text: 'Requis'
    variant: 'info'
---

`v1.0.0-beta.8` · `Fichier requis (socle)`

Pivot contractuel du référentiel : contrat locatif, lot principal, annexes, jalons d’entrée/sortie, libération physique, contacts et assurance habitation.

- **Clé primaire** : `id_bail` (`1 ligne = 1 contrat locatif`, y compris si logement + annexes).
- **Périmètre** : idéalement l’historique complet (hors baux annulés avant prise d’effet) ; a minima tous les baux actifs, en préavis, OSDT, futurs signés, baux référencés par les autres fichiers livrés et dernier bail libéré de chaque lot vacant.
- **Fraîcheur** : même date civile que [`core.patrimoine.csv`](/core-data-hlm/tables/patrimoine/) et au moins aussi frais que les modules optionnels.

> [!TIP]
> **Repère DSI : démarrer avec 5 colonnes obligatoires seulement** — Pour un premier export valide dès le Jour 1, seules **5 colonnes** sont strictement requises : `id_bail`, `id_client`, `id_lot_principal`, `type_titulaire` et `debut_bail_le`. Les colonnes de contacts (`noms_titulaires`, `emails_titulaires`, `telephones_titulaires`) sont optionnelles et peuvent être vidées automatiquement en un passage via `otto build --no-pii` pour vos essais.

## Exemple CSV

```csv title="core.baux.csv (extrait illustratif)"
id_bail,id_client,id_lot_principal,ids_lots_annexes,id_candidature,type_titulaire,noms_titulaires,emails_titulaires,telephones_titulaires,signature_bail_le,etat_des_lieux_entree_prevu_le,etat_des_lieux_entree_realise_le,debut_bail_le,echeance_assurance_habitation_le,conge_recu_le,pre_etat_des_lieux_sortie_prevu_le,pre_etat_des_lieux_sortie_realise_le,etat_des_lieux_sortie_prevu_le,etat_des_lieux_sortie_realise_le,fin_juridique_bail_le,liberation_physique_le,motif_fin_bail
BAIL-0118,CLI-0084,LOT-0042,"LOT-0099",CAND-0512,personne_physique,"MARTIN Claire
MARTIN Julien",claire.martin@exemple.fr,+33612345678,2024-02-20,2024-03-01,2024-03-01,2024-03-01,2027-02-28,,,,,,,,
BAIL-0051,CLI-0039,LOT-0053,,,personne_physique,CURIE Marie,,+33698765432,2019-09-01,,2019-09-01,2019-09-01,,2026-07-15,,2026-09-20,,,2026-10-17,,resiliation_judiciaire
```

## Cycle de vie des dates

```mermaid
flowchart LR
  S["signature_bail_le"] --> EDLE["EDL entrée<br/>prevu → realise"]
  EDLE --> D["debut_bail_le"]
  D --> MRH["echeance_assurance_habitation_le"]
  MRH --> C["conge_recu_le"]
  C --> PRE["Pré-EDL sortie<br/>prevu → realise"]
  PRE --> EDLS["EDL sortie<br/>prevu → realise"]
  EDLS --> FIN["fin_juridique_bail_le"]
  FIN --> LIB["liberation_physique_le"]
```

Écarts légitimes : signature après l’entrée (`signature_bail_le > debut_bail_le`) ; remise des clés avant la fin juridique (`liberation_physique_le < fin_juridique_bail_le`) ; OSDT (`fin_juridique_bail_le < date_ref` et `liberation_physique_le` vide, puis postérieure à la fin juridique au départ).

## Colonnes (22)

| Champ                                  | Type   |  Exigence  | Définition                                                                                                                                             |
| -------------------------------------- | ------ | :--------: | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id_bail`                              | `TEXT` | **Requis** | **PK** : identifiant unique et stable du contrat locatif.                                                                                              |
| `id_client`                            | `TEXT` | **Requis** | Clé de corrélation du titulaire principal (`1 id_client → N id_bail`).                                                                                 |
| `id_lot_principal`                     | `TEXT` | **Requis** | Clé vers [`core.patrimoine.csv`](/core-data-hlm/tables/patrimoine/) : lot principal (`logement`, `logement_fonction` ou `logement_foyer` en priorité). |
| `ids_lots_annexes`                     | `TEXT` | Optionnel  | Liste multi-lignes (`\n`) des `id_lot` secondaires rattachés au bail (`id_lot_principal` interdit).                                                    |
| `id_candidature`                       | `TEXT` | Optionnel  | Clé unique (hors `null`) vers [`core.candidatures.csv`](/core-data-hlm/tables/candidatures/) sur le même lot principal.                                |
| `type_titulaire`                       | `TEXT` | **Requis** | **Référentiel ouvert bailleur** : nature juridique du titulaire principal (ex. `personne_physique`, `personne_morale`, IML, CCAS…).                    |
| `noms_titulaires`                      | `TEXT` | Optionnel  | Liste multi-lignes (`\n`) des titulaires : ligne 1 = titulaire principal (ou raison sociale), suivantes = cotitulaires (PII).                          |
| `emails_titulaires`                    | `TEXT` | Optionnel  | Liste multi-lignes (`\n`) des courriels des titulaires en minuscules, valides (PII).                                                                   |
| `telephones_titulaires`                | `TEXT` | Optionnel  | Liste multi-lignes (`\n`) des téléphones des titulaires au format E.164 strict (PII).                                                                  |
| `signature_bail_le`                    | `DATE` | Optionnel  | Date de signature du contrat.                                                                                                                          |
| `etat_des_lieux_entree_prevu_le`       | `DATE` | Optionnel  | Date prévue de l’EDL d’entrée (rendez-vous planifié, futur autorisé ; vider si annulé).                                                                |
| `etat_des_lieux_entree_realise_le`     | `DATE` | Optionnel  | Date réalisée de l’EDL d’entrée (fait observé `<= date_ref`).                                                                                          |
| `debut_bail_le`                        | `DATE` | **Requis** | Prise d’effet du bail / début de quittancement (peut être future).                                                                                     |
| `echeance_assurance_habitation_le`     | `DATE` | Optionnel  | Fin de validité de l’attestation d’assurance habitation MRH en vigueur (art. 7 g loi du 6 juillet 1989).                                               |
| `conge_recu_le`                        | `DATE` | Optionnel  | Date de réception du congé ou notification de résiliation.                                                                                             |
| `pre_etat_des_lieux_sortie_prevu_le`   | `DATE` | Optionnel  | Date prévue de la visite-conseil / pré-EDL de sortie (rendez-vous planifié, futur autorisé ; vider si annulé).                                         |
| `pre_etat_des_lieux_sortie_realise_le` | `DATE` | Optionnel  | Date réalisée de la visite-conseil / pré-EDL de sortie (fait observé `<= date_ref`).                                                                   |
| `etat_des_lieux_sortie_prevu_le`       | `DATE` | Optionnel  | Date prévue de l’EDL de sortie (rendez-vous planifié, futur autorisé ; vider si annulé).                                                               |
| `etat_des_lieux_sortie_realise_le`     | `DATE` | Optionnel  | Date réalisée de l’EDL de sortie (fait observé `<= date_ref`).                                                                                         |
| `fin_juridique_bail_le`                | `DATE` | Optionnel  | Date contractuelle ferme de fin de bail ou résiliation (jamais une échéance de reconduction tacite).                                                   |
| `liberation_physique_le`               | `DATE` | Optionnel  | Libération physique / remise des clés effective (`null` tant que dans les lieux ou bail futur).                                                        |
| `motif_fin_bail`                       | `TEXT` | Optionnel  | **Référentiel ouvert bailleur** : libellé canonique du motif de fin de bail.                                                                           |

## Règles métier

- **Séparation prévu / réalisé (EDL et pré-EDL)** : les colonnes `*_prevu_le` (planifié, futur autorisé) et `*_realise_le` (fait constaté `<= date_ref`) sont distinctes afin qu’un rendez-vous non honoré ne soit jamais confondu avec un acte réalisé ; les deux peuvent coexister si l’ERP conserve la date initiale prévue.
- **Tacite reconduction** : ne jamais exporter une échéance de reconduction tacite dans `fin_juridique_bail_le` (sinon le bail apparaît à tort en post-fin de bail dès l’échéance dépassée).
- **Libération physique vs fin juridique** : si l’ERP ne les distingue pas, recopier `fin_juridique_bail_le` dans `liberation_physique_le` uniquement après constat du départ physique.
- **Multi-lots, restitution partielle et contrats distincts** : 1 contrat couvrant logement + annexes = 1 ligne (`id_lot_principal` + `ids_lots_annexes`) ; 2 contrats indépendants = 2 lignes reliées par `id_client`. `ids_lots_annexes` recense les annexes rattachées au contrat ; en cas de restitution partielle d’une annexe en cours de bail, `patrimoine.id_bail_occupant` fait toujours foi sur l’occupation physique instantanée.
- **Annulations et retrait de congé** : exclure tout bail annulé avant prise d’effet ; en cas de retrait de congé, remettre `conge_recu_le`, `fin_juridique_bail_le` et `motif_fin_bail` à `null`.
- **Titulaires et contacts** : dans `noms_titulaires`, placer systématiquement le titulaire principal en ligne 1 et les éventuels cotitulaires sur les lignes suivantes (`\n`). Aucun alignement positionnel n’est garanti entre `noms_titulaires`, `emails_titulaires` et `telephones_titulaires`.
