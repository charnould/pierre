---
title: 'core.ecritures_locataires.csv'
description: 'Spécification du module optionnel core.ecritures_locataires.csv (9 colonnes) : comptes classe 4, calcul des soldes exigible/comptable et 17 catégories recommandées.'
audience: technique
sidebar:
  order: 3
  label: 'ecritures_locataires'
  badge:
    text: 'Optionnel'
    variant: 'default'
---

`v1.0.0-beta.8` · `Module optionnel`

Écritures du **compte courant locataire (comptes de classe 4 : `411`, subdivisions `411x`, `416`, `4191`… selon le plan comptable de l’organisme)** permettant de reconstituer exactement le solde exigible et le solde comptable par simple somme.

- **Clé primaire** : `id_ecriture` (`1 ligne = 1 écriture comptable`).
- **Périmètre** : fenêtre glissante recommandée de 24 à 36 mois (pratique opérationnelle standard au-delà d’environ 10 000 lots ; ou historique complet) pour les baux actifs et récemment terminés, plus tous les ex-baux partis avec **solde non nul** (dette résiduelle ou trop-perçu créditeur).
- **Convention de signe** : `> 0` augmente la dette ; `< 0` diminue la dette. Solde `> 0` = impayé, `< 0` = crédit locataire.

> [!TIP]
> **Repère DSI : seulement 4 colonnes obligatoires pour reconstituer tous les soldes** — Dès le Jour 1, seules **`id_ecriture`**, **`id_bail`**, **`exigible_le`** et **`variation_dette_ttc_en_euros`** sont strictement requises. Vous pouvez laisser `categorie_ecriture` vide ou reprendre vos propres libellés ERP au départ, puis affiner vers les catégories recommandées (`loyer_principal`, `caf_apl`, `encaissement_locataire`…) pour débloquer la détection automatique des coupures d’APL.

## Exemple CSV

```csv title="core.ecritures_locataires.csv (extrait illustratif)"
id_ecriture,id_bail,compte_comptable,exigible_le,mois_concerne,categorie_ecriture,libelle_ecriture,variation_dette_ttc_en_euros,id_commande
ECR-9001,BAIL-0118,411,2026-11-30,2026-11,loyer_principal,Quittancement loyer principal novembre 2026,412.80,
ECR-9002,BAIL-0118,411,2026-11-28,2026-11,caf_apl,Versement APL CAF Côte-d'Or novembre 2026,-215.40,
ECR-9003,BAIL-0118,411,2026-12-01,2026-11,encaissement_locataire,Prélèvement SEPA locataire,-197.40,
```

> [!WARNING]
> **Comptes locataires de classe 4 uniquement — jamais le compte de bilan `165`** — Inclure les créances douteuses passées en `416` en **neutralisant les virements internes `411 ↔ 416`**, ainsi que les subdivisions locataires propres à l’organisme (`4111`, `4116`, `4191`…). Sur un dépôt de garantie, n’exporter que les mouvements passés en compte courant (`appel_depot_garantie` `> 0`, `restitution_depot_garantie` `< 0`), jamais le solde consigné en `165`.

## Cycle de vie des écritures et calcul des soldes

```mermaid
flowchart LR
  Init["1. solde_initial<br/>(<= date_ref)"] --> Echues["2. Écritures échues<br/>(exigible_le <= date_ref)"]
  Echues --> Ref["3. date_ref<br/>(solde exigible = 1 + 2)"]
  Ref --> Futur["4. Écritures futures<br/>(exigible_le > date_ref)"]
  Futur --> Comp["Solde comptable = 1 + 2 + 4"]
```

> [!NOTE]
> **Terme échu vs terme à échoir — articulation de `(mois_concerne, exigible_le)`**
>
> - **Terme à échoir** (dû au début du mois) : le loyer de novembre 2026 porte `mois_concerne = 2026-11` et `exigible_le = 2026-11-01`.
> - **Terme échu** (pratique majoritaire en logement social HLM, facturé en fin de mois) : le loyer de novembre 2026 porte `mois_concerne = 2026-11` et `exigible_le = 2026-11-30` (ou `2026-12-01` selon la date d’exigibilité ERP).
>
> Les deux colonnes sont complémentaires : **`exigible_le`** gouverne toujours la coupure exacte du solde exigible à `date_ref`, tandis que **`mois_concerne`** rattache chaque débit/crédit (loyer, charges, CAF/APL, régularisation) à sa période locative sans ambiguïté.

