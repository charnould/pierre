---
title: 'core.patrimoine.csv'
description: 'Spécification de la table socle core.patrimoine.csv (23 colonnes) : topologie, organigramme, géographie INSEE, RPLS, vacance et loyers.'
audience: technique
sidebar:
  order: 1
  label: 'patrimoine'
  badge:
    text: 'Requis'
    variant: 'info'
---

`v1.0.0-beta.8` · `Fichier requis (socle)`

Unique maître du **patrimoine physique** : topologie, organigramme, géographie, attributs RPLS, loyer et pointeur d’occupation instantanée.

- **Clé primaire** : `id_lot` (`1 ligne = 1 lot physique`).
- **Périmètre** : 100 % du parc en gestion, plus idéalement les lots sortis encore référencés (`statut_patrimonial = 'sorti_du_patrimoine'`).
- **Fraîcheur** : quotidienne (même date civile que [`core.baux.csv`](/core-data-hlm/tables/baux/)).

> [!TIP]
> **Repère DSI : démarrer avec 4 colonnes obligatoires seulement** — Pour un premier export valide dès le Jour 1, seules **4 colonnes** sont strictement requises : `id_lot`, `statut_patrimonial`, `nature_du_lot` et `code_commune_insee` (toutes les autres sont optionnelles et s’enrichissent ensuite à votre rythme). `otto build` migre automatiquement vos anciens codes INSEE de communes fusionnées et génère `core.communes.csv` sans effort supplémentaire.

## Exemple CSV

```csv title="core.patrimoine.csv (extrait illustratif)"
id_lot,id_bail_occupant,statut_patrimonial,nature_du_lot,numero_etage,entree,batiment,residence,adresse_voie,code_commune_insee,gestion_hierarchie,nombre_de_pieces,surface_en_m2,annee_construction,classe_dpe,dpe_realise_le,est_en_qpv,est_avec_ascenseur,accessibilite,mode_financement,id_rpls,loyer_mensuel_hors_charges_en_euros,charges_mensuelles_en_euros
LOT-0042,BAIL-0118,en_exploitation,logement,2,A,Les Lilas - Bâtiment A,Résidence Les Lilas,14 rue des Fleurs,21231,agence_dijon_metropole > secteur_dijon_nord,3,66.5,1978,d,2023-06-15,true,true,non_accessible,plus,021004218,412.80,118.50
LOT-0099,,en_exploitation,garage,-1,,Les Lilas - Bâtiment A,Résidence Les Lilas,14 rue des Fleurs,21231,agence_dijon_metropole > secteur_dijon_nord,,,,,,,,,48.00,6.50
```

## Colonnes (23)

