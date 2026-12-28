---
title: 'Conventions'
description: 'Règles syntaxiques et sémantiques transverses de Core Data HLM : RFC 4180, types, dates, listes, énumérations, PII et extensions extra_*.'
audience: technique
sidebar:
  order: 4
  label: 'Conventions'
---

`v1.0.0-beta.8`

Règles syntaxiques et sémantiques transverses applicables à tous les fichiers `core.*.csv`, indépendamment du canal de transfert.

> [!TIP]
> **Votre ERP exporte autrement ? `otto build` normalise pour vous** — Cette page décrit le **format canonique publié** (celui vérifié par `otto audit`). En pratique, si votre DSI passe par [`otto build`](/core-data-hlm/otto/), vous n’avez pas à reformater à la main l’encodage Windows-1252, le BOM UTF-8, le séparateur `;`, `CRLF`, l’ordre des colonnes, les dates `DD/MM/YYYY`, les décimaux français (`1 234,50 €`), les booléens (`oui`/`non`), les sentinelles (`N/A`), les téléphones FR (`06 12…`) ni les anciens codes INSEE : tout est converti automatiquement.

## Aide-mémoire rapide : exemples valides vs interdits

| Sujet                           | Format canonique valide                            | À éviter (`ERROR` en audit)              |
| ------------------------------- | -------------------------------------------------- | ---------------------------------------- |
| **Montant en euros**            | `485.50`, `-620.00`, `0`                           | `485,50 €`, `1 200`, `485.500`, `-0`     |
| **Date civile (`*_le`)**        | `2026-12-02`                                       | `02/12/2026`, `2026-12-02T00:00:00`      |
| **Booléen (`est_*`)**           | `true`, `false` (ou `1`, `0`)                      | `OUI`, `NON`, `TRUE`, `FALSE`            |
| **Valeur absente**              | Cellule vide (`,,`)                                | `NULL`, `N/A`, `-`, `aucun`              |
| **Liste multi-valeurs**         | Cellule guillemetée avec 1 valeur par ligne (`\n`) | `A;B`, `A\|B`, `["A","B"]`               |
| **Hiérarchie (`*_hierarchie`)** | `agence_dijon > secteur_nord`                      | `Agence Dijon / Secteur Nord`, `a > > b` |
| **Téléphone / E-mail**          | `+33612345678` · `jean.dupont@exemple.fr`          | `06 12 34 56 78` · `Jean@Exemple.FR`     |

## Niveaux d’exigence et sévérité

La spécification distingue deux niveaux de gravité en validation (selon la RFC 2119) : **`DOIT`** / **`INTERDIT`** produisent une erreur bloquante (**`ERROR`**, export non conforme), tandis que **`DEVRAIT`** / **`RECOMMANDÉ`** produisent un avertissement (**`WARNING`**, export accepté, qualité perfectible).

Chaque colonne normative relève de l’un des deux niveaux suivants :

| Niveau          | Présence en en-tête | Cellule vide (`null`) | Effet si la colonne est absente |
| --------------- | :-----------------: | :-------------------: | ------------------------------- |
| **`Requis`**    |     Obligatoire     |  Interdite (`ERROR`)  | `ERROR`                         |
| **`Optionnel`** |     Facultative     |       Autorisée       | Équivalent à `null` partout     |

## Format filaire RFC 4180

Tous les fichiers sont des CSV standards, lisibles sans prétraitement par tout parseur RFC 4180 :

| Propriété       | Contrat                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Délimiteur      | Virgule `,` ; guillemets `"` obligatoires si `,`, `"` (`""`) ou saut de ligne dans la valeur                                                                             |
| Encodage        | **UTF-8 sans BOM** (`ERROR` si BOM présent ; normalisation NFC recommandée)                                                                                              |
| Fins de ligne   | `LF` (`\n`) recommandé (`CRLF` toléré sans erreur) ; `\r\n` interne aux champs normalisé en `\n`                                                                         |
| En-tête         | Obligatoire, noms exacts en **minuscules strictes** (sensible à la casse), ordre des colonnes libre                                                                      |
| Valeur nulle    | Cellule vide (`,,` ou `,"",`)                                                                                                                                            |
| Structure       | `0` ligne de données autorisée ; colonnes dupliquées et lignes blanches intermédiaires **INTERDITES**                                                                    |
| Préfixe `core.` | Réservé aux 8 fichiers normatifs ; en archive `.zip`, fichiers placés directement à la racine (`ERROR` si un sous-dossier racine enveloppe l’export, `__MACOSX/` ignoré) |

## Types et syntaxe