## Colonnes (9)

| Champ                          | Type   |  Exigence  | Définition                                                                                                                                                         |
| ------------------------------ | ------ | :--------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id_ecriture`                  | `TEXT` | **Requis** | **PK** : identifiant unique et stable de l’écriture dans le SI.                                                                                                    |
| `id_bail`                      | `TEXT` | **Requis** | Clé vers [`core.baux.csv`](/core-data-hlm/tables/baux/) : bail facturé (actif, futur ou parti).                                                                    |
| `compte_comptable`             | `TEXT` | Optionnel  | Numéro ou racine de compte comptable selon le plan de l’organisme (PCG / M31 : ex. `411`, `4111`, `4116`, `416`, `4191`… ; valeurs ouvertes).                      |
| `exigible_le`                  | `DATE` | **Requis** | Date d’exigibilité (débits) ou de valeur / comptabilisation (crédits) — base du solde exigible.                                                                    |
| `mois_concerne`                | `TEXT` | Optionnel  | Mois locatif `YYYY-MM` (`null` si mouvement non imputé à un mois précis).                                                                                          |
| `categorie_ecriture`           | `TEXT` | Optionnel  | **Référentiel ouvert bailleur** : **`solde_initial`** seul jeton normatif réservé ; peut rester `null` ; catégories recommandées ci-dessous.                       |
| `libelle_ecriture`             | `TEXT` | Optionnel  | Libellé brut de l’écriture dans l’ERP (intitulé de rubrique, référence de frais, tiers payeur…).                                                                   |
| `variation_dette_ttc_en_euros` | `REAL` | **Requis** | Montant signé **TTC** en euros (2 décimales significatives maximum ; `WARNING` si `= 0`).                                                                          |
| `id_commande`                  | `TEXT` | Optionnel  | Clé vers [`core.prestations_travaux.csv`](/core-data-hlm/tables/prestations-travaux/) (`id_commande` — réparation locative décret 87-712 ou matériel récupérable). |

## Catégories recommandées pour `categorie_ecriture`

`categorie_ecriture` est un **référentiel ouvert bailleur** : toute valeur propre à l’organisme est acceptée sans erreur, et seul **`solde_initial`** est un jeton normatif réservé (déclenchant les contrôles d’unicité et d’antériorité). Adopter les jetons recommandés ci-dessous améliore toutefois l’interopérabilité et active le contrôle statistique des signes (`ERROR` en cas d’inversion majoritaire `> 50 %`, `N >= 10`) :

| Catégorie                    | Signe usuel | Usage                                                                                             |
| ---------------------------- | :---------: | ------------------------------------------------------------------------------------------------- |
| `loyer_principal`            |     `+`     | Loyer principal du logement (et redevance globale de `logement_foyer` ; hors annexes et OSDT)     |
| `loyer_annexe`               |     `+`     | Loyer d’annexe (garage, parking, box, cave)                                                       |
| `indemnite_occupation`       |     `+`     | Indemnité d’occupation facturée à un OSDT après résiliation                                       |
| `provisions_charges`         |     `+`     | Provisions mensuelles de charges récupérables                                                     |
| `regularisation_charges`     |  `+` / `-`  | Régularisation de charges (`+` complément, `-` trop-perçu)                                        |
| `sls`                        |     `+`     | Supplément de Loyer de Solidarité                                                                 |
| `rls`                        |     `-`     | Réduction de Loyer de Solidarité                                                                  |
| `caf_apl`                    |     `-`     | Versement tiers payeur CAF / MSA / APL (**seule preuve fiable d’APL**)                            |
| `appel_depot_garantie`       |     `+`     | Compte courant uniquement : appel initial du dépôt de garantie à la prise d’effet                 |
| `restitution_depot_garantie` |     `-`     | Compte courant uniquement : restitution ou imputation du dépôt de garantie en sortie              |
| `assurance_pour_compte`      |     `+`     | Prime d’assurance souscrite d’office par le bailleur                                              |
| `plan_apurement`             |  `+` / `-`  | Transfert comptable de plan d’apurement en 411 (**jamais** un échéancier mémoire extra-comptable) |
| `frais`                      |     `+`     | Frais administratifs ou contentieux (relance, commandement, commissaire de justice)               |
| `reparations_locatives`      |     `+`     | Réparations locatives récupérables (relier à `id_commande` dès que disponible)                    |
| `materiel_recuperable`       |     `+`     | Matériel récupérable (badges, clés, télécommandes)                                                |
| `encaissement_locataire`     |     `-`     | Règlement du locataire ou tiers payeur hors CAF (FSL, Visale, CCAS…)                              |
| `remboursement_locataire`    |     `+`     | Remboursement d’un trop-perçu au locataire (réduit un crédit → positif)                           |
| `rejet_paiement`             |     `+`     | Rejet bancaire d’un encaissement déjà comptabilisé                                                |
| `effacement_dette`           |     `-`     | Effacement hors encaissement (admission en non-valeur ANV, rétablissement personnel BdF/PRP)      |
| `annulation_ecriture`        |  `+` / `-`  | Contrepassation technique d’une écriture erronée                                                  |
| `solde_initial`              |  `+` / `-`  | **Jeton normatif réservé** : reprise unique avant fenêtre d’export (au plus 1 par `id_bail`)      |
| `autre`                      |  `+` / `-`  | Tout autre mouvement du compte locataire (préciser via `libelle_ecriture` si disponible)          |

## Règles métier et calcul des soldes

- **Démarrage progressif (`categorie_ecriture` et `compte_comptable`)** : `categorie_ecriture` accepte `null` et tout libellé bailleur hors `solde_initial` ; `compte_comptable` est `Optionnel` et ouvert (toute racine ou subdivision PCG / M31 : `411`, `4111`, `4116`, `416`, `4191`…). Une DSI peut donc produire des soldes exacts dès le Jour 1, puis enrichir progressivement.
- **Fenêtre d’export et `solde_initial`** : couper la fenêtre strictement sur `exigible_le >= date_ouverture`. Si l’historique intégral n’est pas exporté, émettre au plus 1 ligne `categorie_ecriture = 'solde_initial'` par `id_bail` portant `SUM(variation_dette_ttc_en_euros)` pour `exigible_le < date_ouverture`, **uniquement si cette somme est non nulle**, avec `exigible_le <= date_ref` et `exigible_le <= MIN(exigible_le)` des autres écritures du bail (typiquement **`date_ouverture - 1 jour`**, ou **`date_ouverture`** pour un report à-nouveau au `01/01`). Pour un ex-bail parti avec solde résiduel n’ayant aucune autre écriture dans la fenêtre, cette ligne unique porte `exigible_le <= date_ref` (ex. `date_ouverture - 1 jour`).
- **Avoirs, indus CAF et signe usuel** : les indus CAF (`+`), avoirs de loyer (`-`) et ajustements RLS (`+`) conservent leur catégorie métier avec signe inversé ; réserver `annulation_ecriture` aux contrepassations techniques. Le signe usuel des 17 catégories recommandées sert au contrôle statistique (`ERROR` uniquement en cas d’inversion majoritaire `> 50 %` avec `N >= 10`), pas à un rejet ligne par ligne.
- **Plans d’apurement (`plan_apurement`)** : exporter uniquement des écritures comptables réelles de transfert (sortie de dette en `-`, échéances en `+`). Leur somme n’est pas nécessairement nulle en export fenêtré.
- **Définition normative des soldes** (toujours calculer par `id_bail` avec `ROUND(..., 2)` avant toute jointure sur `baux.id_lot_principal = patrimoine.id_lot`) :
  - **Solde exigible** : `ROUND(SUM(CASE WHEN exigible_le <= date_ref THEN variation_dette_ttc_en_euros ELSE 0 END), 2)`
  - **Solde comptable** : `ROUND(SUM(variation_dette_ttc_en_euros), 2)`
