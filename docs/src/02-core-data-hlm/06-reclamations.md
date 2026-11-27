##### [PIERRE](../index.md) ∕ [CORE DATA HLM](index.md) ∕ RECLAMATIONS

# core.reclamations.csv

> [!NOTE]
> v1.0.0-beta2

## Objectif

Exposer **toutes les affaires relation-client** (réclamations, demandes techniques ou administratives, tickets…) pour suivre la relation locataire, les délais de traitement et l’astreinte.

- **Clé primaire** : **`id_reclamation`** (`NOT NULL`, unique) — `1 ligne = 1 réclamation / affaire`.
- **Périmètre** : **100 % des affaires ouvertes ou clôturées** sur le patrimoine en gestion (lots, baux ou parties communes avec `id_lot = null`).
- **Fraîcheur recommandée** : **mise à jour horaire** (utile pour l’astreinte et le suivi en journée).

## Colonnes normatives

En plus des 11 colonnes du [socle patrimonial](./02-socle.md#a-socle-patrimonial-et-temporel-11-colonnes) (`id_lot` nullable pour les parties communes), ajouter les **11 colonnes** ci-dessous :

| Champ                                          | Type   | Nullable | Historisé | Définition                                                                                                                   |
| ---------------------------------------------- | ------ | :------: | :-------: | ---------------------------------------------------------------------------------------------------------------------------- |
| `id_reclamation`                               | `TEXT` |   Non    |    non    | **Clé primaire** : identifiant unique et stable de l’affaire dans le SI (ex. `REC-677885`).                                  |
| `id_locataire`                                 | `TEXT` |   Oui    |    non    | Clé vers [`core.baux.csv`](./04-baux.md) : bail concerné (`null` si parties communes ou hors client).                        |
| `id_client`                                    | `TEXT` |   Oui    |    non    | Personne physique ou morale concernée (`null` si parties communes ou hors client).                                           |
| `cree_le`                                      | `TEXT` |   Non    |    non    | Date et heure de création (`YYYY-MM-DDTHH:MM:SS` recommandé ; à défaut `YYYY-MM-DD`).                                        |
| `cloture_le`                                   | `TEXT` |   Oui    |    non    | Date et heure de clôture (`YYYY-MM-DDTHH:MM:SS` recommandé) ; **`null` = affaire encore ouverte**.                           |
| `message`                                      | `TEXT` |   Non    |    non    | Contenu intégral du message initial de l’affaire.                                                                            |
| `ids_locataires_concernes`                     | `TEXT` |   Oui    |    non    | Liste des `id_locataire` liés à l’affaire, séparés par `\|` (ex. `LOC-210482 \| LOC-210484`) ; `null` si inapplicable.       |
| `dernier_evenement_le`                         | `TEXT` |   Oui    |  **oui**  | Date et heure du dernier événement enregistré sur l’affaire (`YYYY-MM-DDTHH:MM:SS` recommandé).                              |
| `dernier_evenement_type`                       | `TEXT` |   Oui    |  **oui**  | Type du dernier événement (ex. `Pièce jointe`, `Appel sortant`, `Bon de commande émis`).                                     |
| `dernier_evenement_contenu`                    | `TEXT` |   Oui    |  **oui**  | Contenu ou extrait du dernier événement.                                                                                     |
| `unite_organisationnelle_en_charge_hierarchie` | `TEXT` |   Oui    |  **oui**  | Chemin hiérarchique des unités en charge, séparateur `>` (ex. `direction_relation_client > service_proximite > agence_sud`). |

> [!NOTE]
> **Historisation automatique dans PIERRE** — À chaque import (idéalement horaire), PIERRE compare ligne à ligne sur `id_reclamation` les colonnes marquées **Historisé** (`dernier_evenement_le`, `dernier_evenement_type`, `dernier_evenement_contenu`, `unite_organisationnelle_en_charge_hierarchie`) et empile chaque changement dans le temps pour reconstituer la trajectoire de l’affaire sans aucun travail supplémentaire côté DSI.

## Exemples de colonnes libres

- `qualification_hierarchie` : qualification hiérarchique (ex. `technique > plomberie > fuite_de_lavabo`)
- `email_collaborateur_en_charge` : email professionnel en minuscules du collaborateur affecté
- `est_vue_par_bailleur` : `oui` ou `non`
- `canal_contact` : `appel_entrant`, `courrier`, `email`, `espace_locataire`, `accueil_agence`
- `perimetre` : `logement`, `batiment`, `site`

> [!NOTE]
> **Remarque PIERRE / CARL** — PIERRE utilise [CARL](../03-core-models-hlm/CARL.md) pour qualifier automatiquement les réclamations. Ne pas nommer de colonne libre `domaine`, `sous_domaine`, `motif`, `integrite_physique`, `lieu`, `obligation_reglementaire` ou `ton`.

<div style="display: flex; justify-content: space-between; margin-top:50px"><p>← <a href="./05-comptes.md">core.comptes.csv</a></p><p><a href="./07-candidatures.md">core.candidatures.csv</a> →</p></div>
