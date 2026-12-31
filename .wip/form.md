# Collectes — fuite PII, champ Dossier, CARL

Spécification autoportante. Lire `Agents.md` et `desktop/DESIGN.md` avant de coder. Les lots sont indépendants.

| Lot              | Résultat visible                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------- |
| 1. Fuite PII     | Les courriels et téléphones des Collectes ne partent plus vers l’IA.                          |
| 2. Champ Dossier | Le répondant retrouve un locataire. L’administrateur règle ce qui est cherchable et affiché.  |
| 3. CARL          | Un champ texte est qualifié après l’envoi. Les 10 clés sortent dans le ZIP et l’encyclopédie. |
| 4. Page publique | Titre visible, plus de décompte.                                                              |

## Arbitrages définitifs

- **Champ Dossier protégé par mot de passe.** `/repondre` est public. Sans mot de passe, le champ Dossier serait un annuaire ouvert des locataires.
- **Chercher et afficher sont deux réglages séparés.** Un prestataire peut chercher par nom et voir le courriel, ou chercher par téléphone et ne voir que l’adresse. Téléphone et courriel ne s’affichent que si l’administrateur les coche.
- **Dossier est un type de champ, `unit`, pas un drapeau.** Le type est déjà figé après publication et conservé dans `intakes.column_types`, même si le champ est retiré. La colonne reste donc exclue de l’IA. Un drapeau modifiable la ferait fuiter.
- **CARL réutilise `qualifyMissing`.** Le rattrapage, la version du modèle et la télémétrie y sont déjà.
- **Pas de PÉPIN.** Une case sans effet trompe l’administrateur. Le drapeau arrivera avec l’inférence.
- **Pas de facettes sur l’activité `collectes`.** `GET /timeline` filtre par module, pas par propriétaire ni mention. Un `id_bail` exposerait la réponse à tout utilisateur du module Collectes.

## Lot 1 — Fuite PII

`intakePiiColumns` (`server/utils/knowledge/projection.ts`) reçoit `intake_x`, mais `intakes.table_name` contient `x`. Aucune ligne ne correspond : les champs `email` et `phone` sont projetés. Le test actuel ne le voit pas, car son libellé « Emails titulaires » est exclu par `isPiiColumn`.

Correction : `WHERE 'intake_' || table_name = ?`.

**Test d’abord** : dans « projects publishToKnowledge intakes… » (`server/tests/unit/utils/intakes/intakes.test.ts`), ajouter un champ `email` « Courriel » et un champ `phone` « Portable ». Leurs colonnes doivent être absentes.

## Lot 2 — Champ Dossier

### Socle utilisé

Déjà en place, à ne pas modifier ni dupliquer :

- `shared/units.ts` : `UNIT_FACETS` (`nom`, `telephone`, `courriel`, `adresse`, `identifiant`), `UnitFacet`, et `unitValues(unit, columns)` pour l’affichage.
- `server/utils/units.ts` : `searchUnits({ query, search, display, currentOnly })` → `{ units, total }`, `units` vide au-delà de 8. `currentOnly: true` garde les baux en place et les lots vacants, donc une ligne par logement. L’index (`loadEntries`) n’est pas exporté.
- `desktop/src/shared/components/unit-search.tsx` : `UnitSearch`, un `Combobox` qui reçoit `id`, `name`, `label`, `placeholder`, `columns`, `search`, `onSelect`, `disabled`.

### Type `unit`

Dans `shared/intakes.ts`, libellé « Dossier » :

```ts
export type IntakeUnitField = {
  type: 'unit'
  label: string
  description?: string
  required?: boolean
  search: UnitFacet[] // défaut : les cinq
  display: UnitFacet[] // défaut : nom, adresse
}
```

- `search` et `display` : au moins une facette chacun, sans doublon, modifiables après publication.
- Éditeur : deux `CheckboxGroupField`, « Rechercher par » et « Afficher au répondant ». `cleanIntakeFields` recopie les deux listes.
- Colonne `TEXT`, même validation que `short_text`.
- `intakePiiColumns` exclut `unit` avec `email` et `phone`.
- `IntakeConfigSchema.superRefine` et `validateIntakeDraft` : un seul champ `unit`, et au moins un mot de passe.

Exemple, un prestataire qui doit joindre le locataire : `search: ['nom', 'adresse']`, `display: ['nom', 'adresse', 'courriel']`.

### Route publique

`POST /repondre/:token/units`, corps `{ query }`. Appelle `searchUnits` avec `currentOnly: true`, et `search` et `display` lus dans la config enregistrée, jamais dans la requête. Réponse pour l’exemple du prestataire :

```json
{
  "data": [
    {
      "id_lot": "LOT-1",
      "occupation": "client",
      "noms_titulaires": "MARTIN Camille",
      "emails_titulaires": "camille.martin@exemple.fr",
      "adresse_voie": "12 rue de l’Église",
      "numero_etage": 2,
      "entree": "A",
      "batiment": "B",
      "residence": "Les Tilleuls",
      "nom_commune": "Dijon"
    }
  ],
  "meta": { "total": 1 }
}
```

404 si la Collecte est fermée ou sans champ `unit`, 401 sans session valide, 429 au-delà de 300 appels par minute, par IP et par Collecte. Reprendre la structure de `/:token/morse`.

### Interface

`intake-form-fields.tsx` rend `UnitSearch`. Placeholder : les libellés de `search`, « Nom, adresse… ». Le texte saisi part sous le nom de la colonne, le choix dans un champ caché `_id_lot`. Un 401 réutilise `triggerReauth`. Dans l’aperçu Desktop, `disabled` et aucun appel.

