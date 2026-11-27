##### [PIERRE](../index.md) ∕ [CORE DATA HLM](index.md) ∕ CANDIDATURES

# core.candidatures.csv

> [!NOTE]
> v1.0.0-beta2

## Objectif

Exposer toutes les **candidatures et propositions de logement** émises sur le patrimoine : gestion en flux par contingent, visites, refus, passage en CALEOL et pilotage des rotations.

- **Clé primaire** : **`id_candidature`** (`NOT NULL`, unique) — `1 ligne = 1 proposition d’un demandeur sur un logement donné`.
- **Périmètre** : **100 % des candidatures** ayant eu lieu sur le patrimoine en cours de gestion.
- **Fraîcheur recommandée** : **export quotidien**.
- **Autonome vis-à-vis de `core.baux.csv`** : aucune colonne `id_locataire`, `id_client` ni `signature_bail` ici (dès la signature du bail, la ligne correspondante est créée dans [`core.baux.csv`](./04-baux.md) avec `id_candidature`).

## Colonnes normatives

En plus des 11 colonnes du [socle patrimonial](./02-socle.md#a-socle-patrimonial-et-temporel-11-colonnes) (`id_lot` `NOT NULL`), ajouter les **19 colonnes** ci-dessous :

| Champ                     | Type      | Nullable | Définition                                                                                                                              |
| ------------------------- | --------- | :------: | --------------------------------------------------------------------------------------------------------------------------------------- |
| `id_candidature`          | `TEXT`    |   Non    | **Clé primaire** : identifiant unique et stable de la proposition sur ce lot (ex. `PROP-2026-04128`).                                   |
| `numero_demande_sne`      | `TEXT`    |   Oui    | Numéro unique d’enregistrement SNE (NUD/NUR) du demandeur — relie les propositions multiples d’un même ménage.                          |
| `contingent`              | `TEXT`    |   Oui    | Contingent / réservataire : `prefecture`, `fonctionnaires`, `action_logement`, `collectivite`, `bailleur`, `autre` ; `null` si inconnu. |
| `nom_candidat`            | `TEXT`    |   Non    | Nom et prénom du demandeur (ex. `Becquerel Henri`).                                                                                     |
| `email_candidat`          | `TEXT`    |   Oui    | Courriel du demandeur en minuscules ; `null` si indisponible.                                                                           |
| `telephone_candidat`      | `TEXT`    |   Oui    | Téléphone mobile du demandeur (E.164, ex. `+33621835027`) ; `null` si indisponible.                                                     |
| `cree_le`                 | `TEXT`    |   Non    | Date ISO (`YYYY-MM-DD`) de création ou d’envoi de la proposition au candidat.                                                           |
| `expire_le`               | `TEXT`    |   Oui    | Date ISO (`YYYY-MM-DD`) limite de validité de la proposition ; `null` si sans échéance.                                                 |
| `visite_programmee_le`    | `TEXT`    |   Oui    | Date ISO (`YYYY-MM-DD`) prévue pour la visite du logement.                                                                              |
| `visite_realisee_le`      | `TEXT`    |   Oui    | Date ISO (`YYYY-MM-DD`) effective de réalisation de la visite.                                                                          |
| `accepte_par_candidat_le` | `TEXT`    |   Oui    | Date ISO (`YYYY-MM-DD`) d’acceptation du logement par le candidat.                                                                      |
| `refuse_par_candidat_le`  | `TEXT`    |   Oui    | Date ISO (`YYYY-MM-DD`) de refus ou de désistement du candidat.                                                                         |
| `motifs_refus`            | `TEXT`    |   Oui    | Motif(s) structuré(s) du refus séparés par `\|` (`loyer`, `configuration`, `insecurite`, `sante`, `scolarite`, `emploi`, `autre`).      |
| `commentaire_refus`       | `TEXT`    |   Oui    | Commentaire libre précisant le refus ou le désistement.                                                                                 |
| `inscrit_caleol_le`       | `TEXT`    |   Oui    | Date ISO (`YYYY-MM-DD`) d’inscription du dossier à l’ordre du jour CALEOL.                                                              |
| `caleol_le`               | `TEXT`    |   Oui    | Date ISO (`YYYY-MM-DD`) prévue ou tenue de la commission CALEOL.                                                                        |
| `rang_caleol`             | `INTEGER` |   Oui    | Rang de classement prononcé par la CALEOL (`1`, `2`, `3`…) ; `null` si non classé.                                                      |
| `accepte_caleol_le`       | `TEXT`    |   Oui    | Date ISO (`YYYY-MM-DD`) d’attribution favorable prononcée par la CALEOL.                                                                |
| `rejete_caleol_le`        | `TEXT`    |   Oui    | Date ISO (`YYYY-MM-DD`) de non-attribution ou de rejet par la CALEOL.                                                                   |

## Points d’attention à l’extraction

- **Un ménage, plusieurs propositions** — un même demandeur (`numero_demande_sne`) peut apparaître sur plusieurs lignes s’il reçoit plusieurs propositions sur différents logements.
- **Désistement post-CALEOL** — une même ligne peut légitimement porter `accepte_par_candidat_le` (ou `accepte_caleol_le`) **et** `refuse_par_candidat_le` en cas de désistement ultérieur. En revanche, `accepte_caleol_le` et `rejete_caleol_le` sont mutuellement exclusifs.
- **Rangs multiples en CALEOL** — lorsque les rangs `1`, `2` et `3` portent tous `accepte_caleol_le` (sous réserve de refus du précédent), renseigner `rang_caleol` permet d’identifier l’attributaire actif sans ambiguïté.

## Exemples de colonnes libres

- `email_collaborateur_createur` : email professionnel (minuscules) du gestionnaire ayant créé la proposition
- `situation_familiale` : `seul`, `couple`, `monoparental`, `famille`
- `nombre_personnes_foyer`, `nombre_enfants` : entiers
- `revenus_mensuels_en_euros` : montant mensuel déclaré (décimale `.`)
- `priorite_attribution` : `dalo`, `accord_collectif`, `relogement_anru`, `mutation`, `standard`
- `motif_priorite` : `mal_loge`, `suroccupation`, `violences_conjugales`, `handicap`
- `est_mobilite_professionnelle` : `oui` ou `non`
- `score_cotation` : score numérique issu de la grille de cotation

<div style="display: flex; justify-content: space-between; margin-top:50px"><p>← <a href="./06-reclamations.md">core.reclamations.csv</a></p><p><a href="./08-travaux.md">core.travaux.csv</a> →</p></div>
