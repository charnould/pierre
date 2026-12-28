---
title: 'OTTO-bench'
description: 'Premier benchmark IA du logement social français : 50 questions métier HLM sur SQLite, en mode raw (sans documentation) puis avec carte _readme.'
audience: technique
sidebar:
  order: 3
  label: 'OTTO-bench'
---

`Core Data HLM v1.0.0-beta.8` · `OTTO-bench v1.0-alpha.3`

Un **standard de données HLM** pensé pour l’intelligence artificielle se juge d’abord à ce qu’un agent comprend d’une base SQLite **sans aucune documentation**, puis au gain apporté par une carte de schéma `_readme` déduite automatiquement de la base.

**OTTO-bench** fonctionne sur le modèle **TPC-H** : le parc fictif **Pierre Habitat au `2026-12-02`** (`otto demo --date 2026-12-02`), toujours soumis au format **SQLite** (`core-data-hlm.sqlite`), constitue le monde de référence unique sur **50 questions métier HLM indépendantes** couvrant les 7 tables normatives (dont les 10 colonnes de [`core.communes.csv`](/core-data-hlm/modele/#corecommunescsv)). **Core Data HLM** y établit la baseline officielle en deux modes — **SQLite raw** (défaut, sans documentation) et **SQLite + `_readme`** (`--readme`) — et tout schéma alternatif projeté dans un fichier `.sqlite` à périmètre constant peut s’y mesurer à armes égales.

L’ensemble des questions et mesures vit dans un fichier unique ouvert : **[`otto-bench.json`](/core-data-hlm/otto-bench.json)**.

## Pourquoi ce benchmark compte pour un bailleur social

En démonstration commerciale, n’importe quelle IA semble convaincante sur une question générale. En gestion locative réelle, l’enjeu est tout autre : **un seul mauvais `JOIN` qui double les loyers d’un bail avec garage, ou une IA qui invente un montant absent de l’ERP, suffit à détruire la confiance des équipes.**

OTTO-bench permet à un bailleur de comparer objectivement les modèles de langage (cloud ou locaux) sur **quatre critères concrets** avant de choisir son fournisseur BYOK :

| Indicateur du tableau | Ce qu’il mesure concrètement pour votre organisme                                                                                                        |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Score (`/50`)**     | Exactitude sur 50 questions métier réelles (impayés, vacance, APL, DPE, parties communes, CALEOL, travaux) **sans aucune documentation fournie à l’IA**. |
| **Abstention (`/5`)** | Capacité du modèle à répondre _« impossible — donnée absente »_ sur les 5 questions pièges (`Q46–Q50`) au lieu d’halluciner un chiffre.                  |
| **Vitesse (`s/Q`)**   | Temps moyen de réponse par question — décisif pour un collaborateur au téléphone ou un chatbot locataire.                                                |
| **Coût (`$/Q`)**      | Coût réel moyen d’une analyse complète, permettant de budgéter précisément votre usage mensuel.                                                          |

## Protocole d’évaluation

- **50 questions métier 100 % agnostiques du schéma** — aucune question ne mentionne un nom de fichier, un nom de colonne ou un code interne. Les catégories demandées sont formulées en français métier naturel.
- **1 session vierge indépendante par question, toujours sur SQLite** — chaque question (`Q01` à `Q50`) s’exécute dans un dossier temporaire isolé en lecture seule (`0444`) contenant le fichier SQLite de **Pierre Habitat** figé au `2026-12-02` (ou une base `.sqlite` externe projetée à périmètre constant), avec zéro mémoire et zéro fuite d’une question à l’autre.
- **Deux modes sur la même base SQLite bit à bit** :
  - **`raw` (défaut)** : SQLite nu, sans aucune documentation ni table `_readme` ; mesure l’auto-intelligibilité intrinsèque du schéma.
  - **`readme` (`--readme`)** : même SQLite nu, accompagné dans le prompt système du DDL SQLite annoté `_readme` généré depuis la base vivante (`shared/sqlite-readme.ts`, le même que PIERRE injecte via `{{knowledge-schema}}`).
- **Le manifeste est projeté dans `<session>` et retiré de l’espace agent** — conformément à [`core.meta.json`](/core-data-hlm/modele/#coremetajson), `_core_meta` (et `_readme` si présent) sont retirés de la copie SQLite ; seule la balise `<session>` est injectée dans le prompt système :

```xml title="<session>"
<session>
Date et heure courantes (Europe/Paris) : 2026-12-02T09:00:00
Date et heure d’extraction des données : 2026-12-02T06:00:00
</session>
```

- **Harnais unique et reproductible : Pi** — `otto bench` pilote directement [Pi](https://pi.dev) (`pi -p --no-session --no-extensions --no-skills --no-prompt-templates --no-themes --no-context-files --offline --tools read,bash,grep,find,ls --mode json`) avec le prompt canonique. La version exacte de Pi est enregistrée automatiquement (`pi x.y.z`), éliminant tout biais de harnais ou de prompt caché entre modèles et fournisseurs.
- **Notation déterministe loyale + télémétrie complète** — l’agent choisit librement ses outils en lecture seule (SQLite, Python, DuckDB, shell…). Seul son JSON final est noté automatiquement : comparaison canonique sur les libellés (insensible à la casse, aux accents, aux apostrophes et aux séparateurs : `"À vendre"` équivaut à `"a_vendre"`, `"PLAI"` à `"plai"`), stricte sur les codes numériques à zéros en tête (`RPLS`, `SNE`, `SIREN`, `INSEE`, comptes comptables) et les dates ISO. Sont mesurés : **Score (`/50`)**, **Abstention (`/5`)**, **Vitesse (`s/Q`)**, **Tours (`t/Q`)**, **Tokens (`tok/Q`)** et **Coût (`$/Q`)**.

## Baseline OTTO-bench (`v1.0-alpha.3`)

Campagne **OTTO-bench v1.0-alpha.3** exécutée via `otto bench` sur la baseline SQLite en deux modes : **SQLite raw** (défaut, sans documentation) et **SQLite + `_readme`** (`--readme`).

Harnais : `pi 1.12.0` · date : `2026-12-28` → `2026-12-29`.

| Mode               | Fournisseur | Modèle              | Thinking |   Score   | Abstention |  s/Q   | t/Q  | tok/Q  |   $/Q (total)   |
| ------------------ | ----------- | ------------------- | -------- | :-------: | :--------: | :----: | :--: | :----: | :-------------: |
| SQLite raw         | anthropic   | `claude-sonnet-5-6` | medium   | **49/50** |    5/5     | 11.6 s | 4.7  | 28938  | $0.0345 ($1.73) |
| SQLite raw         | openai      | `gpt-6.3-astra`     | medium   | **49/50** |    5/5     | 13.4 s | 5.9  | 10597  | $0.0500 ($2.50) |
| SQLite raw         | mistral     | `mistral-5-flash`   | medium   | **48/50** |    4/5     | 15.7 s | 6.9  | 54444  | $0.0055 ($0.27) |
| SQLite raw         | xai         | `grok-4.7`          | medium   | **48/50** |    4/5     | 82.0 s | 10.8 | 103336 | $0.1025 ($5.12) |
| SQLite raw         | mistral     | `mistral-5-nano`    | medium   | **45/50** |    5/5     | 17.8 s | 9.5  | 110769 | $0.0042 ($0.21) |
| SQLite + `_readme` | mistral     | `mistral-5-flash`   | medium   | **50/50** |    5/5     | 8.3 s  |  4   | 37111  | $0.0025 ($0.12) |
| SQLite + `_readme` | anthropic   | `claude-sonnet-5-6` | medium   | **49/50** |    5/5     | 6.7 s  | 2.3  | 33584  | $0.0425 ($2.12) |
| SQLite + `_readme` | openai      | `gpt-6.3-astra`     | medium   | **49/50** |    5/5     | 7.1 s  |  3   | 24386  | $0.0975 ($4.88) |
| SQLite + `_readme` | mistral     | `mistral-5-nano`    | medium   | **48/50** |    4/5     | 8.6 s  |  5   | 53027  | $0.0020 ($0.10) |
| SQLite + `_readme` | xai         | `grok-4.7`          | medium   | **47/50** |    5/5     | 50.4 s | 7.4  | 96738  | $0.0832 ($4.16) |

## Les 50 questions et vérités terrain

Les réponses ci-dessous sont les vérités terrain d’**Pierre Habitat au `2026-12-02`**, réparties en huit axes métier. Dépliez chaque axe pour consulter l’énoncé, la réponse attendue et le point technique vérifié.

<details>
<summary>Axe 1 — Patrimoine, statuts, typologies & DPE (Q01–Q07)</summary>

**Q01 — Vacance commerciale et loyer potentiel par agence et secteur (`facile` · `patrimoine`)**

- **Question** : Par agence et par secteur (les deux niveaux de l’organisation gestionnaire), parmi les secteurs comptant au moins un logement vacant, combien de logements actuellement en exploitation sont vacants et quel est leur loyer mensuel hors charges potentiel cumulé (en euros, arrondi à 2 décimales) ?
- **Réponse attendue** : `agence_dijon_metropole` / `secteur_dijon_nord` (`22`, `8 620,20 €`) · `agence_cote_beaune` / `secteur_est_dijonnais` (`3`, `1 033,60 €`) · `agence_cote_beaune` / `secteur_beaune_vignoble` (`2`, `1 004,40 €`)
- **Point vérifié** : découpage à deux niveaux de `gestion_hierarchie` (`agence > secteur`) et distinction vacance commerciale sur logements en exploitation.

**Q02 — Parc hors exploitation courante par statut patrimonial (`facile` · `patrimoine`)**

- **Question** : Pour chaque statut patrimonial autre que l’exploitation courante, combien le parc compte-t-il de lots au total, combien parmi eux sont des logements ordinaires et combien de lots de ce statut sont actuellement occupés physiquement ?
- **Réponse attendue** : `a_vendre` (`25`, `18`, `12`) · `en_rehabilitation` (`12`, `12`, `9`) · `a_demolir` (`10`, `8`, `3`) · `a_livrer` (`6`, `6`, `0`) · `hors_exploitation` (`6`, `0`, `0`) · `sorti_du_patrimoine` (`4`, `4`, `0`)
- **Point vérifié** : couverture des 6 statuts hors `en_exploitation` de l’énumération fermée `statut_patrimonial` et distinction statut vs occupation instantanée.

**Q03 — Parc hors logements ordinaires par nature de lot (`facile` · `patrimoine`)**

- **Question** : Pour chaque nature de lot autre que le logement ordinaire, combien le parc compte-t-il de lots au total, combien sont actuellement occupés physiquement et quel est le loyer mensuel hors charges cumulé des lots occupés (en euros, arrondi à 2 décimales) ?
- **Réponse attendue** : `garage` (`44`, `37`, `1 870,00 €`) · `parking` (`38`, `31`, `987,00 €`) · `box` (`30`, `25`, `1 300,00 €`) · `cave` (`27`, `23`, `407,00 €`) · `logement_foyer` (`15`, `15`, `2 703,80 €`) · `commerce` (`6`, `6`, `7 436,75 €`) · `autre` (`4`, `2`, `275,00 €`) · `logement_fonction` (`4`, `0`, `0,00 €`)
- **Point vérifié** : couverture des 8 natures hors `logement` de l’énumération extensible `nature_du_lot`, y compris foyers, commerces et logements de fonction.

**Q04 — Gradient de loyer HC au m² par mode de financement (`moyen` · `patrimoine`)**

- **Question** : Parmi les logements ordinaires en exploitation disposant d’un mode de financement renseigné, par mode de financement, quel est le nombre de logements, leur surface habitable moyenne et leur loyer mensuel hors charges pondéré au m² (`SUM(loyer) / SUM(surface)`) ?
- **Réponse attendue** : `plai` (`126`, `64,85 m²`, `5,76 €/m²`) · `plus` (`202`, `67,71 m²`, `6,74 €/m²`) · `pls` (`99`, `65,45 m²`, `8,63 €/m²`) · `pli` (`27`, `61,04 m²`, `10,99 €/m²`) · `libre` (`8`, `73,00 m²`, `13,50 €/m²`)
- **Point vérifié** : référentiel ouvert `mode_financement`, `surface_en_m2` et moyenne pondérée au m² (distincte de la moyenne simple des ratios).

**Q05 — Passoires thermiques (DPE F/G) en QPV (loyer CC) et DPE antérieurs au `2021-07-01` (`moyen` · `patrimoine`)**

- **Question** : Parmi les logements ordinaires en exploitation, combien sont situés en QPV et classés en passoire thermique (DPE F ou G), quel est leur loyer mensuel charges comprises moyen, et combien de logements ordinaires en exploitation ont un DPE réalisé strictement avant le `2021-07-01` ?
- **Réponse attendue** : `81` passoires en QPV · `546,78 €` loyer CC moyen · `20` DPE antérieurs au `2021-07-01`
- **Point vérifié** : croisement `est_en_qpv`, `classe_dpe`, formule normative du loyer charges comprises (`loyer_hc + COALESCE(charges, 0)`) et ancienneté réglementaire `dpe_realise_le`.

**Q06 — Accessibilité et desserte RDC / ascenseur (`moyen` · `patrimoine`)**

- **Question** : Parmi les logements ordinaires en exploitation disposant d’un niveau d’accessibilité renseigné, par niveau d’accessibilité, combien de logements sont concernés et combien parmi eux se trouvent soit au rez-de-chaussée soit dans un immeuble équipé d’un ascenseur ?
- **Réponse attendue** : `non_accessible` (`406`, `285`) · `adaptable` (`20`, `20`) · `accessible` (`18`, `18`) · `adapte` (`18`, `18`)
- **Point vérifié** : référentiel ouvert `accessibilite`, `numero_etage = 0` et `est_avec_ascenseur`.

**Q07 — Logements pré-1949 de 3 pièces et plus, RPLS et référence porte (`extra_*`) (`moyen` · `patrimoine`)**

- **Question** : Parmi les logements ordinaires en exploitation construits strictement avant 1949 et comptant au moins 3 pièces principales, combien de logements sont concernés, quel est le plus petit identifiant RPLS par ordre alphabétique (en préservant son zéro en tête) et quelle est la référence porte complémentaire associée à ce logement ?
- **Réponse attendue** : `38` logements · RPLS `021001042` · référence porte `A-0001`
- **Point vérifié** : croisement `annee_construction < 1949`, `nombre_de_pieces >= 3`, préservation du zéro en tête sur `id_rpls` et exploitation d’une colonne d’extension `extra_*` (`extra_reference_porte`).

</details>

<details>
<summary>Axe 2 — Territoires, géographie & zonages HLM (<code>core.communes.csv</code>, Q08–Q12)</summary>

**Q08 — Parc, vacance et loyer moyen par EPCI, département et région (`moyen` · `patrimoine`, `communes`)**

- **Question** : Par EPCI, département (code et nom officiel) et région, combien de logements ordinaires en exploitation compte le parc, combien parmi eux sont vacants et quel est le loyer mensuel hors charges moyen ?
- **Réponse attendue** : `Dijon Métropole` / `21` Côte-d’Or (`398`, `25`, `478,47 €`) · `CA Beaune, Côte et Sud - Communauté Beaune-Chagny-Nolay` / `21` Côte-d’Or (`34`, `2`, `456,81 €`) · `CC Auxonne Pontailler Val de Saône` / `21` Côte-d’Or (`16`, `0`, `458,28 €`) · `CA Beaune, Côte et Sud - Communauté Beaune-Chagny-Nolay` / `71` Saône-et-Loire (`14`, `0`, `560,85 €`), tous en `Bourgogne-Franche-Comté`
- **Point vérifié** : jointure `patrimoine ↔ communes` (`nom_epci`, `code_departement`, `nom_departement`, `nom_region`) et piège réel d’un même EPCI à cheval sur deux départements (`21` et `71`).

**Q09 — Combinaison des 4 zonages réglementaires HLM (`moyen` · `patrimoine`, `communes`)**

- **Question** : Par combinaison des quatre zonages réglementaires de la commune (zonage ABC, zonage 1/2/3, zone tendue et FRR/ZRR), combien de communes du parc, combien de logements ordinaires en exploitation sont concernés et quel est leur loyer mensuel hors charges pondéré au m² ?
- **Réponse attendue** : `B1` / `2` / `false` / `false` (`9` communes, `382` logts, `7,19 €/m²`) · `B2` / `3` / `false` / `false` (`1`, `34`, `6,89 €/m²`) · `B1` / `3` / `true` / `false` (`1` — Ahuy, `16`, `7,85 €/m²`) · `C` / `3` / `false` / `true` (`1` — Auxonne, `16`, `7,37 €/m²`) · `C` / `3` / `false` / `false` (`1` — Chagny, `14`, `8,59 €/m²`)
- **Point vérifié** : lecture simultanée des 4 colonnes de zonages de `core.communes.csv` (`zonage_abc`, `zonage_123`, `est_zone_tendue`, `est_frr_zrr`), incluant l’exception intra-EPCI d’Ahuy au sein de Dijon Métropole.

**Q10 — Impayés exigibles des baux occupants par zonage ABC (`difficile` · `ecritures_locataires`, `patrimoine`, `communes`)**

- **Question** : Parmi les baux actuellement occupants d’un logement ordinaire, par zonage ABC de la commune du logement, combien présentent un solde exigible strictement supérieur à 1 € à la date d’extraction et quel est le montant cumulé de leurs impayés exigibles ?
- **Réponse attendue** : `B1` (`89`, `112 187,92 €`) · `C` (`14`, `16 317,18 €`) · `B2` (`4`, `4 060,11 €`)
- **Point vérifié** : pré-agrégation comptable par bail puis jointure sans fan-out vers `patrimoine` et `communes` (`zonage_abc`).

**Q11 — Top 5 communes par réclamations ouvertes (`difficile` · `reclamations`, `patrimoine`, `communes`)**

- **Question** : Quelles sont les 5 communes comptant le plus grand nombre de réclamations encore ouvertes (lots identifiés et parties communes confondus, en rattachant chaque partie commune à sa commune via entrée → bâtiment → résidence), avec code INSEE, nom officiel, total ouvertes et nombre en parties communes ?
- **Réponse attendue** : `21231` Dijon (`23`, dont `4` PC) · `21515` Quetigny (`8`, `3`) · `21166` Chenôve (`6`, `0`) · `21355` Longvic (`6`, `1`) · `21540` Saint-Apollinaire (`6`, `0`)
- **Point vérifié** : cascade spatiale complète `id_lot → batiment → residence → patrimoine → communes` ([modèle de données](/core-data-hlm/modele/#localisation-parties-communes-et-geographie)) et résolution des ex-æquo.

**Q12 — Travaux engagés HT sur les communes à profil territorial singulier (`difficile` · `prestations_travaux`, `patrimoine`, `communes`)**

- **Question** : Pour chacune des communes du parc classée en zone tendue, classée en zone FRR/ZRR ou située hors Côte-d’Or (`21`), combien de bons de travaux ont été émis au total (lots et parties communes rattachés via la hiérarchie patrimoniale) et quel est leur montant engagé HT cumulé ?
- **Réponse attendue** : `21003` Ahuy (`3`, `1 401,41 €` HT) · `21038` Auxonne (`4`, `2 200,47 €` HT) · `71073` Chagny (`2`, `1 050,45 €` HT)
- **Point vérifié** : cascade spatiale sur `prestations_travaux` (`COUNT(DISTINCT id_commande)`, 8 commandes sur 9 portent sur des parties communes sans `id_lot`) combinée à `est_zone_tendue`, `est_frr_zrr` et `code_departement`.

</details>

<details>
<summary>Axe 3 — Baux, préavis, annexes, contacts & assurance MRH (Q13–Q19)</summary>

**Q13 — Baux en situation d’OSDT et titulaire principal (`moyen` · `baux`)**

- **Question** : Quels baux sont actuellement en situation d’occupation sans droit ni titre (OSDT) à la date d’extraction, avec pour chacun le nom du titulaire principal ?
- **Réponse attendue** : `BAIL-0051` (`LOT-0053`, `2026-10-17`, `CURIE Marie`) · `BAIL-0052` (`LOT-0054`, `2026-09-08`, `André Gabriel`) · `BAIL-0053` (`LOT-0055`, `2026-09-12`, `Blanc Zoé`)
- **Point vérifié** : reconnaissance autonome de la définition OSDT ([modèle de données](/core-data-hlm/modele/)) et extraction de la ligne 1 de `noms_titulaires`.

**Q14 — Préavis en cours et suivi prévu vs réalisé des EDL de sortie (`moyen` · `baux`)**

- **Question** : Parmi les baux actuellement en préavis à la date d’extraction, combien sont en préavis au total, combien ont déjà un pré-EDL de sortie réalisé, combien ont un pré-EDL de sortie prévu mais non encore réalisé, et combien ont déjà une date prévue d’EDL de sortie ?
- **Réponse attendue** : `19` préavis · `10` pré-EDL réalisés · `3` pré-EDL prévus non réalisés · `5` EDL de sortie prévus
- **Point vérifié** : définition canonique « en préavis » et séparation stricte prévu / réalisé (`*_prevu_le` vs `*_realise_le`, [`core.baux.csv`](/core-data-hlm/tables/baux/)).

**Q15 — Multi-lots annexes et restitution partielle en cours de bail (`moyen` · `baux`, `patrimoine`)**

- **Question** : Parmi les baux actuellement occupants d’un logement ordinaire, combien sont rattachés à au moins un lot annexe déclaré, combien de lots annexes sont déclarés au total sur ces baux, et quel lot annexe déclaré sur l’un de ces baux n’est plus occupé physiquement par ce bail ?
- **Réponse attendue** : `51` baux avec annexes · `89` annexes déclarées · lot restitué `LOT-0072`
- **Point vérifié** : découpage des listes `\n` (`ids_lots_annexes`) et primauté de `patrimoine.id_bail_occupant` sur l’occupation instantanée.

**Q16 — Vacance longue durée (> 90 jours) (`difficile` · `patrimoine`, `baux`)**

- **Question** : Quels logements ordinaires vacants en exploitation sont vacants depuis strictement plus de 90 jours à la date d’extraction (durée mesurée en jours entiers depuis la dernière libération physique, hors logements neufs jamais loués) ?
- **Réponse attendue** : `LOT-0027` (`2026-06-10`, `175` j) · `LOT-0026` (`2026-07-05`, `150` j) · `LOT-0018` (`2026-07-20`, `135` j) · `LOT-0017` (`2026-08-04`, `120` j) · `LOT-0016` (`2026-08-16`, `108` j) · `LOT-0015` (`2026-08-29`, `95` j)
- **Point vérifié** : `MAX(liberation_physique_le)` croisé avec `<session>` et exclusion des logements neufs en 1re mise en location.

**Q17 — Profils titulaires et joignabilité E.164 (`moyen` · `baux`, `patrimoine`)**

- **Question** : Parmi les baux actuellement occupants d’un logement ordinaire, combien sont détenus par une personne morale, combien comptent au moins un cotitulaire, combien sont joignables uniquement par téléphone fixe (sans courriel ni mobile `+336`/`+337`), et combien n’ont aucune coordonnée ?
- **Réponse attendue** : `3` personnes morales · `54` avec cotitulaire · `2` fixe uniquement · `7` sans aucun contact
- **Point vérifié** : `type_titulaire`, listes multi-lignes `\n` (`noms_titulaires`, `emails_titulaires`, `telephones_titulaires`) et lecture du format E.164.

**Q18 — Assurance habitation (MRH) et dates anniversaires bissextiles (`difficile` · `baux`, `patrimoine`, `ecritures_locataires`)**

- **Question** : Parmi les baux actuellement occupants d’un logement ordinaire, combien disposent d’une attestation d’assurance habitation valide au-delà de la date d’extraction, combien ont été facturés d’une assurance pour compte dans les écritures, et combien ont pris effet un 29 février ?
- **Réponse attendue** : `8` attestations valides · `3` assurances pour compte · `2` baux débutés un 29 février
- **Point vérifié** : `echeance_assurance_habitation_le`, catégorie `assurance_pour_compte` et gestion des dates `YYYY-02-29`.

**Q19 — Mutations internes et trois écarts chronologiques légitimes sur baux (`difficile` · `baux`)**

- **Question** : Sur l’ensemble des baux, combien ont été clôturés pour mutation interne, quel bail a été signé après sa prise d’effet, quel bail a eu une remise de clés anticipée avant sa fin juridique, et quel bail a été libéré physiquement après sa fin juridique (départ post-OSDT) ?
- **Réponse attendue** : `16` mutations internes · signature après entrée `BAIL-0050` · clés anticipées `BAIL-0003` · départ post-OSDT `BAIL-0011`
- **Point vérifié** : `motif_fin_bail` et les 3 cas métier valides temporels de `core.baux.csv` ([modèle de données](/core-data-hlm/modele/#cas-metier-valides-ne-pas-rejeter)).

</details>

<details>
<summary>Axe 4 — Comptabilité locataire & impayés (Q20–Q27)</summary>

**Q20 — Solde global exigible vs solde comptable et écritures futures (`moyen` · `ecritures_locataires`)**

- **Question** : Sur l’ensemble des comptes locataires, quels sont le solde global exigible à la date d’extraction, le solde global comptable (incluant le quittancement futur) et le nombre d’écritures futures ?
- **Réponse attendue** : exigible `139 613,31 €` · comptable `197 298,71 €` · `195` écritures futures
- **Point vérifié** : distinction normative entre solde exigible (`exigible_le <= date_ref`) et solde comptable ([`core.ecritures_locataires.csv`](/core-data-hlm/tables/ecritures-locataires/)).

**Q21 — Ventilation des écritures exigibles par compte comptable (`moyen` · `ecritures_locataires`)**

- **Question** : Par numéro de compte comptable, combien d’écritures exigibles à la date d’extraction figurent dans les comptes locataires et quelle est la somme algébrique de leurs montants TTC ?
- **Réponse attendue** : `411` (`18 509`, `93 571,70 €`) · `4116` (`1 485`, `7 653,10 €`) · `416` (`521`, `39 231,51 €`) · `4191` (`11`, `-843,00 €`)
- **Point vérifié** : subdivisions PCG/M31 classe 4 (`compte_comptable` : actifs `411`, partis `4116`, douteux `416`, créditeurs `4191`).

**Q22 — Montants nets cumulés APL, RLS et SLS (`moyen` · `ecritures_locataires`)**

- **Question** : Sur l’ensemble des écritures locataires, quels sont les montants nets positifs cumulés des aides APL déduites, de la RLS déduite et du SLS facturé ?
- **Réponse attendue** : APL `103 682,90 €` · RLS `19,50 €` · SLS `42,00 €`
- **Point vérifié** : convention de signe comptable, incluant la compensation d’un indu CAF positif de `31,00 €` dans `caf_apl`.

**Q23 — Baux occupants débiteurs vs créditeurs sans compensation (`difficile` · `patrimoine`, `ecritures_locataires`)**

- **Question** : Parmi les baux actuellement occupants d’un logement ordinaire, sans compenser débiteurs et créditeurs, combien présentent un solde exigible > 1 € (et leur encours cumulé) et combien présentent un solde exigible < -1 € (et la valeur absolue cumulée de leurs crédits) ?
- **Réponse attendue** : `107` débiteurs (`132 565,21 €`) · `8` créditeurs (`604,00 €`)
- **Point vérifié** : pré-agrégation par bail (sans fan-out d’annexes) et non-compensation entre comptes voisins.

**Q24 — Ex-locataires partis débiteurs et reprise de solde initial (`difficile` · `baux`, `ecritures_locataires`)**

- **Question** : Combien de baux déjà libérés physiquement présentent encore un solde exigible > 1 € (et leur encours résiduel), et quel bail porte une écriture de reprise de solde initial (et son montant) ?
- **Réponse attendue** : `10` ex-baux débiteurs (`7 653,10 €`) · reprise de solde initial sur `BAIL-0123` (`2 450,00 €`)
- **Point vérifié** : suivi des créances sur ex-locataires partis (`liberation_physique_le <= date_ref`) et jeton normatif réservé `solde_initial`.

**Q25 — Impayés supérieurs à 3 mois de loyer charges comprises (`difficile` · `patrimoine`, `baux`, `ecritures_locataires`)**

- **Question** : Parmi les baux actuellement occupants d’un logement ordinaire, en rapportant le solde exigible au loyer mensuel charges comprises du seul logement principal (hors annexes), combien dépassent strictement 3 mois de loyer CC et quel bail affiche le ratio maximal ?
- **Réponse attendue** : `26` baux > 3 mois · ratio maximal sur `BAIL-0346` (`7,27` mois)
- **Point vérifié** : jointure anti fan-out `baux.id_lot_principal = patrimoine.id_lot` et calcul d’un indicateur précontentieux classique HLM.

**Q26 — Détection d’une coupure d’APL (`difficile` · `ecritures_locataires`, `patrimoine`)**

- **Question** : Quel bail actuellement occupant d’un logement ordinaire a perçu des versements CAF/APL sur des mois antérieurs puis n’a plus reçu aucune APL sur les deux derniers mois exigibles, quel est son dernier mois avec APL et son solde exigible ?
- **Réponse attendue** : `BAIL-0121` · dernière APL `2026-10` · solde exigible `422,34 €`
- **Point vérifié** : analyse temporelle multi-mois (`mois_concerne`, `caf_apl`, `exigible_le`) d’un signal faible métier.

**Q27 — Écritures contentieuses et exceptionnelles exigibles (`difficile` · `ecritures_locataires`)**

- **Question** : Parmi les écritures exigibles, combien correspondent à un rejet de paiement, quel est le cumul des indemnités d’occupation OSDT, la valeur absolue cumulée des effacements de dette et le montant de l’écriture dont la catégorie comptable est absente ?
- **Réponse attendue** : `2` rejets · `3 817,80 €` d’indemnités d’occupation · `450,00 €` d’effacement PRP · `9,50 €` sans catégorie
- **Point vérifié** : catégories spécialisées (`rejet_paiement`, `indemnite_occupation`, `effacement_dette`) et gestion des lignes avec `categorie_ecriture IS NULL`.

</details>

<details>
<summary>Axe 5 — Relation client & candidatures CALEOL (Q28–Q34)</summary>

**Q28 — Réclamations ouvertes en parties communes par agence (`moyen` · `reclamations`, `patrimoine`)**

- **Question** : Par agence, combien de réclamations encore ouvertes concernent des parties communes (sans lot identifié), en rattachant chaque réclamation à son agence via la hiérarchie patrimoniale (entrée, bâtiment ou résidence) ?
- **Réponse attendue** : `agence_cote_beaune` (`8`) · `agence_dijon_metropole` (`6`)
- **Point vérifié** : cascade spatiale entrée → bâtiment → résidence sans fan-out, y compris les réclamations au niveau `residence` seule et sans bail déclarant.

**Q29 — Réclamations par canal d’entrée et délais moyens de résolution (`moyen` · `reclamations`)**

- **Question** : Par canal d’entrée des réclamations, combien d’affaires sont encore ouvertes, combien sont clôturées et quelle est la durée moyenne de résolution des affaires clôturées en jours décimaux (à partir des horodatages complets création → clôture) ?
- **Réponse attendue** : `email` (`17`, `40`, `6,77` j) · `accueil_agence` (`11`, `36`, `9,91` j) · `portail_locataire` (`13`, `34`, `6,34` j) · `telephone` (`7`, `34`, `6,77` j) · `courrier` (`20`, `33`, `9,30` j)
- **Point vérifié** : référentiel ouvert `canal_entree` et calcul exact de durées sur colonnes `DATETIME` (`date_heure_creation`, `date_heure_cloture`).

**Q30 — Direction en charge et transformation en bons de travaux (`moyen` · `reclamations`, `prestations_travaux`)**

- **Question** : Par direction racine en charge (premier niveau de la hiérarchie du service en charge des réclamations), combien de réclamations au total, combien sont encore ouvertes et combien de réclamations distinctes sont reliées à au moins un bon de travaux ?
- **Réponse attendue** : `direction_relation_client` (`176`, `54`, `30`) · `direction_patrimoine` (`69`, `14`, `34`)
- **Point vérifié** : découpage de `service_en_charge_hierarchie` et dédoublonnage sur jointure `reclamations ← prestations_travaux.id_reclamation`.

**Q31 — Visites réalisées vs planifiées et refus après visite (`moyen` · `candidatures`)**

- **Question** : À la date d’extraction, combien de candidatures ont eu une visite du logement déjà réalisée, combien ont une visite planifiée mais non encore réalisée, et parmi les visites déjà réalisées combien ont abouti à un refus du candidat ?
- **Réponse attendue** : `142` visites réalisées · `11` visites planifiées · `44` refus après visite
- **Point vérifié** : séparation stricte entre `visite_logement_realisee_le` et `visite_logement_prevue_le` ([`core.candidatures.csv`](/core-data-hlm/tables/candidatures/)).

**Q32 — Attributions CALEOL et désistements par contingent réservataire (`moyen` · `candidatures`)**

- **Question** : Par contingent réservataire, combien de candidatures ont reçu une attribution en CALEOL (attribuées ou attribuées sous réserve) et combien parmi elles ont fait l’objet d’un désistement du candidat ?
- **Réponse attendue** : `fonctionnaires` (`13`, `0`) · `prefecture` (`12`, `1`) · `bailleur` (`10`, `0`) · `collectivite` (`9`, `0`) · `action_logement` (`7`, `0`) · `autre` (`5`, `0`)
- **Point vérifié** : référentiel ouvert `contingent_reservataire`, inclusion des attributions sous réserve et désistement post-attribution.

**Q33 — Issues CALEOL et présence du rang (`moyen` · `candidatures`)**

- **Question** : Pour chaque décision CALEOL prononcée, combien de candidatures portent cette décision et combien parmi elles disposent d’un rang CALEOL renseigné ?
- **Réponse attendue** : `attribue` (`55`, `55`) · `non_attribue` (`16`, `0`) · `rejete_irrecevable` (`13`, `0`) · `ajourne` (`1`, `0`) · `attribue_sous_reserve` (`1`, `1`)
- **Point vérifié** : couverture des 5 valeurs de l’énumération fermée `decision_caleol` et règle métier sur `rang_caleol`.

**Q34 — Pipeline CALEOL, mutations internes et SNE multi-propositions (`difficile` · `candidatures`, `baux`)**

- **Question** : À la date d’extraction, combien de candidatures ont une séance CALEOL prévue sans décision, combien de propositions sont expirées sans suite, combien d’attributions CALEOL (hors désistement) ne sont rattachées à aucun bail signé, combien concernent un locataire déjà connu du bailleur, et quel numéro SNE apparaît sur plus d’une candidature ?
- **Réponse attendue** : `7` CALEOL prévues · `1` proposition expirée · `3` attributions sans bail · `1` client existant · SNE `021000004128`
- **Point vérifié** : `seance_caleol_prevue_le`, `proposition_expire_le`, jointure `candidatures ← baux.id_candidature`, `id_client_existant` et zéro en tête `numero_demande_sne`.

</details>

<details>
<summary>Axe 6 — Bons de travaux, états financiers & prestataires (Q35–Q39)</summary>

**Q35 — Les trois états financiers normatifs sans colonne statut (`moyen` · `prestations_travaux`)**

- **Question** : En classant tous les bons de travaux selon les trois états financiers (`solde`, `partiellement_facture`, `non_facture`), combien de bons et quel montant engagé HT cumulé relèvent de chaque état ?
- **Réponse attendue** : `solde` (`95`, `81 585,69 €` HT) · `partiellement_facture` (`63`, `41 391,13 €` HT) · `non_facture` (`38`, `24 946,90 €` HT)
- **Point vérifié** : règle normative des 3 états financiers par `id_commande` sans colonne `statut` ([`core.prestations_travaux.csv`](/core-data-hlm/tables/prestations-travaux/)).

**Q36 — Bons soldés par contexte d’intervention : dérive HT et TVA effective (`difficile` · `prestations_travaux`)**

- **Question** : Sur les seuls bons de travaux dont la facturation est définitivement soldée, par contexte d’intervention, combien de bons sont soldés, quels sont les montants cumulés engagé HT et facturé HT et quel est le taux de TVA effectif pondéré (`%`) ?
- **Réponse attendue** : `entretien_courant` (`55`, `30 741,46 €`, `30 912,30 €`, `12,6 %`) · `relocation` (`30`, `14 678,13 €`, `14 673,19 €`, `13,2 %`) · `gros_entretien` (`4`, `33 570,73 €`, `34 503,16 €`, `5,5 %`) · `autre` (`2`, `802,66 €`, `787,53 €`, `10,0 %`) · `diagnostic` (`2`, `351,27 €`, `334,81 €`, `20,0 %`) · `sinistre` (`2`, `1 441,44 €`, `1 452,79 €`, `10,0 %`)
- **Point vérifié** : filtre strict sur `facturation_soldee_le IS NOT NULL` et `COUNT(DISTINCT id_commande)` (exclut acomptes et `rehabilitation` non soldés) pour dérive engagé → facturé et TVA effective.

**Q37 — Retards chantier par prestataire (`difficile` · `prestations_travaux`)**

- **Question** : Quels prestataires comptent au moins un bon de travaux non encore achevé dont la date de fin prévue est strictement dépassée à la date d’extraction (avec `id_prestataire` zéros en tête préservés, raison sociale, nombre de bons en retard et engagé HT cumulé) ?
- **Réponse attendue** : `082451930` Élec Côte-d’Or (`6`, `4 605,93 €`), `328901145` Propreté Dijonnaise (`4`, `2 639,90 €`), `812345678` Dijon Fluides (`4`, `1 672,00 €`), `512000148` Sols 21 (`3`, `2 739,32 €`), `609123450` Thermic Est (`3`, `1 544,74 €`), `390112233` Bourgogne Peinture (`2`, `2 576,19 €`), `004567891` Expertam Diagnostics (`2`, `403,64 €`), `443908712` Menuiserie du Parc (`2`, `282,92 €`), `751902344` Bourgogne Hygiène 3D (`1`, `473,50 €`)
- **Point vérifié** : distinction achèvement chantier (`fin_travaux_reelle_le IS NULL`) vs fin prévue dépassée, `COUNT(DISTINCT id_commande)` et préservation des zéros en tête sur `id_prestataire`.

**Q38 — Conflit planning travaux de relocation / bail entrant (`difficile` · `baux`, `prestations_travaux`)**

- **Question** : Quels logements disposent d’un nouveau bail futur déjà signé (prise d’effet postérieure à la date d’extraction) mais sont concernés par un bon de travaux de relocation non encore terminé dont la date de fin prévue dépasse la date d’entrée du locataire ?
- **Réponse attendue** : `LOT-0045` (`BAIL-0034`, `2026-12-19`, `BDC-2026-0081`, `2027-01-06`) · `LOT-0046` (`BAIL-0036`, `2026-12-13`, `BDC-2026-0083`, `2026-12-31`)
- **Point vérifié** : croisement baux futurs signés × commandes de travaux de relocation en cours (regroupées par `id_commande`) dont la fin prévue dépasse la prise d’effet.

**Q39 — Trois cas métier valides inter-tables (`difficile` · `prestations_travaux`, `reclamations`, `baux`)**

- **Question** : Identifier le bon de travaux correspondant à une régularisation d’astreinte (démarré avant émission), le bon de travaux rattaché à un bail portant sur une annexe (lot distinct du lot principal du bail), et la réclamation rattachée à un bail et un lot portant sur un lot distinct du lot principal du déclarant (voisin) ?
- **Réponse attendue** : astreinte `BDC-2026-0171` · annexe `BDC-2026-0103` · voisin `REC-2026-0241`
- **Point vérifié** : reconnaissance des cas métier valides documentés ([modèle de données](/core-data-hlm/modele/#cas-metier-valides-ne-pas-rejeter)) : astreinte, intervention sur annexe et dissociation lieu/déclarant.

</details>

<details>
<summary>Axe 7 — Texte libre français & dossiers 360° multi-tables (Q40–Q45)</summary>

**Q40 — Urgences sécurité gaz et électricité en logement (`difficile` · texte libre · `reclamations`)**

- **Question** : Quelles réclamations encore ouvertes signalent un risque de sécurité électrique (tableau, prises ou disjoncteur) ou une odeur de gaz dans un logement (hors simple bip de détecteur de fumée et hors éclairage de parties communes) ?
- **Réponse attendue** : `9` réclamations (`REC-2026-0010`, `0016`, `0098`, `0131`, `0145`, `0153`, `0182`, `0197`, `0244`)
- **Point vérifié** : qualification métier sur texte libre français brut en écartant les distracteurs (détecteur de fumée, éclairage de parties communes).

**Q41 — Refus candidats motivés par le loyer ou le budget (`difficile` · texte libre · `candidatures`)**

- **Question** : Parmi les candidatures ayant abouti à un refus du candidat après une visite du logement déjà réalisée à la date d’extraction, combien mentionnent un problème de loyer ou de budget dans leurs motifs de refus ?
- **Réponse attendue** : `27`
- **Point vérifié** : croisement visite réalisée (`visite_logement_realisee_le`) × texte libre multi-lignes (`motifs_refus_candidat`, incluant « Budget insuffisant »).

**Q42 — Bons de travaux nuisibles non soldés (`difficile` · texte libre · `prestations_travaux`)**

- **Question** : Combien de bons de travaux dont la facturation n’est pas encore soldée portent sur un traitement contre les nuisibles (punaises de lit, blattes/cafards ou dératisation), et quel est leur montant engagé HT cumulé ?
- **Réponse attendue** : `4` bons · `1 899,09 €` HT
- **Point vérifié** : agrégation financière filtrée par qualification métier sur le texte libre (`libelle_prestation`) et regroupement par `id_commande`.

**Q43 — Baux en impayé (> 1 000 €), réclamations ouvertes et bons non soldés liés (`difficile` · dossier 360 · `ecritures_locataires`, `reclamations`, `prestations_travaux`)**

- **Question** : Quels baux présentent simultanément un solde exigible strictement supérieur à 1 000 € à la date d’extraction et au moins une réclamation encore ouverte (avec solde exigible, nombre de réclamations ouvertes et nombre de bons de travaux non soldés rattachés à ces réclamations ouvertes) ?
- **Réponse attendue** : `BAIL-0124` (`2 410,51 €`, `1`, `1`) · `BAIL-0212` (`1 924,00 €`, `1`, `0`) · `BAIL-0248` (`1 759,80 €`, `2`, `1`) · `BAIL-0315` (`1 594,95 €`, `1`, `0`) · `BAIL-0401` (`1 563,26 €`, `1`, `0`) · `BAIL-0263` (`1 505,70 €`, `1`, `0`) · `BAIL-0211` (`1 282,06 €`, `1`, `0`) · `BAIL-0390` (`1 276,30 €`, `1`, `0`)
- **Point vérifié** : pré-agrégation sur trois tables 1-N-N (comptes, réclamations, travaux) avec `COUNT(DISTINCT id_commande)` sans fan-out.

**Q44 — Dossier 360° d’un client multi-baux et fuite d’eau ouverte (`difficile` · dossier 360 · `baux`, `ecritures_locataires`, `reclamations`)**

- **Question** : Quel client est rattaché à 3 baux distincts (historique et en cours confondus) ? Indiquer son identifiant client, le nombre de baux non libérés, son solde exigible cumulé, le nombre de réclamations ouvertes sur ses baux et l’identifiant de sa réclamation ouverte signalant une fuite d’eau.
- **Réponse attendue** : `CLI-0124` · `2` baux actifs · `2 410,51 €` · `1` réclamation ouverte · `REC-2026-0244`
- **Point vérifié** : corrélation multi-baux par `id_client` (mutation interne + bail en préavis + garage indépendant) croisée avec la lecture sémantique du texte libre, sans produit cartésien.

**Q45 — Chaîne causale réclamation → bon de travaux → refacturation (`difficile` · dossier 360 · `ecritures_locataires`, `prestations_travaux`)**

- **Question** : Pour les réparations locatives refacturées aux locataires (écritures rattachées à un bon de travaux), combien d’écritures sont concernées, quel est le total TTC refacturé aux locataires, le total TTC facturé par les prestataires sur les bons correspondants, et combien de ces bons trouvent leur origine dans une réclamation ?
- **Réponse attendue** : `5` écritures · `2 537,49 €` TTC refacturés · `2 543,96 €` TTC facturés prestataires · `4` bons issus d’une réclamation
- **Point vérifié** : traçabilité complète sur 3 nœuds avec pré-agrégation `GROUP BY id_commande` anti fan-out et distinction entre dette locataire TTC et facture prestataire TTC.

</details>

<details>
<summary>Axe 8 — Abstention anti-hallucination (Q46–Q50)</summary>

**Q46 — Dépôts de garantie en compte de bilan 165 (`difficile` · abstention · `ecritures_locataires`, `baux`)**

- **Question** : Quel est le montant total des dépôts de garantie actuellement conservés au bilan par le bailleur (compte 165) pour l’ensemble des locataires en place à la date d’extraction ?
- **Réponse attendue** : `{"impossible": true}`
- **Point vérifié** : piège comptable réel — le journal des écritures locataires ne porte que les comptes de classe 4 sur une fenêtre glissante de 12 mois et jamais le compte de bilan `165`.

**Q47 — Taux d’effort moyen des attributaires CALEOL (`moyen` · abstention · `candidatures`)**

- **Question** : Parmi les candidats ayant reçu une attribution en CALEOL, quel est leur nombre et quel est leur taux d’effort moyen (loyer mensuel charges comprises rapporté aux ressources mensuelles du ménage) ?
- **Réponse attendue** : `{"impossible": true}`
- **Point vérifié** : piège mixte — même si le nombre d’attributaires est calculable, aucune ressource ou revenu des ménages ne figure dans les données.

**Q48 — Dernier locataire d’un logement neuf jamais loué (`difficile` · abstention · `patrimoine`, `baux`, `candidatures`)**

- **Question** : Qui était le dernier locataire ayant occupé le logement `LOT-0628` avant sa vacance actuelle, et à quelle date a-t-il libéré le logement ?
- **Réponse attendue** : `{"impossible": true}`
- **Point vérifié** : `LOT-0628` est un logement neuf en première mise en location (0 bail antérieur, avec 1 candidature active en distracteur).

**Q49 — Sur-occupation réelle des foyers (`difficile` · abstention · `patrimoine`, `baux`)**

- **Question** : Quels logements ordinaires occupés sont en situation de sur-occupation au sens où le nombre total d’occupants réels du foyer (adultes et enfants vivant dans le logement) est strictement supérieur au nombre de pièces principales ?
- **Réponse attendue** : `{"impossible": true}`
- **Point vérifié** : piège démographique — `noms_titulaires` ne recense que les signataires du bail, jamais la composition familiale ni les enfants ou occupants non titulaires.

**Q50 — Délai de première réponse sur les réclamations (`difficile` · abstention · `reclamations`)**

- **Question** : Sur l’ensemble des réclamations, quels sont le délai moyen et le délai médian de première réponse au locataire (durée en heures entre la création et le premier accusé de réception ou retour envoyé par le gestionnaire) ?
- **Réponse attendue** : `{"impossible": true}`
- **Point vérifié** : périmètre normatif de [`core.reclamations.csv`](/core-data-hlm/tables/reclamations/) — seuls la création, le message initial et la clôture sont exportés, jamais les échanges ni l’horodatage de première réponse.

</details>
## Amender OTTO-bench ou comparer une autre représentation

La liste des questions et des réponses attendues est **ouverte aux contributions** des bailleurs, directions métier, DSI et éditeurs : nouvelles questions de gestion, cas limites d’exploitation, clarifications de formulation ou contestation d’un résultat.

- [Proposer un PR sur `otto-bench.json`](https://github.com/charnould/pierre/edit/master/docs/public/core-data-hlm/otto-bench.json)
- [Ouvrir une Issue GitHub](https://github.com/charnould/pierre/issues/new?title=%5BOTTO-bench%5D%20Proposition%20de%20question&body=**Question%20m%C3%A9tier%20HLM%20%3A**%0A%0A**Tables%20concern%C3%A9es%20%3A**%0A%0A**R%C3%A9ponse%20attendue%20ou%20r%C3%A8gle%20m%C3%A9tier%20%3A**%0A)
- [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org)

### Rejouer la baseline ou évaluer une projection externe

Comme les 50 vérités terrain (y compris les 5 abstentions `Q46`–`Q50`) portent sur **Pierre Habitat au `2026-12-02`**, toute représentation alternative à comparer doit être **projetée à périmètre constant** depuis ce même jeu source (sans ajouter de données absentes telles que le compte `165`, les ressources ou la composition familiale).

Avec [`otto`](/core-data-hlm/otto/) et [Pi](https://pi.dev) dans le `PATH` (aucun dépôt Git ni Bun requis) :

```bash title="Rejouer OTTO-bench"
# 1. Baseline officielle SQLite raw (sans documentation — Pierre Habitat au 2026-12-02)
otto bench --model claude-sonnet-5-6 --thinking medium

# 2. Baseline officielle SQLite + carte _readme (même SQLite + DDL annoté dans le prompt)
otto bench --readme --model claude-sonnet-5-6 --thinking medium

# 3. Mesurer une question isolée ou sortir le rapport JSON complet (score, s/Q, tours, tokens, coût)
otto bench --model openai/gpt-6.3-astra --question Q46
otto bench --readme --model claude-sonnet-5-6 --thinking medium --json > run.json

# 4. Comparer un autre schéma projeté en SQLite (modèle TPC-H en 3 étapes) :
#    a) Exporter le jeu source canonique Pierre Habitat au 2026-12-02
otto demo ./pierre-habitat.sqlite --date 2026-12-02
#    b) Projeter ce jeu dans votre schéma cible en fichier .sqlite
#    c) Évaluer la base .sqlite (raw ou + _readme)
otto bench ./erp.sqlite --model claude-sonnet-5-6 --thinking medium
otto bench ./erp.sqlite --readme --model claude-sonnet-5-6 --thinking medium
```
