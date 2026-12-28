---
title: 'core.prestations_travaux.csv'
description: 'Spécification du module optionnel core.prestations_travaux.csv (27 colonnes) : prestations unitaires des commandes travaux, diagnostics et fournitures, imputation comptable, TVA et états financiers.'
audience: technique
sidebar:
  order: 6
  label: 'prestations_travaux'
  badge:
    text: 'Optionnel'
    variant: 'default'
---

`v1.0.0-beta.8` · `Module optionnel`

Prestations unitaires des commandes de travaux, diagnostics et fournitures émises sur le patrimoine (lot privatif ou parties communes), en miroir exact de [`core.ecritures_locataires.csv`](/core-data-hlm/tables/ecritures-locataires/) (`1 ligne = 1 prestation`, regroupées par `id_commande`).

- **Clé primaire** : `id_prestation` (`1 ligne = 1 prestation d’une commande travaux, diagnostic ou fourniture`).
- **Clé de regroupement** : `id_commande` (`1 id_commande → 1..N id_prestation`). Si l’ERP ne dispose pas de table de lignes (prose libre), émettre 1 ligne par commande avec `id_prestation = id_commande`.
- **Additivité absolue** : toute colonne monétaire (`montant_*_en_euros`) est portée par la prestation et **signée** (remises, réfactions, avoirs, acomptes non ventilés). `SUM()` reste juste quel que soit le `GROUP BY`.
- **Périmètre** : idéalement l’historique complet, **hors commandes annulées** (exclues dès l’extraction) ; a minima toutes les commandes ouvertes ou non soldées, celles référencées par `core.ecritures_locataires.csv` et une fenêtre historique (24 à 36 mois recommandée).
- **Fraîcheur** : quotidienne recommandée.

> [!TIP]
> **Repère DSI : simple `SELECT` sans `LISTAGG`, CARL qualifie chaque prestation** — Seules **`id_prestation`**, **`id_commande`** et **`commande_emise_le`** sont strictement requises. Un ERP avec table de lignes (`LIGNE_BON`) fait un simple `SELECT` sans concaténation multi-lignes ; un ERP en prose libre émet 1 ligne avec `id_prestation = id_commande`. Dans tous les cas, le modèle local **[CARL](/core-models-hlm/carl/)** qualifie automatiquement en 33 ms les métiers, ouvrages, actes, lieux, espaces, imputations et signaux (amiante, PMR, sinistre, énergie).

## Exemple CSV

```csv title="core.prestations_travaux.csv (extrait illustratif)"
id_prestation,id_commande,id_lot,numero_etage,entree,batiment,residence,id_bail,id_reclamation,contexte_intervention,libelle_prestation,quantite,unite,compte_comptable,est_charge_recuperable,taux_tva_en_pourcent,id_prestataire,nom_prestataire,montant_engage_ht_en_euros,montant_facture_ht_en_euros,montant_facture_ttc_en_euros,commande_emise_le,debut_travaux_prevu_le,fin_travaux_prevue_le,debut_travaux_reel_le,fin_travaux_reelle_le,facturation_soldee_le
BDC-2026-0081-01,BDC-2026-0081,LOT-0045,,,,,,relocation,Remise en peinture séjour et dégagement,42,m2,61522,false,10,390112233,Bourgogne Peinture,960.00,,,2026-11-18,2026-12-01,2027-01-06,2026-12-01,,
BDC-2026-0081-02,BDC-2026-0081,LOT-0045,,,,,,relocation,Remplacement mitigeur douche salle de bain,1,u,615228,true,10,390112233,Bourgogne Peinture,280.00,,,2026-11-18,2026-12-01,2027-01-06,2026-12-01,,
BDC-2026-0094-01,BDC-2026-0094,,2,A,Les Lilas - Bâtiment A,Résidence Les Lilas,,REC-2026-0143,entretien_courant,Remplacement minuterie et 2 hublots LED palier 2e étage,1,forfait,61522,true,10,082451930,Élec Côte-d'Or,185.00,185.00,203.50,2026-11-30,2026-12-01,2026-12-01,2026-12-01,2026-12-01,2026-12-02
```

## Cycle de vie des dates et états financiers

```mermaid
flowchart LR
  Emis["1. commande_emise_le<br/>(engagé HT T0)"] --> Plan["2. Planning prévu<br/>debut_prevu → fin_prevue"]
  Plan --> Reel["3. Chantier réel<br/>debut_reel → fin_reelle"]
  Reel --> Solde["4. facturation_soldee_le<br/>(solde définitif T+N)"]
```