| Champ                                 | Type      |  Exigence  | Définition                                                                                                                                                                       |
| ------------------------------------- | --------- | :--------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id_lot`                              | `TEXT`    | **Requis** | **PK** : identifiant unique et stable du lot physique.                                                                                                                           |
| `id_bail_occupant`                    | `TEXT`    | Optionnel  | Bail **physiquement en place** (`null` = vacant ; `null` obligatoire si `sorti_du_patrimoine`).                                                                                  |
| `statut_patrimonial`                  | `TEXT`    | **Requis** | Énumération fermée : `en_exploitation`, `a_vendre`, `a_demolir`, `a_livrer`, `en_rehabilitation`, `hors_exploitation`, `sorti_du_patrimoine`.                                    |
| `nature_du_lot`                       | `TEXT`    | **Requis** | Énumération fermée (extensible en `v1.x`) : `logement`, `logement_fonction`, `logement_foyer`, `garage`, `parking`, `box`, `cave`, `commerce`, `autre`.                          |
| `numero_etage`                        | `INTEGER` | Optionnel  | Niveau signé (`0` = RDC, `-1` = 1er sous-sol, `1` = 1er étage… ; `null` si non applicable).                                                                                      |
| `entree`                              | `TEXT`    | Optionnel  | Libellé de la cage d’escalier ou du hall, local au bâtiment (`A`, `B`, `Hall Nord`… ; requiert `batiment`).                                                                      |
| `batiment`                            | `TEXT`    | Optionnel  | Nom lisible unique du bâtiment ou de l’immeuble sur le parc (`1 batiment → 1 residence` ; `null` si hors bâtiment).                                                              |
| `residence`                           | `TEXT`    | Optionnel  | Nom lisible unique de la résidence ou de l’ensemble immobilier (`null` si immeuble isolé ou pavillon diffus).                                                                    |
| `adresse_voie`                        | `TEXT`    | Optionnel  | Voie et numéro postal, hors commune et code postal (PII).                                                                                                                        |
| `code_commune_insee`                  | `TEXT`    | **Requis** | Code officiel géographique INSEE actif sur 5 caractères (PLM : arrondissement ou commune mère ; FK critique vers [`core.communes.csv`](/core-data-hlm/modele/#corecommunescsv)). |
| `gestion_hierarchie`                  | `TEXT`    | Optionnel  | Chemin hiérarchique d’organisation gestionnaire du lot séparé par `>` (du plus large au plus fin, niveaux réellement structurants uniquement ; `null` si aucun découpage).       |
| `nombre_de_pieces`                    | `INTEGER` | Optionnel  | Nombre de pièces principales (`>= 1`, RPLS `NBPIECE`).                                                                                                                           |
| `surface_en_m2`                       | `REAL`    | Optionnel  | Surface habitable (`SHAB`, `> 0`) sur les logements ; surface utile sinon.                                                                                                       |
| `annee_construction`                  | `INTEGER` | Optionnel  | Année de construction ou d’achèvement (RPLS `CONSTRUCT`).                                                                                                                        |
| `classe_dpe`                          | `TEXT`    | Optionnel  | Énumération fermée : `a`, `b`, `c`, `d`, `e`, `f`, `g`.                                                                                                                          |
| `dpe_realise_le`                      | `DATE`    | Optionnel  | Date du DPE en vigueur (RPLS `DPE_DATE`) ; `WARNING` si renseigné alors que `classe_dpe` est `null`.                                                                             |
| `est_en_qpv`                          | `BOOL`    | Optionnel  | Lot situé en Quartier Prioritaire de la Politique de la Ville.                                                                                                                   |
| `est_avec_ascenseur`                  | `BOOL`    | Optionnel  | Présence d’un ascenseur dans le bâtiment, recopiée sur chaque lot.                                                                                                               |
| `accessibilite`                       | `TEXT`    | Optionnel  | **Référentiel ouvert bailleur** : niveau d’accessibilité du lot (ex. `non_accessible`, `accessible`, `adaptable`, `adapte`).                                                     |
| `mode_financement`                    | `TEXT`    | Optionnel  | **Référentiel ouvert bailleur** : libellé canonique du mode de financement (métropole et Outre-mer).                                                                             |
| `id_rpls`                             | `TEXT`    | Optionnel  | Identifiant RPLS du logement (`null` hors RPLS : annexes, commerces, parc libre…).                                                                                               |
| `loyer_mensuel_hors_charges_en_euros` | `REAL`    | Optionnel  | Loyer mensuel hors charges propre à ce lot (`>= 0`, hors annexes rattachées et SLS/RLS) : en vigueur si occupé, cible si vacant.                                                 |
| `charges_mensuelles_en_euros`         | `REAL`    | Optionnel  | Provisions mensuelles de charges récupérables du lot (`>= 0`), y compris si vacant.                                                                                              |

## Arbitrage de `statut_patrimonial`

| Situation terrain                                                        | `statut_patrimonial` |
| ------------------------------------------------------------------------ | -------------------- |
| Vacance de rotation, travaux courants ou réhabilitation en milieu occupé | `en_exploitation`    |
| Travaux lourds / réhabilitation avec lot **retiré de la location**       | `en_rehabilitation`  |
| Sinistre grave inhabitable, gel ANRU, réserve stratégique                | `hors_exploitation`  |
| Logement de fonction ou de gardien (`logement_fonction`)                 | `hors_exploitation`  |
| Local associatif hors location courante (`autre`)                        | `hors_exploitation`  |

## Règles métier

- **Baux futurs et multi-lots** : ne jamais placer un bail futur (`debut_bail_le > date_ref`) dans `id_bail_occupant`. Sur un bail multi-lots, le lot principal et chaque annexe non restituée portent le même `id_bail_occupant`.
- **Unicité de `batiment` et `entree` local au bâtiment** : `residence` et `batiment` sont des libellés uniques sur le parc (en cas d’homonymie type « Bâtiment A » sur deux résidences, qualifier dès l’extraction : ex. `Montchapet - Bâtiment A`), garantissant `1 batiment → 1 residence`. `entree` reste **local au bâtiment** (`A`, `B`, `Hall Nord`) et requiert `batiment` (`WARNING` sinon) — aucune concaténation artificielle nécessaire.
- **`logement` vs `logement_foyer`** : utiliser `logement_foyer` pour les résidences sociales, étudiantes et foyers à redevance (redevance globale dans `loyer_mensuel_hors_charges_en_euros`). En colocation à baux individuels, chaque chambre louable est un `id_lot` de nature `logement`.
- **`logement_fonction`** : logement de gardien, de concierge ou par nécessité de service. Statut `hors_exploitation`, sauf si un statut plus spécifique s’applique (`a_vendre`, `a_demolir`, `en_rehabilitation`, `a_livrer`, `sorti_du_patrimoine`). Un bail de fonction peut rester dans `id_bail_occupant`. Au retour en location courante, la nature redevient `logement` et le statut `en_exploitation`. Une loge sans pièces principales reste `autre`.
- **Organisation de gestion (`gestion_hierarchie`)** : chemin séparé par `' > '` du niveau le plus large au plus fin en `snake_case` minuscules ASCII sans accent (ex. `agence_dijon_metropole > secteur_dijon_nord`, ou `esh_bourgogne > direction_est > agence_dijon > secteur_gresilles`), sans code interne ERP. N’inclure que les niveaux qui segmentent réellement le parc — ne pas préfixer par une constante répétée sur 100 % des lignes, et laisser `null` chez un bailleur sans découpage interne.
- **Loyer charges comprises** : `loyer_mensuel_hors_charges_en_euros + COALESCE(charges_mensuelles_en_euros, 0)`. Le quittancement réel (IRL, annexes, SLS/RLS) vit dans [`core.ecritures_locataires.csv`](/core-data-hlm/tables/ecritures-locataires/).