Six types logiques suffisent à décrire l’ensemble du standard. Les valeurs numériques utilisent toujours des unités humaines naturelles (jamais de centimes).

| Type       | Syntaxe canonique                         | Règles strictes                                                                                         |
| ---------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `TEXT`     | Chaîne UTF-8 (mono- ou multi-lignes)      | Zéros en tête préservés sur identifiants et codes (`code_commune_insee`, numéro SNE) ; `\n` pour listes |
| `INTEGER`  | Entier signé sans espace ni zéro en tête  | `^(0\|-?[1-9]\d*)$`                                                                                     |
| `REAL`     | Décimal signé avec point décimal (`.`)    | Unités naturelles (`*_en_euros` : **2 décimales significatives maximum**), jamais centimes              |
| `DATE`     | Date civile ISO (`YYYY-MM-DD`)            | Suffixe `*_le` ; jamais d’heure ni de fuseau                                                            |
| `DATETIME` | Instant ISO local (`YYYY-MM-DDTHH:MM:SS`) | Préfixe `date_heure_*` ; fuseau IANA dans `core.meta.json` ; repli `YYYY-MM-DD`                         |
| `BOOL`     | `true` / `false` (ou `1` / `0`)           | Préfixe `est_*` ; `true`/`false` recommandé, `1`/`0` accepté sans erreur                                |

### Grammaire filaire

| Élément                   | Syntaxe valide                                                                                                   | Syntaxe interdite (`ERROR`)                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `REAL` (`*_en_euros`)     | `0`, `345.75`, `-620.00`                                                                                         | `345,75`, `345.755`, `345.7500`, `-0`, `-0.00`, `1 200`, `1e5`, `+1`, `.50`, `100.`, `00.50`, `€`, `NaN` |
| `BOOL`                    | `true`, `false`, `1`, `0`, cellule vide                                                                          | `TRUE`, `FALSE`, `oui`, `non`, `yes`, `no`, `2`                                                          |
| Clés `id_*`               | Identifiant ERP stable ou clé composite déterministe (**sensible à la casse**), sans espace en bord              | Espaces en bord, numéro de ligne volatile (`ROW_NUMBER()`, `ROWNUM`), `\t`/`\r`/`\n` interne             |
| Codes normalisés          | `code_commune_insee` (5 car. du COG actif + 3 PLM, `2A`/`2B` maj.), `mois_concerne` (`^\d{4}-(0[1-9]\|1[0-2])$`) | Zéros en tête tronqués (`1053`), ancien COG non migré, code inconnu, espaces en bord                     |
| Listes structurées (`\n`) | 1 valeur non vide, trimmée et unique par ligne dans une cellule guillemetée RFC 4180                             | Espaces en bord, lignes vides, doublons, délimiteurs artisanaux (`\|`, `;`), tableaux JSON (`[...]`)     |

- **Sensibilité à la casse des clés `id_*`** : toute comparaison de clé primaire ou étrangère est **exacte et sensible à la casse**. Sous un SGBD insensible à la casse par défaut (ex. SQL Server en collation `CI_AS`), harmoniser la casse dès la requête d’extraction afin d’éviter toute rupture de jointure côté consommateur.

### Propreté des cellules et sentinelles

Une absence s’écrit toujours par une cellule vide. Toute sentinelle (`null`, `n/a`, `#n/a`, `na`, `-`, `aucun`) et tout espace en début/fin de valeur sont rejetés en `ERROR` hors textes libres (normalisés automatiquement par `otto build`) :

| Classe de colonnes                                                                                                                                                                           | Sentinelles (`null`, `n/a`, `#n/a`, `na`, `-`, `aucun`) |                           Espaces début/fin ou `\t`/`\r`/`\n`                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-----------------------------------------------------: | :-------------------------------------------------------------------------------------: |
| **Structurées** (identifiants, codes, dates, nombres, booléens, énumérations, listes d’IDs / emails / téléphones)                                                                            |                         `ERROR`                         | `ERROR` (espaces en bord, cellule d’espaces seuls ou `\t`/`\r`/`\n` hors `\n` de liste) |
| **Libellés courts** (`entree`, `batiment`, `residence`, `adresse_voie`, `gestion_hierarchie`, `service_en_charge_hierarchie`, `nom_*`, `noms_*`, `libelle_ecriture`, 8 référentiels ouverts) |                         `ERROR`                         |                  `ERROR` (espaces en bord ou cellule d’espaces seuls)                   |
| **Textes libres** (`message_initial`, `libelle_prestation`, `motifs_refus_candidat`)                                                                                                         |                  Autorisé (texte brut)                  |                            Cellule d’espaces seuls = `null`                             |

