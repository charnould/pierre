##### [PIERRE](../index.md) ∕ [CORE DATA HLM](index.md) ∕ TRAVAUX

# core.travaux.csv

> [!NOTE]
> v1.0.0-beta2

## Objectif

Lister **100 % des bons de commande de travaux et diagnostics** émis sur le patrimoine actuellement en gestion (niveau lot, entrée, bâtiment ou site) : travaux de relocation, entretien courant, diagnostics obligatoires, suivi prestataires et réparations locatives récupérables via [`core.comptes.csv`](./05-comptes.md).

- **Clé primaire** : **`id_travaux`** (`NOT NULL`, unique) — `1 ligne = 1 bon de commande`.
- **Périmètre** : **historique complet** sur le patrimoine en gestion, y compris les bons annulés (`est_annule = 'oui'`).
- **Fraîcheur recommandée** : **export quotidien**.

## Colonnes normatives

En plus des 11 colonnes du [socle patrimonial](./02-socle.md#a-socle-patrimonial-et-temporel-11-colonnes) (`id_lot` nullable pour les parties communes), ajouter les **17 colonnes** ci-dessous :

| Champ                      | Type   | Nullable | Définition                                                                                                                                           |
| -------------------------- | ------ | :------: | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id_travaux`               | `TEXT` |   Non    | **Clé primaire** : identifiant unique et stable du bon de commande (ex. `BDC-2026-34567`).                                                           |
| `id_locataire`             | `TEXT` |   Oui    | Clé vers [`core.baux.csv`](./04-baux.md) : bail sortant en `relocation`, occupant en `entretien_courant`, `null` en parties communes.                |
| `id_reclamation`           | `TEXT` |   Oui    | Jointure optionnelle vers [`core.reclamations.csv`](./06-reclamations.md) (`entretien_courant`).                                                     |
| `contexte`                 | `TEXT` |   Non    | Famille métier : `relocation`, `entretien_courant` ou `rehabilitation`.                                                                              |
| `est_annule`               | `TEXT` |   Non    | `oui` ou `non` (les bons annulés sont exclus des montants et durées ; ne pas ajouter de colonne `statut` redondante).                                |
| `code_corps_etat`          | `TEXT` |   Non    | Code corps d’état natif de l’ERP, format libre (numérique `04`, code court `PLO`, `CREP` ou libellé `PLOMBERIE`). Voir codes recommandés ci-dessous. |
| `libelle_corps_etat`       | `TEXT` |   Oui    | Intitulé humain complet du corps d’état (ex. `Diagnostic amiante`, `Plomberie et sanitaires`).                                                       |
| `montant_ht_en_euros`      | `REAL` |   Oui    | Montant **HT** en euros (décimale `.`, `>= 0` ; `0` valide sur marché forfaitaire ou GPA) ; `null` si non chiffré.                                   |
| `nom_prestataire`          | `TEXT` |   Oui    | Raison sociale du prestataire (ex. `Expertam`).                                                                                                      |
| `siren_prestataire`        | `TEXT` |   Oui    | Numéro SIREN (9 chiffres) ou SIRET (14 chiffres), conservé en texte (zéros en tête préservés).                                                       |
| `cree_le`                  | `TEXT` |   Non    | Date ISO (`YYYY-MM-DD`) d’émission ou d’envoi du bon au prestataire.                                                                                 |
| `debut_theorique`          | `TEXT` |   Oui    | Date ISO (`YYYY-MM-DD`) prévisionnelle de démarrage inscrite sur le bon.                                                                             |
| `fin_theorique`            | `TEXT` |   Oui    | Date ISO (`YYYY-MM-DD`) prévisionnelle de fin inscrite sur le bon.                                                                                   |
| `debut_reel`               | `TEXT` |   Oui    | Date ISO (`YYYY-MM-DD`) réelle de démarrage sur site.                                                                                                |
| `fin_reelle`               | `TEXT` |   Oui    | Date ISO (`YYYY-MM-DD`) réelle d’achèvement / réception sur site (**jamais** la date de facturation) ; `null` si non fiable.                         |
| `appreciation_prestataire` | `TEXT` |   Oui    | Évaluation qualité : `satisfaisant`, `moyen`, `insatisfaisant` ; `null` si non évalué.                                                               |
| `prestations`              | `TEXT` |   Oui    | Postes commandés ou réalisés ; si plusieurs postes, les séparer par `\|` (espace, barre verticale, espace).                                          |

## Codes recommandés pour les diagnostics et nuisibles

**Aucun trigramme n’est obligatoire** : conservez tels quels les codes de votre ERP (codes numériques `04`, acronymes `PLO`, `PLB`, `CREP`, libellés `PLOMBERIE`…) sans table de transcodage côté DSI, en renseignant `libelle_corps_etat` pour l’intitulé humain.

Si votre export peut directement émettre ces **7 codes conventionnels**, ils sont reconnus nativement sans paramétrage supplémentaire pour les contrôles réglementaires et sanitaires ; sinon (ou en cas de collision, ex. `PLB` utilisé pour la plomberie et `CREP` pour le plomb), la correspondance se règle simplement côté PIERRE :

| Code  | Intervention / diagnostic                                                                   |
| ----- | ------------------------------------------------------------------------------------------- |
| `AMI` | Repérage / diagnostic amiante avant travaux (immeubles avant 1997)                          |
| `PLB` | Diagnostic plomb / CREP (immeubles avant 1949)                                              |
| `DPE` | Diagnostic de performance énergétique                                                       |
| `DEL` | Diagnostic électricité (> 15 ans — distinct des travaux d’électricité `ELE`)                |
| `DGZ` | Diagnostic gaz (> 15 ans — distinct des travaux chauffage/gaz `CHAU`/`GAZ`)                 |
| `DDT` | Pack diagnostics regroupés sur un même bon de commande (détail dans `prestations` via `\|`) |
| `NUI` | Traitement anti-nuisibles (punaises de lit, blattes, rongeurs)                              |

## Points d’attention à l’extraction

- **Fiabilité de `fin_reelle`** — ne renseigner `fin_reelle` que si elle correspond à la **date réelle de réception ou fin sur site**, jamais à la date de facturation. En cas de doute, laisser `null`.
- **Parties communes** — détectées automatiquement lorsque `id_lot IS NULL` (localisation portée par `id_entree`, `id_batiment` et/ou `id_site`).
- **Prestations multiples** — séparer chaque poste par `|` (ex. `Dépose mitigeur, joint et flexible | Peinture plafond séjour | Remplacement cylindre serrure`).

## Exemples de colonnes libres

- `email_collaborateur_createur` : email professionnel (minuscules) du collaborateur ayant émis le bon
- `urgence` : `critique`, `haute`, `normale`, `planifiee`
- `imputation` : `bailleur`, `locataire`, `assurance`, `garantie_parfait_achevement`
- `reference_marche`, `numero_chantier` : références marché/BPU ou chantier multi-bons
- `date_facturation` : date ISO (`YYYY-MM-DD`) de facturation (distincte de `fin_reelle`)
- `categorie_hierarchie` : classification technique hiérarchique (règle `>`)

<div style="display: flex; justify-content: space-between; margin-top:50px"><p>← <a href="./07-candidatures.md">core.candidatures.csv</a></p><p>&nbsp;</p></div>
