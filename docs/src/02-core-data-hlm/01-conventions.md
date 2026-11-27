##### [PIERRE](../index.md) ∕ [CORE DATA HLM](index.md) ∕ CONVENTIONS

# Conventions

Règles transverses applicables aux six fichiers `core.*.csv`. Le référentiel est agnostique au canal de transmission (SFTP, dépôt manuel, API, stockage objet…).

## Format des fichiers

| Règle            | Détail                                                         |
| ---------------- | -------------------------------------------------------------- |
| Format           | `csv`, encodage `UTF-8` (avec ou sans BOM)                     |
| Séparateur       | point-virgule (`;`)                                            |
| En-tête et ordre | ligne d’en-tête obligatoire ; ordre des colonnes libre         |
| Nommage          | `core.<nom_logique>.csv` (noms réservés)                       |
| Valeur absente   | cellule vide (interprétée comme `null`) sur colonnes nullables |

## Identifiants en texte (zéros en tête)

Tous les identifiants et codes (`id_*`, `code_insee`, `code_postal`, `siren_prestataire`, `numero_allocataire_caf`, `numero_demande_sne`) sont des **chaînes de caractères (`TEXT`)**.

- Conserver strictement les zéros en tête (`01053` ≠ `1053`, `004128` ≠ `4128`).
- Ne pas ouvrir et réenregistrer un CSV dans Excel sans précaution (Excel supprime les zéros en tête et altère les dates).

## Dates et horodatages (ISO 8601)

Toutes les dates sont en heure locale du bailleur (sans fuseau horaire) :

| Type            | Format                | Exemple               | Usage                                                                               |
| --------------- | --------------------- | --------------------- | ----------------------------------------------------------------------------------- |
| **Date civile** | `YYYY-MM-DD`          | `2026-06-15`          | Toutes les dates sans horaire (`date_extraction`, `date_exigibilite`, baux…)        |
| **Horodatage**  | `YYYY-MM-DDTHH:MM:SS` | `2026-06-15T14:30:00` | Événements horodatés (`reclamations.cree_le`, `cloture_le`, `dernier_evenement_le`) |
| **Mois**        | `YYYY-MM`             | `2026-06`             | Mois locatif (`comptes.mois_concerne`)                                              |

> [!NOTE]
> Sur une colonne horodatée (`YYYY-MM-DDTHH:MM:SS`), filtrer en SQL avec `date(col) <= '2026-05-31'` ou `col < '2026-06-01'` (car `'2026-05-31T14:30:00' <= '2026-05-31'` est faux). Les dates civiles doivent rester strictement en `YYYY-MM-DD`.

## Nombres et montants

- Décimales marquées par le **point (`.`)**, sans espace de millier ni symbole `€` : `345.75`.
- Unité explicite dans le nom (`_en_m2`, `_en_euros`), ainsi que la base fiscale ou de charges lorsqu’ambiguë (`loyer_mensuel_hors_charges_en_euros`, `charges_mensuelles_en_euros`, `montant_ht_en_euros`, `montant_en_euros` TTC).

## Booléens (`est_*`)

Toute colonne booléenne (normative ou libre) est préfixée par `est_` (`est_en_qpv`, `est_annule`, `est_pmr`…) et prend uniquement **`oui`**, **`non`** ou cellule vide (`null`). Jamais `0`/`1`, `O`/`N` ni `true`/`false`.

## Listes multi-valeurs dans une cellule

**Un seul séparateur normatif partout : `|`** (espace, barre verticale, espace).

- Cotitulaires (`nom_locataire`) : `Becquerel Henri | Curie Marie`
- Locataires liés (`ids_locataires_concernes`) : `LOC-210482 | LOC-210484`
- Motifs de refus (`motifs_refus`) : `loyer | configuration`
- Prestations (`prestations`) : `Dépose mitigeur, joint et flexible | Peinture plafond séjour`

Ce séparateur évite toute collision avec le `;` du CSV comme avec les virgules du français.

## Téléphones et emails

- **Téléphones** : privilégier un mobile au format **E.164** (`+33611563959`). Les formes usuelles (`06.11.56.39.59`) sont tolérées. _(PIERRE normalise automatiquement en E.164 à l’import.)_
- **Emails** : toujours en **minuscules**. L’email professionnel est l’identifiant stable des collaborateurs.

## Hiérarchies (`*_hierarchie`)

Seules les colonnes se terminant par `_hierarchie` portent un chemin hiérarchique, du plus général au plus précis, séparé par `>` (espace, `>`, espace) :

```text
direction_relation_client > service_proximite > agence_sud
```

- Segments en minuscules, sans accent, espaces remplacés par `_` (la ponctuation métier reste : `r+1`).
- Un seul segment s’écrit sans séparateur ; cellule vide = `null` ; un niveau absent est omis.

## Nommage, nullabilité et colonnes libres

- **`id_*`** = clé informatique stable (`TEXT`) ; **`nom_*`** = libellé lisible ; **`*_le`** = jalon événementiel (`cree_le`, `cloture_le`, `caleol_le`…).
- **Présence obligatoire, zéro alias** : toute colonne normative doit figurer dans l’en-tête avec son nom exact. Aucune colonne en doublon ni redondante avec le socle (ex. pas de colonne `vacant` quand `patrimoine.id_locataire IS NULL` porte déjà la vacance).
- **Colonnes libres** : noms auto-explicites en `snake_case` sans accent, avec unité (`_en_m2`, `_en_euros`), préfixe `est_` (`oui`/`non`) pour les booléens, suffixe `_hierarchie` pour les arborescences, et valeurs discrètes lisibles (`individuel`/`collectif` plutôt que `I`/`C`).

<div style="display: flex; justify-content: space-between; margin-top:50px"><p>← <a href="./index.md">Introduction</a></p><p><a href="./02-socle.md">Socle normatif</a> →</p></div>