## Dates et horodatages

Toutes les dates civiles et tous les horodatages sont exprimés dans le fuseau horaire local de l’organisme, déclaré une seule fois dans [`core.meta.json`](/core-data-hlm/modele/#coremetajson) :

- **`DATE`** : date civile `YYYY-MM-DD`, suffixée `*_le`. Chaque colonne est classée soit **fait observé** (`<= date_ref`), soit **prévisionnel / rendez-vous / échéance** (futur autorisé) — voir le [classement complet](/core-data-hlm/modele/#classement-des-colonnes-date).
- **`DATETIME`** : heure locale sans décalage (`YYYY-MM-DDTHH:MM:SS`), préfixée `date_heure_*`. Le repli `YYYY-MM-DD` est accepté si l’ERP ne conserve pas l’heure.
- **Comparaisons mixtes et changement d’heure (DST)** :
  - Si l’une des deux valeurs comparées n’a pas d’heure, comparer sur la date civile (`SUBSTR(..., 1, 10)`).
  - Si les deux portent l’heure, comparer les instants complets en tolérant un recul jusqu’à 60 minutes lors de la fenêtre de bascule vers l’heure d’hiver du `fuseau_horaire_iana` déclaré (`WARNING` si un horaire inexistant apparaît au passage à l’heure d’été).

## Listes multi-valeurs

Tout délimiteur artisanal (`|`, `;`) et tout encodage JSON imbriqué (`[...]`, `{...}`) sont **INTERDITS**. Une seule représentation standard couvre tous les besoins : le **texte multi-lignes (`TEXT`, séparateur `\n`)** dans une cellule guillemetée RFC 4180 (`1 ligne = 1 élément` ; absence = cellule vide).

- **Listes textuelles** (`candidatures.motifs_refus_candidat`) : 1 ligne = 1 motif (remplacer tout saut de ligne interne à un élément par un espace).
- **Listes structurées** (`baux.ids_lots_annexes`, `baux.noms_titulaires`, `baux.emails_titulaires`, `baux.telephones_titulaires`, `candidatures.noms_candidats`, `candidatures.emails_candidats`, `candidatures.telephones_candidats`) : 1 élément non vide, trimmé et unique par ligne, sans ligne blanche ni doublon (`ERROR` sinon).
  - **Noms** (`noms_titulaires`, `noms_candidats`) : ligne 1 = titulaire ou demandeur principal, lignes suivantes = cotitulaires ou co-demandeurs (sentinelle → `ERROR`).
  - **Contacts (zéro fausse coordonnée)** : `emails_titulaires` / `emails_candidats` strictement en **minuscules** et syntaxiquement valides (`ERROR` sinon) ; `telephones_titulaires` / `telephones_candidats` strictement au format **E.164** valide (`ERROR` sinon ; `otto build` normalise FR/DROM/international et purge les faux contacts).

## Énumérations, référentiels ouverts, hiérarchies et casse

Le standard n’impose d’énumérations fermées que là où une logique applicative ou réglementaire en dépend. Toutes les autres nomenclatures restent à la main du bailleur :

- **Énumérations fermées (5)** — minuscules sans accent (`a`..`g` pour `classe_dpe`), valeurs strictement contrôlées contre `version_standard` :
  - **Closes sur `v1.x` (3)** : `patrimoine.statut_patrimonial`, `patrimoine.classe_dpe`, `candidatures.decision_caleol`.
  - **Extensibles sur `v1.x` (2)** (pourvues d’une valeur `autre`) : `patrimoine.nature_du_lot`, `prestations_travaux.contexte_intervention`.
- **Référentiels ouverts maîtrisés par le bailleur (8)** — `patrimoine.accessibilite` (ex. `non_accessible`, `accessible`, `adaptable`, `adapte`), `patrimoine.mode_financement` (ex. `plai`, `plus`, `pls`), `baux.type_titulaire` (ex. `personne_physique`), `baux.motif_fin_bail` (ex. `conge_locataire`), `ecritures_locataires.categorie_ecriture` (`solde_initial` seul jeton normatif réservé), `reclamations.canal_entree` (ex. `telephone`, `portail_locataire`), `candidatures.contingent_reservataire` (ex. `action_logement`, `prefecture`), `prestations_travaux.unite` (ex. `u`, `m2`, `ml`, `h`, `forfait`) : jetons canoniques en **`snake_case` minuscules ASCII sans accent** (`^[a-z0-9]+(?:_[a-z0-9]+)*$`, `ERROR` sinon), zéro code ERP opaque (`otto build` normalise automatiquement les libellés bruts).
- **Hiérarchies (`*_hierarchie`)** — du plus général au plus précis séparé par `' > '` ; chaque segment en **`snake_case` minuscules ASCII sans accent** (`^[a-z0-9]+(?:_[a-z0-9]+)*$`, `ERROR` sinon) ; omettre les niveaux absents (`a > > b` → `ERROR`). `otto build` normalise automatiquement les libellés bruts (casse, accents, espaces, ponctuation et segments vides).
- **Casse** — préservée sur les noms propres, adresses, résidences, bâtiments, entrées, communes, libellés d’écriture et textes libres ; minuscules canoniques (et `snake_case` ASCII sans accent) sur les en-têtes, emails, booléens, 5 énumérations fermées, 8 référentiels ouverts et hiérarchies `*_hierarchie`.

## Données personnelles et anonymisation

Toutes les colonnes directement identifiantes (**PII**) sont `Optionnel` : `patrimoine.adresse_voie`, `baux.noms_titulaires`, `baux.emails_titulaires`, `baux.telephones_titulaires`, `candidatures.numero_demande_sne`, `candidatures.noms_candidats`, `candidatures.emails_candidats` et `candidatures.telephones_candidats`. Les omettre ou les laisser vides (ou exécuter `otto build --no-pii`, vérifiable par `otto audit --no-pii`) produit un export pseudonymisé 100 % conforme.

Pour une anonymisation poussée (audit externe, entraînement IA), purger également les textes libres (`reclamations.message_initial`, `prestations_travaux.libelle_prestation`, `candidatures.motifs_refus_candidat`) et le quasi-identifiant `patrimoine.id_rpls`.

## Extensions

### Colonnes libres (`extra_*`)

- **Schéma normatif pur** : zéro alias, zéro colonne dérivée ou dupliquée hors préfixe `extra_`.
- **Aucune donnée personnelle (PII)** : une colonne `extra_*` **ne doit jamais contenir de PII** — elle est conservée par `otto build --no-pii`, transmise aux bases IA, et listée nominalement dans le bilan RGPD de `otto audit` pour revue par le DPO.
- **Préfixe `extra_` obligatoire** : toute colonne libre dans un fichier `core.*.csv` **DOIT** respecter `^extra_[a-z][a-z0-9_]*$`. Un validateur ne contrôle que ce motif et la validité RFC 4180, sans inférence bloquante de type depuis le nom. Il est recommandé d’utiliser les mêmes conventions de nommage (`extra_est_*`, `extra_*_en_euros`, `extra_*_en_m2`, `extra_*_en_pourcent`, `extra_*_le`, `extra_date_heure_*`, `extra_ids_*`, `extra_*_hierarchie`) ; `otto build` applique automatiquement la normalisation correspondante à cette grammaire (plus trim, sentinelles → vide et compaction des espaces sur toutes les `extra_*`).
- **Doublon interdit** : `extra_` suivi du nom d’une colonne normative du même fichier est une `ERROR` (ex. `extra_est_avec_ascenseur`, `extra_accessibilite`). L’alias `extra_est_pmr` est également une `ERROR` : le niveau d’accessibilité s’écrit dans `accessibilite`.

### Fichiers complémentaires hors socle

Un bailleur peut joindre à l’export des fichiers CSV métier complémentaires (ex. `sinistres.csv`, `plans_apurement.csv`, `equipements.csv`, `enquetes_sls.csv`) afin d’enrichir l’analyse ou les agents IA sans modifier le socle :

- **Nommage** : jamais de préfixe `core.` (réservé aux 8 fichiers normatifs, sinon `ERROR`) ; nom de fichier et colonnes en français `snake_case` sans accent.
- **Format filaire** : identique au socle — CSV RFC 4180, UTF-8 sans BOM, délimiteur virgule `,`, `LF`, cellule vide pour `null`, dates ISO `YYYY-MM-DD`, montants décimaux `.` en unités naturelles.
- **Clés de jointure** : reprendre à l’identique les clés primaires et clés de regroupement du standard (`id_lot`, `id_bail`, `id_client`, `batiment`, `residence`, `id_reclamation`, `id_prestation`, `id_commande`, `id_candidature`) avec la même casse exacte.
- **Grammaire des noms** : réutiliser les préfixes et suffixes du standard (`est_*` pour les booléens, `*_le` pour les `DATE`, `date_heure_*` pour les `DATETIME`, `*_en_euros`, `*_en_m2`, `ids_*`, `*_hierarchie`) afin qu’un humain ou un LLM comprenne chaque colonne sans dictionnaire.