### Envoi

La route lit `_id_lot` dans l’index, parmi les baux en place et les lots vacants, par une fonction `findCurrentUnit(idLot)` à ajouter dans `server/utils/units.ts`. Aucune nouvelle recherche. `recordIntakeSubmission` insère le résultat à la place des quatre `null`. `id_bail` et `id_client` viennent de l’index, jamais du navigateur. Le ZIP exporte déjà ces colonnes.

| À l’envoi                               | `rattachement` | `id_lot`, `id_bail`, `id_client` |
| --------------------------------------- | -------------- | -------------------------------- |
| `_id_lot` connu                         | `trouve`       | ceux du lot                      |
| Texte saisi, aucun choix ou lot inconnu | `inconnu`      | `NULL`                           |
| Champ vide                              | `NULL`         | `NULL`                           |

Le rattachement ne bloque jamais l’envoi.

## Lot 3 — CARL

### Réglage

`carl?: true`, accepté seulement sur `short_text` et `long_text`, modifiable après publication. Case « Qualifier avec CARL » dans `intake-field-editor.tsx`, recopiée par `cleanIntakeFields`. Rien ne s’affiche sur `/repondre`.

`IntakeConfigSchema.superRefine` et `validateIntakeDraft` :

- un seul champ `carl` ;
- si `carl` est actif, aucune colonne du formulaire ne porte un nom de `CARL_RECLAMATION_FIELDS`.

### Qualification

`server/utils/qualify-model.ts` :

- `qualifyMissing` reçoit une `QualifiedTableSpec` au lieu d’un nom. Les appelants passent `QUALIFIED_TABLES[...]`.
- `table`, `idCol`, `textCol` et le paramètre de `hasQualifications` deviennent `string`.
- `intakeQualifiedSpec(tableName, config)` renvoie `null` sans champ `carl`, sinon : table `intake_x`, `idCol: 'id'`, `textCol` = colonne du champ, registre `reclamation`, `CARL_RECLAMATION_FIELDS`.

Après le commit d’une soumission, sans attendre : si `modelFilesPresent()`, appeler `qualifyMissing(spec)` et journaliser l’erreur. La réponse HTTP n’en dépend pas. Modèle absent, panne ou nouvelle version : la soumission suivante rattrape toutes les lignes.

`updateIntake` : si la colonne `carl` change, supprimer les qualifications de la table dans la transaction. La route relance ensuite la qualification. Les réponses déjà reçues sont donc traitées.

`purgeIntake` et `deleteIntake` : supprimer aussi les lignes `model_qualifications` de la table.

### Sorties

- **Encyclopédie** : `copySqlTable` utilise la spec de la Collecte comme celle de `reclamations`. Une seule lecture de `canonical.intakes` fournit PII et CARL.
- **Invalidation** : dans `computeStamps`, ajouter à `qualStamps` l’empreinte de chaque Collecte sélectionnée, y compris sans `includeRecords`. `qualificationFingerprints` la calcule déjà. Ne pas toucher à `intakeKnowledgeRevisionHash`.
- **ZIP** : `LEFT JOIN model_qualifications`, 10 colonnes en fin de CSV si `carl` est actif, tableaux joints par `|`.

## Lot 4 — Page publique

- `h1` visible au lieu de `sr-only`, sous le logo, y compris sur l’écran de mot de passe. Style de « Réponse enregistrée » (`font-heading text-lg leading-6 font-medium`).
- `Separator` toujours présent, puisque l’en-tête n’est plus jamais vide.
- Supprimer `AUTO_RETURN_SECONDS`, son minuteur et le texte du décompte. `Retour` reste.

L’aperçu Desktop affiche déjà le titre dans `DialogTitle` : ne pas le doubler.

## Documentation

- `desktop/DESIGN.md` : section « Collecte publique » et sa ligne d’exception. Titre visible, pas de décompte, champ Dossier.
- `docs/content/decider/securite-rgpd.md` : une Collecte protégée affiche les données cochées par l’administrateur, téléphone et courriel compris, à toute personne qui a le mot de passe. Le champ Dossier est réservé aux agents et prestataires. Ne cocher que le nécessaire. Les colonnes `unit`, `email` et `phone` sont exclues de l’IA.

## Tests

- **Route publique** : 404, 401, 429 ; facette envoyée par le client ignorée ; aucun ancien locataire.
- **Facettes** : la réponse contient exactement `id_lot`, les colonnes de `display` et, avec `nom`, `occupation` ; un téléphone ne trouve rien si `telephone` n’est pas dans `search`.
- **Envoi** : `trouve`, `inconnu` ; `_id_lot` inconnu ou d’un ancien bail → `inconnu` ; champ vide → quatre `NULL`.
- **Config** : `unit` sans mot de passe, ou sans facette, refusé ; deux `unit` ou deux `carl` refusés ; `carl` avec un champ « Motif » refusé.
- **CARL** : soumission acceptée sans modèle, puis rattrapée ; changement de champ → requalification ; purge et suppression sans reste ; 10 colonnes dans le ZIP et l’encyclopédie ; projection reconstruite après qualification.
- **Encyclopédie** : colonne `unit` absente, même après retrait du champ.
- **Page** : `h1` visible, aucun décompte.

## Vérification

```bash
bun fmt --check
bun lint --report-unused-disable-directives --max-warnings 0
bun check
bun test --cwd server intakes qualify-model projection
bun test --cwd desktop src/features/intakes src/intake-web
bun run --cwd docs lint:docs
bun knip
```
