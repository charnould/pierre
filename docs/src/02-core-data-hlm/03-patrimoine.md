##### [PIERRE](../index.md) ∕ [CORE DATA HLM](index.md) ∕ PATRIMOINE

# core.patrimoine.csv

> [!NOTE]
> v1.0.0-beta2

## Objectif

Décrire le **patrimoine physique actuellement en gestion** (caractéristiques techniques, champs RPLS, loyer hors charges et charges) et désigner, via `id_locataire`, le bail **physiquement en place** à `date_extraction`.

- **Clé primaire** : **`id_lot`** (`NOT NULL`, unique) — `1 ligne = 1 lot physique`.
- **Périmètre** : 100 % du patrimoine actuellement en gestion (les lots vendus ou démolis sortent de ce fichier).
- **Fraîcheur recommandée** : **export quotidien**.

## Colonnes normatives

En plus des 11 colonnes du [socle patrimonial](./02-socle.md#a-socle-patrimonial-et-temporel-11-colonnes) (`id_lot` PK `NOT NULL`), ajouter les **15 colonnes** ci-dessous :

| Champ                                 | Type      | Nullable | Définition                                                                                                                                               |
| ------------------------------------- | --------- | :------: | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id_locataire`                        | `TEXT`    |   Oui    | Clé vers [`core.baux.csv`](./04-baux.md) : bail **physiquement en place** à `date_extraction`. **`null` = lot physiquement vacant.**                     |
| `id_rpls`                             | `TEXT`    |   Oui    | Identifiant RPLS du logement (`null` hors RPLS : garages, caves, commerces, parc libre…).                                                                |
| `nature_du_lot`                       | `TEXT`    |   Non    | `logement`, `logement_foyer`, `garage`, `parking`, `box`, `cave`, `commerce`, `autre`.                                                                   |
| `statut_patrimonial`                  | `TEXT`    |   Oui    | Destination hors gestion courante : `null` (exploitation courante), `a_vendre`, `a_demolir`, `a_livrer`, `en_rehabilitation`, `hors_exploitation`.       |
| `adresse`                             | `TEXT`    |   Non    | Adresse postale hors commune et code postal (ex. `20, rue des Pyramides`).                                                                               |
| `code_postal`                         | `TEXT`    |   Non    | Code postal d’acheminement sur 5 car. (ex. `21000` — attribut postal, jamais clé géographique).                                                          |
| `nombre_de_pieces`                    | `INTEGER` |   Oui    | Nombre de pièces principales (RPLS `NBPIECE`, ex. `3`) ; renseigné pour `logement` et `logement_foyer`, `null` hors logement.                            |
| `surface_en_m2`                       | `REAL`    |   Oui    | Surface habitable (`SHAB`, RPLS `SURFHAB`) pour les logements ; surface utile hors logement. Renseignée y compris si vacant.                             |
| `financement`                         | `TEXT`    |   Oui    | Financement principal (RPLS) : `plai`, `plus`, `pls`, `pli`, `libre`, `autre` ; `null` si non applicable.                                                |
| `est_en_qpv`                          | `TEXT`    |   Oui    | Lot en Quartier Prioritaire de la Politique de la Ville : `oui` ou `non` ; `null` si inconnu.                                                            |
| `classe_dpe`                          | `TEXT`    |   Oui    | Classe énergétique du DPE en vigueur : `A`, `B`, `C`, `D`, `E`, `F`, `G` ; `null` si non soumis ou indisponible.                                         |
| `date_dpe`                            | `TEXT`    |   Oui    | Date ISO (`YYYY-MM-DD`) du DPE en vigueur (RPLS `DPE_DATE`) ; détecte les DPE caducs (`< 2021-07-01`) ou expirés (> 10 ans).                             |
| `annee_construction`                  | `INTEGER` |   Oui    | Année de construction ou d’achèvement (RPLS `CONSTRUCT`, ex. `1974`) ; utile pour amiante, plomb et ventes HLM.                                          |
| `loyer_mensuel_hors_charges_en_euros` | `REAL`    |   Oui    | Loyer principal mensuel **hors charges** (décimale `.`). Renseigné **y compris si vacant** ; `null` si non tarifiable (`a_livrer`, `hors_exploitation`). |
| `charges_mensuelles_en_euros`         | `REAL`    |   Oui    | Provisions mensuelles de charges récupérables (décimale `.`, `0` si sans charges) ; renseigné **y compris si vacant**.                                   |

## Points d’attention à l’extraction

- **Ne jamais affecter un bail futur ici** — tant que `baux.debut_bail > date_extraction`, `patrimoine.id_locataire` reste sur le sortant (s’il habite encore le logement) ou `null` (si le lot est déjà vide). Le futur bail vit dans [`core.baux.csv`](./04-baux.md).
- **Vacance et `statut_patrimonial` sont indépendants** — seul `id_locataire IS NULL` définit un lot vacant. Un lot `a_vendre` ou `en_rehabilitation` occupé garde son `id_locataire`, tout comme un occupant sans droit ni titre (OSDT) encore dans les lieux.
- **`logement` vs `logement_foyer`** — utiliser `logement_foyer` pour les logements-foyers, résidences sociales et résidences étudiantes à redevance (exclus des campagnes SLS/OPS/assurances classiques). En colocation à baux individuels, chaque chambre louable est un `id_lot` de nature `logement`.
- **Multi-lots sur un même bail (logement + garage/cave)** — tous les lots loués par le même bail `LOC-500` portent `id_locataire = LOC-500` dans `core.patrimoine.csv` (tandis que `core.baux.csv` ne contient qu’une ligne sur le lot principal).
- **Loyer charges comprises** = `loyer_mensuel_hors_charges_en_euros + COALESCE(charges_mensuelles_en_euros, 0)`. Pour le parc ancien pré-1977 (`financement = 'autre'`), ajouter la colonne libre `est_conventionne_apl` (`oui`/`non`) si besoin pour le SLS.

## Exemples de colonnes libres

- **Adresse & réglementaire** : `complement_adresse` (porte, appartement), `date_permis_construire` (critère légal exact amiante), `est_conventionne_apl`, `est_en_copropriete`, `est_en_zone_anru`, `date_livraison`
- **Descriptif & énergie** : `typologie` (`T3bis`, `Duplex`), `surface_utile_en_m2`, `surface_corrigee_en_m2`, `est_pmr`, `est_senior`, `adaptation_handicap`, `chauffage` (`collectif`/`individuel`), `est_avec_ascenseur`, `classe_ges`
- **Équipe** : `email_charge_gestion_locative`, `email_charge_commercialisation`, `email_charge_proximite`

<div style="display: flex; justify-content: space-between; margin-top:50px"><p>← <a href="./02-socle.md">Socle normatif</a></p><p><a href="./04-baux.md">core.baux.csv</a> →</p></div>