En astreinte, `debut_travaux_reel_le` peut précéder `commande_emise_le`. Les trois états financiers (non facturé, partiellement facturé, soldé) s’agrègent toujours par `id_commande`.

## Colonnes (27)

| Champ                          | Type      |  Exigence  | Définition                                                                                                                                             |
| ------------------------------ | --------- | :--------: | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id_prestation`                | `TEXT`    | **Requis** | **PK** : identifiant unique et stable de la prestation (`= id_commande` si 1 ligne par commande).                                                      |
| `id_commande`                  | `TEXT`    | **Requis** | Clé de regroupement de la commande / ordre de service (`1 id_commande → 1..N id_prestation`).                                                          |
| `id_lot`                       | `TEXT`    | Optionnel  | Clé vers [`core.patrimoine.csv`](/core-data-hlm/tables/patrimoine/) (`null` si parties communes).                                                      |
| `numero_etage`                 | `INTEGER` | Optionnel  | Niveau concerné (`0` = RDC, `-1` = sous-sol, `1` = 1er étage…), utile sur palier commun.                                                               |
| `entree`                       | `TEXT`    | Optionnel  | Cage d’escalier ou hall local au bâtiment (requiert `batiment`).                                                                                       |
| `batiment`                     | `TEXT`    | Optionnel  | Bâtiment ou immeuble (parties communes si `id_lot` est `null`).                                                                                        |
| `residence`                    | `TEXT`    | Optionnel  | Résidence ou ensemble immobilier (parties communes si `id_lot` est `null`).                                                                            |
| `id_bail`                      | `TEXT`    | Optionnel  | Clé vers [`core.baux.csv`](/core-data-hlm/tables/baux/) si connu (`null` en parties communes ou relocation rattachée au lot).                          |
| `id_reclamation`               | `TEXT`    | Optionnel  | Clé vers [`core.reclamations.csv`](/core-data-hlm/tables/reclamations/).                                                                               |
| `contexte_intervention`        | `TEXT`    | Optionnel  | Énumération fermée (extensible en `v1.x`) : `relocation`, `entretien_courant`, `gros_entretien`, `rehabilitation`, `sinistre`, `diagnostic`, `autre`.  |
| `libelle_prestation`           | `TEXT`    | Optionnel  | Intitulé BPU ou description libre de la prestation (`free_text`, sans `list_kind` ; `WARNING` si vide).                                                |
| `quantite`                     | `REAL`    | Optionnel  | Quantité signée de la prestation (avoirs autorisés ; `WARNING` si `= 0`) ; PU HT = `montant / quantite`.                                               |
| `unite`                        | `TEXT`    | Optionnel  | **Référentiel ouvert bailleur** : unité de mesure (`u`, `m2`, `ml`, `m3`, `h`, `forfait`…).                                                            |
| `compte_comptable`             | `TEXT`    | Optionnel  | Subdivision PCG / M31 la plus fine de la dépense (`61522`, `615228`, `2132`… ; valeurs ouvertes, zéros en tête préservés).                             |
| `est_charge_recuperable`       | `BOOL`    | Optionnel  | Imputation ERP en charge récupérable au sens du décret 87-713 (`true` / `false` / `null`).                                                             |
| `taux_tva_en_pourcent`         | `REAL`    | Optionnel  | Taux légal de TVA en pourcentage (`>= 0` : `5.5`, `10`, `20`, `0`, `2.1`… ; `WARNING` si `> 100`).                                                     |
| `id_prestataire`               | `TEXT`    | Optionnel  | Clé fournisseur locale stable de l’ERP (à défaut SIREN/SIRET) — jamais de sentinelle métier (`extra_type_marche`).                                     |
| `nom_prestataire`              | `TEXT`    | Optionnel  | Raison sociale du prestataire (ou nom du service de régie interne).                                                                                    |
| `montant_engage_ht_en_euros`   | `REAL`    | Optionnel  | Montant **HT** engagé sur la prestation à l’émission (`T0`, **signé** : remises et réfactions négatives autorisées ; `0` valide sur forfait/garantie). |
| `montant_facture_ht_en_euros`  | `REAL`    | Optionnel  | Montant **HT** facturé sur la prestation (`T+N`, **signé**) ; `null` si non facturé.                                                                   |
| `montant_facture_ttc_en_euros` | `REAL`    | Optionnel  | Montant **TTC** facturé sur la prestation (`T+N`, **signé** ; `                                                                                        | TTC | >=  | HT  | `de même signe quand les deux sont présents) ;`null` si non facturé. |
| `commande_emise_le`            | `DATE`    | **Requis** | Date d’émission ou d’envoi de la commande au prestataire (`T0`).                                                                                       |
| `debut_travaux_prevu_le`       | `DATE`    | Optionnel  | Date prévisionnelle de démarrage inscrite sur la commande.                                                                                             |
| `fin_travaux_prevue_le`        | `DATE`    | Optionnel  | Date prévisionnelle de fin inscrite sur la commande.                                                                                                   |
| `debut_travaux_reel_le`        | `DATE`    | Optionnel  | Date réelle de démarrage sur site (peut être `< commande_emise_le` en régularisation d’astreinte).                                                     |
| `fin_travaux_reelle_le`        | `DATE`    | Optionnel  | Date réelle d’achèvement / réception sur site (`>= debut_travaux_reel_le` ; jamais la date de facture).                                                |
| `facturation_soldee_le`        | `DATE`    | Optionnel  | Date de **solde comptable final** de la commande (`T+N`, distincte de `fin_travaux_reelle_le` et des acomptes) ; `null` si non soldé.                  |

## Règles métier

- **3 états financiers par `id_commande` (sans colonne `statut`)** : toujours agréger par `id_commande` avant de classer une commande :
  1. **Soldé (`solde`)** : `MAX(facturation_soldee_le) IS NOT NULL` — seule population fiable pour la dérive engagé → facturé et le taux de TVA effectif (`ROUND((SUM(montant_facture_ttc_en_euros) / NULLIF(SUM(montant_facture_ht_en_euros), 0) - 1) * 100, 1)`).
  2. **Partiellement facturé (`partiellement_facture`)** : non soldée et au moins une ligne avec `montant_facture_ht_en_euros IS NOT NULL OR montant_facture_ttc_en_euros IS NOT NULL`.
  3. **Non facturé (`non_facture`)** : sinon.
- **Anti fan-out** : pour compter des commandes, utiliser `COUNT(DISTINCT id_commande)` ; avant toute jointure sur [`core.ecritures_locataires.csv`](/core-data-hlm/tables/ecritures-locataires/) via `id_commande`, pré-agréger `prestations_travaux` par `GROUP BY id_commande` ([Piège 4 du modèle de données](/core-data-hlm/modele/#piege-4--prestations-travaux-vs-commandes-anti-fan-out)).
- **Multi-lots et multi-réclamations natifs** : chaque prestation porte son propre ancrage spatial (`id_lot`, `numero_etage`, `entree`, `batiment`, `residence`), `id_bail` et `id_reclamation`, tout en partageant le même `id_commande`.
- **Cohérence intra-commande (`WARNING` non bloquant)** : sur un même `id_commande`, `id_prestataire`, `commande_emise_le` et `facturation_soldee_le` doivent rester constants entre les lignes.
- **Lignes signées (remises, réfactions, avoirs)** : une remise commerciale, réfaction ou ligne d’avoir s’écrit directement en ligne dédiée avec montants (et éventuellement `quantite`) négatifs afin que `SUM()` soit toujours exact.
- **Arbitrage de `contexte_intervention` (priorité à `relocation`)** : `contexte_intervention` est une énumération fermée extensible en `v1.x` (`Optionnel`, `null` autorisé). Dès qu’une prestation conditionne le parcours de remise en location du logement (remise en état après départ, reprise de dégradation avant entrée, diagnostic pré-relocation rattaché à la rotation), utiliser `relocation` en priorité ; réserver `diagnostic`, `sinistre`, `gros_entretien`, `rehabilitation` et `entretien_courant` aux interventions hors parcours de relocation, et `autre` au repli.
- **Dates réelles, facturation et repli `facturation_soldee_le`** : ne jamais renseigner une date de facture dans `fin_travaux_reelle_le`, ni un acompte intermédiaire dans `facturation_soldee_le`. Si l’ERP ne stocke pas de date de solde comptable dédiée mais porte un statut soldé, se replier pour `facturation_soldee_le` sur la date de dernière facture des commandes effectivement soldées.
- **Ancrage spatial** : au moins une clé spatiale (`id_lot`, `batiment`, `residence`) **DEVRAIT** être renseignée (`WARNING` sinon), et `entree` requiert `batiment` (`WARNING` sinon).
