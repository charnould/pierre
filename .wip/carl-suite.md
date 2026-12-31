# CARL II — Suite hors v1 locale (publication, PIERRE & extensions)

> Compagnon de [`carl2.md`](carl2.md). Regroupe tout ce qui est **volontairement exclu de la première phase locale** : publication GitHub, intégration complète dans `/Users/charnould/GitHub/pierre`, et optimisations ou extensions à n’activer que sur besoin avéré.
>
> Toutes les sections ci-dessous sont déjà alignées sur le contrat final à **11 clés** (`domaine`, `motif`, `integrite`, `ton`, `actes`, `metiers`, `ouvrages`, `lieux`, `espaces`, `imputations`, `signaux` — sans `theme`), **`porte_entree`**, **`max_tokens = 512`** et **ONNX FP32**.

---

## 1. Publication GitHub (`carl-2.0.0`)

Une fois le dossier local `/Users/charnould/GitHub/carl/dist/carl/` validé (§ 6 de `carl2.md`) :

- Ajouter `README.md` et `LICENSE.md` dans `dist/carl/`, empaqueter l’archive ZIP et vérifier `model.sha256` et `contract_hash`.
- Publier la release **`carl-2.0.0`** sur `charnould/pierre`.
- Ajouter les tests de parité bit-à-bit **Python ≡ TypeScript** sur `normalize_cases.json` et `legalize_cases.json` avant d’embarquer le runtime dans PIERRE.

---

## 2. Intégration cible PIERRE (1 modèle · zéro duplication)

### 2.1 Stockage (`server/utils/migrations/000.sql`)

Clé primaire `(table_name, item_id)` : élimine toute collision d’ID entre `reclamations` et `prestations_travaux`, supporte nativement de futures tables qualifiées (ex. `documents` pour PÉPIN), sans aucune colonne superflue :

```sql
CREATE TABLE model_qualifications (
  table_name TEXT NOT NULL,
  item_id TEXT NOT NULL,
  model_version TEXT NOT NULL,
  output TEXT NOT NULL CHECK (json_valid(output) AND json_type(output) = 'object'),
  date_heure TEXT NOT NULL CHECK (
    length(date_heure) = 20
    AND date_heure GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]T[0-2][0-9]:[0-5][0-9]:[0-5][0-9]Z'
  ),
  PRIMARY KEY (table_name, item_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_model_qualifications_date
  ON model_qualifications (table_name, date_heure, item_id);
```

### 2.2 Surface modèles, CLI, télémétrie & rate-limit

- `shared/models.ts` : `MODEL_NAMES = ['carl', 'morse']` ; `MODEL_SPECS.carl.files` = `['model.onnx', 'labels.json', 'tokenizer.json', 'tokenizer_config.json', 'ontology.index.json', 'fffd_table.json']`.
- Alignement atomique sur ces 2 modèles dans `config/release.ts` (`CHANNELS_NOTES`), `cli/src/commands/status.ts` (`MODEL_PROBES`), `cli/src/lib/models.ts`, `cli/src/commands/{install,update-server}.ts`, `shared/telemetry.ts` (`modele.carl`, `modele.dictee`), `server/utils/public-rate-limit.ts` (`CARL_PER_MINUTE`), et suppression atomique de tout ancien module, fichier, route ou skill de classifieur travaux séparé.

### 2.3 Runtime, API & dictionnaire UI uniques

- **`server/utils/carl.ts`, `server/utils/carl-normalize.ts`, `server/utils/carl-session.ts`** :
  - 1 seule session ONNX FP32, micro-batching trié par longueur (`<= 16`, `<= 4096` tokens), `fetches` strictement limité au registre demandé (`reclamation` → 9 têtes, `travaux` → 7 têtes).
  - API interne : `classify(text: string, registre: CarlRegister)` et `classifyBatch(texts: readonly string[], registre: CarlRegister)`.
  - Parité bit-à-bit Python ≡ TypeScript vérifiée sur `normalize_cases.json` et `legalize_cases.json` (`contract_hash`).
- **`server/routes/models.ts` & `server/app.ts`** :
  - 1 seule route **`POST /carl`** acceptant `{ texte: string, registre?: 'reclamation' | 'travaux' }` (défaut `'reclamation'`, troncature à `512` tokens).
- **`shared/carl.ts` & `desktop/src/shared/lib/carl-format.ts`** : source unique des libellés FR, icônes Lucide et tons UI pour les **11 clés** (consommée par Tickets, Relocation et Timeline).

### 2.4 Qualification, projections SQLite, filtres `json_each` & consommateurs

- **`server/utils/qualify-model.ts` & `server/utils/knowledge/run-pipeline.ts`** :
  - `QUALIFIED_TABLES` indexé par `table_name` (`reclamations` → registre `'reclamation'`, **10 clés** ; `prestations_travaux` → registre `'travaux'`, **7 clés**) ; déduplication en mémoire des textes identiques conservée ; fingerprints et requalification delta pilotés par une seule boucle sur `QUALIFIED_TABLES` (`model_version = 'carl-2.0.0'` déclenche la requalification complète).
- **`server/utils/knowledge/project-profile.ts`** :
  - Jointure sur `q.table_name = '${table}' AND q.item_id = t.${idCol}` ; porter `JSON_ARRAY_SAMPLE_LIMIT` de `24` à `32` (marge pour les 22 `ouvrages`).
