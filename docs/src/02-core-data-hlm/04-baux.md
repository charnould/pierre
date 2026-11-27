##### [PIERRE](../index.md) ∕ [CORE DATA HLM](index.md) ∕ BAUX

# core.baux.csv

> [!NOTE]
> v1.0.0-beta2

## Objectif

Pivot central du référentiel : exposer tous les **baux et dossiers locataires** (identité, coordonnées et jalons contractuels d’entrée et de sortie).

- **Clé primaire** : **`id_locataire`** (`NOT NULL`, unique) — `1 ligne = 1 bail / dossier locataire`.
- **Périmètre** : **100 % des baux contractualisés dans le SI** (actifs, en préavis, OSDT, futurs signés et terminés).
- **Fraîcheur recommandée** : **export quotidien**.

## Colonnes normatives

En plus des 11 colonnes du [socle patrimonial](./02-socle.md#a-socle-patrimonial-et-temporel-11-colonnes) (**`id_lot` `NOT NULL` = lot principal du bail**), ajouter les **16 colonnes** ci-dessous :

| Champ                        | Type   | Nullable | Définition                                                                                                                |
| ---------------------------- | ------ | :------: | ------------------------------------------------------------------------------------------------------------------------- |
| `id_locataire`               | `TEXT` |   Non    | **Clé primaire** : identifiant unique et stable du bail / dossier locataire.                                              |
| `id_client`                  | `TEXT` |   Non    | Identifiant de la personne physique ou morale titulaire principale (`1 id_client → N id_locataire`).                      |
| `id_candidature`             | `TEXT` |   Oui    | Clé optionnelle vers [`core.candidatures.csv`](./07-candidatures.md) ayant abouti à ce bail ; `null` si indisponible.     |
| `type_titulaire`             | `TEXT` |   Non    | `personne_physique` ou `personne_morale` (IML, association, CCAS — exclut les personnes morales du SLS/OPS individuel).   |
| `nom_locataire`              | `TEXT` |   Non    | Nom et prénom du titulaire (ex. `Becquerel Henri`). Si cotitulaires, séparer par `\|` (`Becquerel Henri \| Curie Marie`). |
| `email_locataire`            | `TEXT` |   Oui    | Courriel principal en minuscules ; `null` si indisponible.                                                                |
| `telephone_locataire`        | `TEXT` |   Oui    | Téléphone mobile principal (E.164, ex. `+33611563959`) ; `null` si indisponible.                                          |
| `numero_allocataire_caf`     | `TEXT` |   Oui    | Numéro d’allocataire CAF ; `null` si absent ou inconnu. _(Ne prouve pas la perception d’APL : voir `comptes`.)_           |
| `numero_demande_sne`         | `TEXT` |   Oui    | Numéro unique d’enregistrement SNE (NUD/NUR) à l’origine du bail ; `null` si indisponible.                                |
| `signature_bail`             | `TEXT` |   Oui    | Date ISO (`YYYY-MM-DD`) de signature du contrat de bail ; `null` si inconnue.                                             |
| `debut_bail`                 | `TEXT` |   Non    | Date ISO (`YYYY-MM-DD`) de prise d’effet du bail / début de quittancement (peut être future si signé à l’avance).         |
| `etat_des_lieux_entrant`     | `TEXT` |   Oui    | Date ISO (`YYYY-MM-DD`) prévue ou effective de l’état des lieux entrant.                                                  |
| `date_conge`                 | `TEXT` |   Oui    | Date ISO (`YYYY-MM-DD`) de réception du congé ou notification de résiliation ; `null` si aucun départ annoncé.            |
| `pre_etat_des_lieux_sortant` | `TEXT` |   Oui    | Date ISO (`YYYY-MM-DD`) prévue ou effective de la visite-conseil.                                                         |
| `etat_des_lieux_sortant`     | `TEXT` |   Oui    | Date ISO (`YYYY-MM-DD`) prévue ou effective de l’état des lieux sortant.                                                  |
| `fin_bail`                   | `TEXT` |   Oui    | Date ISO (`YYYY-MM-DD`) de fin de bail / fin de quittancement (prévue si préavis, effective si parti).                    |

## Points d’attention à l’extraction

- **Multi-lots (logement + garage/cave)** — toujours **une seule ligne par `id_locataire`**, avec `baux.id_lot` égal au **lot principal** (`nature_du_lot = 'logement'` en priorité). Les annexes sont reliées via `core.patrimoine.csv`.
- **Coexistence sortant + futur entrant** — pendant un préavis, le bail sortant et le futur bail signé (`debut_bail > date_extraction`) coexistent sur le même `id_lot`, sans jamais écraser le sortant.
- **Maintien dans les lieux (OSDT)** — un bail résilié (`fin_bail < date_extraction`) dont `patrimoine.id_locataire = baux.id_locataire` signale un occupant encore physiquement présent.
- **Retrait de congé** — si le locataire annule son congé, `date_conge` et `fin_bail` repassent à `null`.
- **CAF ≠ APL** — `numero_allocataire_caf` n’atteste pas le versement d’une APL (seule une écriture récente `categorie = 'caf_apl'` dans `core.comptes.csv` fait foi).

## Exemples de colonnes libres

- `motif_fin_bail` : libellé ERP du motif de sortie (`Congé locataire`, `Mutation interne`, `Transfert de bail`, `Décès`, `Expulsion`, `Vente au locataire`…)
- `fin_assurance` : date ISO (`YYYY-MM-DD`) d’expiration de l’attestation d’assurance habitation connue dans le SI
- `adresse_correspondance` : adresse de réexpédition d’un ex-locataire ou adresse de tutelle/curatelle
- `protection_juridique` : `tutelle`, `curatelle`, `sauvegarde_justice`, `habilitation_familiale`
- `stade_contentieux` : `amiable`, `commandement`, `assignation`, `jugement`, `expulsion`, `protocole_borloo`, `surendettement_bdf`
- `est_assurance_pour_compte` : `oui` ou `non`
- `email_cotitulaire`, `telephone_cotitulaire` : coordonnées dédiées du cotitulaire si séparées dans l’ERP
- `est_visite_conseil_refusee` : `oui` ou `non`
- `date_enregistrement_conge` : date ISO (`YYYY-MM-DD`) de saisie du congé dans l’ERP
- `mode_de_paiement` : `prelevement`, `virement`, `cheque`, `especes`, `carte`

<div style="display: flex; justify-content: space-between; margin-top:50px"><p>← <a href="./03-patrimoine.md">core.patrimoine.csv</a></p><p><a href="./05-comptes.md">core.comptes.csv</a> →</p></div>