- **`server/utils/tickets-query.ts` & `server/utils/ticket-filters.ts`** :
  - Pour les 6 colonnes plurielles de `reclamations` (`metiers`, `ouvrages`, `lieux`, `espaces`, `imputations`, `signaux`), filtrer via `EXISTS (SELECT 1 FROM json_each(json_extract(q.output, '$.${col}')) WHERE value = ?)` / `IN (...)`, calculer `getTicketColumnFacets()` via `SELECT DISTINCT j.value FROM ..., json_each(...) j`, et désérialiser ces colonnes en `string[]` dans `listTickets()`.
- **`server/utils/otto/query.ts`** : même filtrage `json_each` sur les clés plurielles des deux tables + jointure `q."table_name" = ?`.
- **`server/utils/work-orders.ts`, `server/utils/timeline.ts`, `server/utils/timeline/helpers.ts`, `server/utils/relocation/query.ts`, `shared/timeline.ts`, `shared/relocation.ts`, `desktop/`** :
  - Bascule atomique sur les **11 clés** (`_carl_output`, `workOrderTitle` sur `metiers`, suppression de `theme`, de tout filtrage de sentinelle et des anciens noms de clés).

### 2.5 MicroVM & documentation

- `server/microvm/guest/classify-model.mjs` : option `--travaux` (envoie `registre: 'travaux'` à `POST /carl`).
- `server/microvm/guest/skills/carl/SKILL.md` & `server/utils/automations/report-prompt.md` : 1 seule skill `carl` documentant les 2 registres, les 11 clés et les requêtes `json_each`.
- `server/microvm/scripts/build.sh` : vérifier uniquement `skill:carl` / `/usr/local/bin/carl` et reconstruire `.smolmachine`.
- `docs/content/core-models-hlm/carl.md`, `docs/content/core-models-hlm/index.md`, `docs/content/manuel/20-admin-encyclopedie.md`, `docs/public/core-intelligence-hlm/parametrages/synthese.md`, `docs/site/home.ts`, `docs/site/plates/core-models-plasma-plate.ts`, `docs/site/client.ts` : alignement 12 → **11 clés** (suppression de `theme`, `porte_entree`, `max_tokens = 512`, collectif + pavillons) et sélecteur de registre (_Réclamation_ / _Travaux_) sur le bench interactif.

### 2.6 Contrôles de bascule PIERRE

- Zéro résidu d’ancien contrat (`sous_domaine`, `theme`, sentinelles) ou de second classifieur travaux dans `shared/`, `server/`, `desktop/`, `cli/`, `config/`, `docs/`.
- Requalification complète `model_qualifications` (`reclamations` + `prestations_travaux`), tests unitaires `carl`, `tickets-query` (`json_each` filtres + facettes), `otto` (`json_each`), `timeline`, `relocation`, `work-orders`, `cli`.
- Suite complète :
  ```bash
  bun fmt --check && bun lint --report-unused-disable-directives --max-warnings 0 && bun check && bun run --cwd docs lint:docs && bun knip && bun run test:all && bun run docs:build
  ```

### 2.7 Contrôles métier SQL pur débloqués dans PIERRE

Croisement direct des 11 clés CARL avec `patrimoine`, `id_lot`, `compte_comptable`, `est_charge_recuperable` et `taux_tva_en_pourcent` (0 € LLM) :

- **Imputations & charges** : 87-712 non refacturé, sur/sous-imputation 87-713 (y compris privatif / `jardin_privatif` vs collectif), hors-forfaits P2.
- **Conformité fiscale & comptable** : TVA 5,5 % / 10 % / 20 %, composants M31/GER passés en 615, garanties biennale/décennale, bandes PU HT par ouvrage.
- **Sécurité & enjeux** : alertes immédiates (`integrite ∈ {menacee, atteinte}`, `ton = agressif`), sécurisations provisoires non refermées, recours IRSI (`sinistre`), abattement TFPB QPV (`surete`), PMR/RPLS (`pmr`), DPE/CEE (`energie`), amiante SS4 sur `patrimoine.annee_construction < 1997` (`amiante`).
- **Qualité prestataires** : reprises < 60 j par jointure directe réclamations ↔ travaux sur `metiers`, `ouvrages` et `espaces`.

---

## 3. Extensions & optimisations ultérieures (sur besoin avéré uniquement)

- **Quantification INT8** : si la taille disque (~550 Mo) ou la latence CPU FP32 (~30–40 ms) devenait un goulot en production, évaluer ORT dynamic INT8 (~140 Mo, ~12–15 ms CPU) et ne le retenir que si Δ macro-F1 LOLO < 0,3 pt et 0 régression sur `traps.jsonl`.
- **Prose libre multi-prestations (`id_prestation = id_commande`)** : si un ERP cible ne dispose pas de table de lignes `LIGNE_BON` et exporte des bons TCE entiers concaténés, réactiver la déduplication/réassemblage `|` (`S8→S9`), des exemples multi-lignes en entraînement et une fenêtre `max_tokens = 1024`.
- **Porte de sortie 2 modèles** : si l’ablation conjointe révélait une interférence négative entre registres `reclamation` et `travaux` sur LOLO ou GDH, comparer 1 tronc partagé vs 2 modèles spécialisés avant publication.
