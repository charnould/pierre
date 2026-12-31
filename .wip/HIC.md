# HIC → PIERRE : Spécification « Renouveler les assurances » — Mode Démo UI

Spécification **autoportante, razor-sharp, lean et zero-legacy**, conçue pour être exécutée directement depuis un **contexte LLM vierge**.

> **Prérequis obligatoires avant la première ligne de code**
>
> 1. Lire `Agents.md` et `desktop/DESIGN.md` en entier (le design system prime sur toute habitude).
> 2. Respecter les conventions du dépôt :
>    - **Nommage** : lignes Board et table `activites` en **français `snake_case` sans accent** (`columnId === clé JSON`, 0 table de mapping) ; enveloppe HTTP et contrats TS en **anglais `camelCase`** ; fichiers React en **`kebab-case`** ; APIs natives Bun (`Bun.file`, `Bun.CryptoHasher`, etc.).
>    - **Zero legacy & DRY max** : réutiliser les primitives existantes (`BoardCanvas`, `BoardTable`, `BoardSelectionDock`, `CaseBulkActionDialog`, `InspectorDrawerShell`, `InspectorTimelinePane`, `OpenActionsCard`, `ModuleMessagesFieldSet`, `SetupPanel`) ; **zéro nouveau canal IPC Electron** ; aucun contrôle HTML brut hors allowlist `config/checks/design-system-primitives.test.ts`.
>    - **Qualité** : ne formater/linter que les fichiers modifiés (`bun fmt <files>`, `bun lint --fix <files>`) et vérifier l’ensemble à la fin (`bun fmt --check`, `bun lint --max-warnings 0`, `bun check`, tests, `bun knip`).

### Résumé exécutif

- **Données `otto demo` (`etl/demo.ts`)** : bailleur de démo renommé **`Pierre Habitat`**, coordonnées locataires unifiées sur **`charnould@pierre-ia.org`** et **`+33621804969`** (`0621804969` en E.164 canonique, hors baux volontairement sans contact), et `echeance_assurance_habitation_le` calibrée sur tout le parc pour obtenir **~20 dossiers par cas-métier (~100 dossiers actifs)** sans inonder le Board.
- **Board** : **1 unique liste** plein cadre (`BoardCanvas` sans onglets + `BoardTable` + `BoardSelectionDock` `Tags` & `Demander à Pierre`, sans `ModuleGate`) avec colonne `statut` colorisée et filtrable, bornée aux baux à renouveler (`<= window_days`), expirés, sans date (`NULL`), `a_valider` ou renouvelés dans les **30 derniers jours** uniquement.
- **Drawer droit (`InsuranceCaseDrawer`, 60 rem)** : **100 % fonctionnel** — `Contexte` + synthèse `Attendu vs Lu`, `OpenActionsCard`, tous les verbes métier réels (`Valider l’attestation`, `Rejeter et relancer`, `Rouvrir`, `Contacter le locataire`, notes, tâches, actions réalisées, pause, import `.eml`, tags, référent), vraie timeline 360° (`GET /timeline`) et **lecteur PDF `pdfjs-dist` au chrome minimal** (pages `<canvas>` bord à bord sur papier PIERRE, **aucune barre d’outils PDF, ni zoom ni rotation**).
- **Administration > Assurances** : **100 % DRY** — `Configuration` JSON (séquence `workflow[]` : `email_1`, `email_2`, `rcs_1`, `rcs_2`, `courrier_1`, `lrar_1`) + `ModuleMessagesFieldSet` (Email Markdown & RCS JSON uniquement) + Card `Documents` générant **en temps réel 1 dépôt Word `.docx` par étape `courrier` / `lrar`** du workflow.
- **Sans PÉPIN** : ~100 vrais baux `Pierre Habitat` (~20 par cas-métier) seedés dans `activites` à différents stades pré-analysés ; **5 attestations PDF proprement nommées** dans `server/assets/insurance/` (survivent à la suppression manuelle du `datastore` pour rejouer la démo).

Toutes les briques différées pour la mise en production sont regroupées en **Section 7**.

---

## 1. Périmètre démo

### Inclus

1. **Jeu `otto demo` cohérent (`etl/demo.ts`)** :
   - Renommer le bailleur de démo en **`Pierre Habitat`** (à la place de `Pierre Habitat` dans `etl/` et les libellés/configs par défaut).
   - Mettre systématiquement **`charnould@pierre-ia.org`** et **`+33621804969`** (E.164 valide pour `0621804969`) sur tous les locataires/candidats ayant des coordonnées (sauf les ~20 baux volontairement sans contact destinés à `coordonnees_a_corriger`).
   - Peupler `echeance_assurance_habitation_le` sur tout le parc (~20 baux par cas-métier dans la fenêtre active + dates futures `today + 45..365 j` sur tous les autres logements occupés afin que la clause `IS NULL` n’inonde pas le Board), et resynchroniser `etl/demo.test.ts` / `etl/bench.test.ts` / archives `core-data-hlm.zip`.
2. **Board unique** (`BoardCanvas` sans `Tabs`, `BoardTable`, `BoardSelectionDock`) filtré côté SQL sur la fenêtre opérationnelle : `echeance_assurance_habitation_le IS NULL` **ou** `<= today + window_days` **ou** pièce `a_valider` **ou** renouvelé depuis `<= 30 j`.
3. **Colonne `statut` unique** : `a_valider` · `coordonnees_a_corriger` · `echeance_depassee` · `en_cours` · `renouvele`, triée par priorité d’action (`a_valider` en tête) et filtrable en 1 clic par facette.
4. **Drawer droit complet (`InsuranceCaseDrawer`)** :
   - **Gauche `w-80`** : `Contexte` bail, synthèse compacte `Attendu (ERP) vs Lu (PÉPIN)`, `OpenActionsCard`, pile complète de verbes interactifs dont **`Contacter le locataire`** (messages configurés en Administration avec placeholders résolus ; enregistrement simulé en timeline **sans appel CM.com**), auto-avance sur le dossier `a_valider` suivant + raccourcis `J` / `K`.
   - **Droite `flex-1`** : bascule `Document | Historique` dans le bandeau haut `h-10` — aperçu PDF `<canvas>` **`pdfjs-dist` à chrome minimal** (pages empilées pleine largeur en résolution Retina, léger filet `border-border/60`, **zéro barre d’outils PDF, zéro zoom, zéro rotation**, simple compteur discret `N pages` à droite du bandeau `h-10`) et rail chronologique complet `GET /timeline` (y compris projection `attestation_assurance`, filtres domaines, réponses, éditions, suppressions, boosts, mentions).
5. **Sélection multiple (`BoardSelectionDock`)** : `Tags` + `Demander à Pierre` (câblage complet du profil `insurance` : `server/utils/prompts/insurance.md`, `shared/prompts.ts`, `mention-runner.ts`, `run-pipeline.ts`).
6. **Paramétrage organisme `Administration > Modules > Assurances`** :
   - Séquence `workflow[]` dans `settings['insurance']` (`email`, `rcs`, `courrier`, `lrar`, délais `day_offset`), pré-remplie par défaut.
   - Messages Email (Markdown) & RCS (JSON) dans `ModuleMessagesFieldSet` (`settings['insurance/messages']`), pré-remplis par défaut (`Vérifier` + `Tester` natifs, sauvegardés dès le clic `Enregistrer`).
   - Modèles Word `.docx` générés **en direct depuis `jsonDraft`** dans la Card `Documents` pour chaque étape `courrier` / `lrar` (`settings['insurance/letters/<step.id>.docx']`).
7. **5 fixtures PDF proprement nommées** dans `server/assets/insurance/` :
   - `attestation-axa-decennale-pro.pdf` _(copie de `/Users/charnould/Desktop/demo-hic.pdf`)_
   - `attestation-maif-mrh-ecart-nom.pdf`
   - `attestation-macif-mrh-falsifiee.pdf`
   - `avis-echeance-matmut-mrh.pdf`
   - `attestation-allianz-mrh-valide.pdf`
   - Pour rejouer une démo : supprimer manuellement le `datastore` ; les PDF de `server/assets/insurance/` restent intacts sans aucune route ni bouton reset.

### Hors périmètre démo (voir Section 7)

- Moteur PÉPIN réel (OCR/VLM, forensique PDF/EXIF, normalisation/redressement PDF, `bbox`, flywheel).
- Stockage CAS disque, table SQLite `insurance_documents`, purge RGPD, reset CLI.
- Webhooks Email/RCS, anti-SSRF, triage multi-pièces, suivi bounces/SMS.
- Cron 5 min, envois réels CM.com / Maileva (les envois démo `Contacter` / `Rejeter et relancer` sont simulés en timeline), quotas, dry-run.
- Portail public `/depot-assurance/:token`, import manuel de pièce, export CSV/ZIP `Bun.Archive`.
- Extinction des alertes `/timeline` et masquage 0-PII des contenus sortants dans `smolVM`.

---

## 2. Paramétrage organisme : `Administration > Assurances` (100 % DRY)

Réutilise intégralement l’existant (`desktop/src/features/administration/administration-view.tsx`, `components/setup-panel.tsx`, `components/setup-pieces.ts`, `components/setup-json.ts`, `components/module-messages-field-set.tsx`), sans `ModuleGate` et sans dupliquer de mécanique.

### 2.1 Configuration JSON (`settings['insurance']`)

Pré-remplie par défaut si absente (même mécanisme que `ticketsConfigOrExample` dans `setup-json.ts`) :

```json
{
  "enabled": true,
  "senderEmail": "assurances@pierre-habitat.fr",
  "window_days": 40,
  "autonomy": "assisted",
  "workflow": [
    {
      "id": "email_1",
      "label": "Email 1 — Demande initiale",
      "channel": "email",
      "day_offset": -40,
      "message_action": "email_1"
    },
    {
      "id": "email_2",
      "label": "Email 2 — Première relance",
      "channel": "email",
      "day_offset": -25,
      "message_action": "email_2"
    },
    {
      "id": "rcs_1",
      "label": "RCS 1 — Relance mobile",
      "channel": "rcs",
      "day_offset": -10,
      "message_action": "rcs_1"
    },
    {
      "id": "rcs_2",
      "label": "RCS 2 — Rappel jour d’échéance",
      "channel": "rcs",
      "day_offset": 0,
      "message_action": "rcs_2"
    },
    {
      "id": "courrier_1",
      "label": "Courrier postal — Relance écrite",
      "channel": "courrier",
      "day_offset": 15
    },
    {
      "id": "lrar_1",
      "label": "LRAR — Mise en demeure (art. 7 g)",
      "channel": "lrar",
      "day_offset": 30
    }
  ],
  "actions": {
    "dossier": [
      "Appeler le locataire",
      "Vérifier l’attestation reçue",
      "Envoyer une mise en demeure LRAR",
      "Corriger les coordonnées dans l’ERP"
    ],
    "lot": ["Mettre en pause les relances", "Relancer l’attestation d’assurance"]
  },
  "tags": ["Mise en demeure", "Assurance pour compte", "Relance téléphonique"]
}
```

**Validation (`parseInsuranceConfig` dans `shared/insurance.ts`)** :

- `enabled`: booléen (défaut `true`).
- `senderEmail`: email valide ou `null`.
- `window_days`: entier `1..180` (défaut `40`).
- `autonomy`: `'assisted' | 'auto_validate' | 'full_auto'` (défaut `'assisted'`).
- `workflow`: tableau ordonné (`1..20` étapes) avec `id` (`^[a-z0-9_]+$` unique), `label` non vide, `channel ∈ {'email', 'rcs', 'courrier', 'lrar'}`, `day_offset` entier `-120..180`, et `message_action` requis lorsque `channel ∈ {'email', 'rcs'}` (omis pour `courrier`/`lrar`, qui utilisent leur modèle Word `.docx`).
- `actions` (`parseModuleActions`) et `tags` (`string[]`).

### 2.2 Messages Email & RCS (`settings['insurance/messages']`)

Extension minimale de `shared/module-messages.ts` (`MessageModule = 'repayment' | 'relocation' | 'insurance'`), `server/utils/module-messages.ts` et `server/routes/setup/messages.ts` :

- **Strictement identique au contrat existant** : Markdown (frontmatter YAML) = **Email** (`to: 'locataire'`), JSON = **RCS** (`body`, `sms_fallback`, `choices`). Aucun troisième format bricolé ; `Vérifier` et `Tester` fonctionnent nativement sur chaque zone.
- **Placeholders** : `{{ nom_locataire }}`, `{{ adresse }}`, `{{ commune }}`, `{{ id_lot }}`, `{{ id_bail }}`, `{{ date_echeance }}`, `{{ nom_organisme }}`, `{{ lien_depot }}`, `{{ motif }}`.
- **Jeu par défaut pré-rempli** (6 messages : `email_1`, `email_2`, `rcs_1`, `rcs_2`, `validation`, `refus`). `ModuleMessagesFieldSet` initialise `messageDrafts.current` avec ces défauts dès le montage si `stored` est vide, de sorte qu’un clic sur `Enregistrer` les persiste immédiatement.

### 2.3 Modèles Word `.docx` pilotés par le workflow (`settings['insurance/letters/<step.id>.docx']`)

- Dans `setup-panel.tsx`, généraliser `RepaymentDocuments` en un composant partagé `ModuleDocumentsCard` (DRY entre `Impayés` et `Assurances`).
- Pour `Assurances`, la liste des rangées `FileDrop .docx` est dérivée **en direct du `jsonDraft` parsé** (avec repli sur la dernière config valide pendant la frappe) pour chaque étape `channel ∈ {'courrier', 'lrar'}` : ajouter une étape `courrier_2` dans le JSON fait apparaître instantanément sa ligne de dépôt `.docx`.
- Côté serveur (`server/utils/setup-store.ts`), étendre `setupFileContentType(id)` et `writeSetup(id, bytes)` avec la regex `^insurance/letters/[a-z0-9_]+\.docx$` (max `5 Mo`, contrôle header ZIP `PK`, sans suppression silencieuse des `.docx` précédemment enregistrés si une étape est renommée) ; la route `server/routes/setup/index.ts` utilise déjà `/:path{.+}` et supporte nativement les clés multi-segments.
- Complété par les cartes standard `Consignes métier` (`insurance/AGENTS.md`, facultatif), `Connaissances` (`ModuleKnowledgeCard`, profil `insurance`) et `AdminSaveBar`. Dans `server/routes/setup/admin.ts`, exposer `insurance`, `insurance/messages`, `insurance/AGENTS.md` dans `TEXT`, ajouter `insurance: true` dans `ready`, et inclure `insurance` / `insurance/AGENTS.md` dans `affectsKnowledgeProfiles`.

### 2.4 Câblage `@Pierre` (nécessaire pour `Demander à Pierre` en lot & mentions)

- Ajouter `{ id: 'insurance', label: 'Assurances', access: 'insurance', autonomous: false }` dans `shared/prompts.ts`.
- Créer `server/utils/prompts/insurance.md` (prompt métier sobre, aligné sur `server/utils/prompts/relocation.md`).
- Câbler `'assurances' → 'insurance'` dans `server/utils/activities/mention-runner.ts` (`resolveMentionBrain`), inclure `'insurance'` dans `server/utils/knowledge/run-pipeline.ts` (`activitesModulesForProfile`) et exposer `moduleActions('assurances')` / `moduleInstructions('assurances')` / `skillPrompt('insurance')` dans `server/utils/setup-store.ts`.

---

## 3. Données `otto demo` (`Pierre Habitat`), requête SQLite & PDF de démo

### 3.1 Mise à jour intégrale de `otto demo` (`etl/demo.ts`, `etl/demo-catalog.ts`)

Les données de démo peuvent être librement remaniées pour former un tout cohérent (en gardant `bun run --cwd etl otto audit <sortie> --strict` à **0 ERROR, 0 WARNING**) :

1. **Renommage du bailleur** : remplacer `Pierre Habitat` par **`Pierre Habitat`** dans `etl/demo.ts`, `etl/demo-catalog.ts`, `etl/bench.ts`, `etl/bench.test.ts` et `etl/README.md`.
2. **Coordonnées de démo** : pour tous les locataires et candidats disposant d’un email ou d’un téléphone (hors baux volontairement sans contact), émettre systématiquement **`charnould@pierre-ia.org`** et **`+33621804969`** (E.164 canonique de `0621804969` — vérifier qu’`audit.ts` accepte l’email et le téléphone identiques sur plusieurs baux).
3. **Calibration `echeance_assurance_habitation_le` (~20 baux par cas-métier)** :
   - **~20 baux** à renouveler dans la fenêtre (`today + 1 j .. today + 40 j`) avec contacts complets (`en_cours`).
   - **~20 baux** à échéance proche ou légèrement dépassée destinés aux dossiers `a_valider` (contacts complets).
   - **~20 baux** à renouveler dans la fenêtre **sans email ni mobile exploitables** (`emails: []`, `phones: []` ou fixe uniquement → `coordonnees_a_corriger`).
   - **~20 baux** à échéance dépassée (`today - 60 j .. today - 1 j`), incluant ~5 baux avec `echeance_assurance_habitation_le = ''` (`NULL`) → `echeance_depassee`.
   - **Tous les autres baux occupés** (y compris `remainingStandard` à la ligne ~1516 de `etl/demo.ts`, ~430 logements) : peupler `echeance_assurance_habitation_le` à une date future **`today + 45 j .. today + 365 j`** (par calcul déterministe sur index ou RNG dédié afin de limiter l’impact sur les autres tables) — dont **~20** seront marqués renouvelés dans les 30 derniers jours par le seeder (`renouvele`), et les ~410 autres resteront hors Board.
4. **Resynchronisation OTTO** : mettre à jour les assertions scellées (`etl/demo.test.ts`, `etl/bench.test.ts`, `docs/public/core-data-hlm/otto-bench.json` si modifié) et régénérer les archives de démo si testées, jusqu’à ce que `bun test ./etl/` passe à 100 %.

### 3.2 Requête SQLite unique (`server/utils/insurance/query.ts`)

Une seule requête sur `baux` (`echeance_assurance_habitation_le`) jointé à `patrimoine` et `communes`, filtrée sur la fenêtre opérationnelle :

```sql
SELECT
  b.id_bail, b.id_client, b.id_lot_principal,
  b.noms_titulaires, b.emails_titulaires, b.telephones_titulaires,
  b.echeance_assurance_habitation_le,
  p.adresse_voie, p.gestion_hierarchie, c.nom_commune
FROM baux b
JOIN patrimoine p ON p.id_lot = b.id_lot_principal
LEFT JOIN communes c ON c.code_commune_insee = p.code_commune_insee
WHERE p.id_bail_occupant = b.id_bail
  AND p.nature_du_lot = 'logement'
  AND b.liberation_physique_le IS NULL
  AND (
    b.echeance_assurance_habitation_le IS NULL
    OR b.echeance_assurance_habitation_le <= ? -- addDays(today, window_days)
    OR b.id_bail IN (
      SELECT DISTINCT id_bail FROM activites
      WHERE module = 'assurances'
        AND type = 'attestation_assurance'
        AND (
          statut = 'a_valider'
          OR (statut = 'valide' AND date_heure >= ?) -- today - 30 jours (ISO UTC)
        )
    )
  )
```

### 3.3 Seed démo idempotent dans `activites` (`server/utils/insurance/demo-seed.ts`)

Si `activites` ne contient encore aucune ligne `module = 'assurances'`, le seeder injecte de façon déterministe **~20 dossiers par cas-métier (~100 dossiers au total)** en s’alignant sur les dates et contacts réels produits par `otto demo` (**zéro nouvelle table SQLite**) :

| Cas-métier (`statut`)    | Volume  | Détail des scénarios pré-analysés par PÉPIN                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------ | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `a_valider`              | **~20** | Répartis en 4 typologies réalistes (~5 par typologie) :<br>• **Mauvais document (`attestation-axa-decennale-pro.pdf`)** : attestation AXA décennale pro expirée (`SAS V3C ENERGIES`), 5 contrôles `fail` → à rejeter.<br>• **MRH écart mineur (`attestation-maif-mrh-ecart-nom.pdf`)** : attestation MRH MAIF conforme 12 mois, seul `warn` sur le nom d’usage → à valider en 1 clic.<br>• **Suspicion de falsification (`attestation-macif-mrh-falsifiee.pdf`)** : contrôle `authenticite: fail` (« PDF réédité avec iLovePDF après émission ») → arbitrage humain obligatoire.<br>• **Avis d’échéance (`avis-echeance-matmut-mrh.pdf`)** : `nature_document: warn` / `periode_couverture: warn` → à rejeter ou relancer. |
| `coordonnees_a_corriger` | **~20** | Baux sans email ni mobile exploitables (directement issus des baux sans contacts de `otto demo`), sans relance possible avant correction ERP.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `en_cours`               | **~20** | Répartis sur le workflow actif : ~5 au stade `Email 1`, ~5 `Email 2`, ~5 `RCS 1`, ~3 `RCS 2`, ~2 `En pause` (activités `message_sortant` et `changement` `pause` déjà en historique).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `echeance_depassee`      | **~20** | Échéance dépassée (`-1 j` à `-60 j`) ou absente (`NULL`), répartis entre ~8 au stade `RCS 2`, ~7 au stade `Courrier postal` et ~5 au stade `LRAR`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `renouvele`              | **~20** | Validés dans les **30 derniers jours** (~12 auto PÉPIN confiance `>= 0.96`, ~8 validés humainement), associés à `attestation-allianz-mrh-valide.pdf` pour consultation dans l’onglet `Document`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### 3.4 Fixtures PDF de démo (`server/assets/insurance/`)

5 PDF propres et explicitement nommés, versionnés dans **`server/assets/insurance/`** :

1. **`attestation-axa-decennale-pro.pdf`** : copie directe de `/Users/charnould/Desktop/demo-hic.pdf` (8 pages, AXA France IARD, `SAS V3C ENERGIES`, contrat `0000021169888204`, `11/01/2024 → 01/01/2025`).
2. **`attestation-maif-mrh-ecart-nom.pdf`** : fausse attestation MRH 1 page réaliste (MAIF, risques locatifs couverts 12 mois jusqu’à N+1, adresse conforme, nom d’usage légèrement différent).
3. **`attestation-macif-mrh-falsifiee.pdf`** : fausse attestation MRH 1 page réaliste (MACIF, dates/police visuellement suspectes illustrant la détection de falsification PÉPIN).
4. **`avis-echeance-matmut-mrh.pdf`** : faux avis d’échéance 1 page réaliste (Matmut, appel de cotisation annuel et non attestation acquittée).
5. **`attestation-allianz-mrh-valide.pdf`** : fausse attestation MRH 1 page conforme (Allianz, risques locatifs couverts 12 mois) pour les dossiers déjà `renouvele`.

_(Les 4 faux PDF peuvent être générés proprement via un petit générateur PDF minimal en TypeScript/Bun ou `docxToPdf` depuis `server/utils/docx.ts` puis commités en fichiers statiques dans `server/assets/insurance/`.)_

Un seul helper serveur `readInsuranceDemoDocument(pieceId)` résout `${pieceId}.pdf` via `resolvePathWithin(INSURANCE_DEMO_DIR, ...)` et renvoie `Bun.file(path)` (`404` sinon). Poser ou remplacer un `.pdf` dans ce dossier met immédiatement à jour la pièce ; supprimer le `datastore` pour rejouer une démo ne touche jamais aux PDF.

---

## 4. Contrats minimalistes & routes HTTP

Enveloppe HTTP anglaise `camelCase`, lignes Board **100 % français `snake_case` sans accent** (`columnId === clé JSON`).

### 4.1 Types partagés (`shared/activities.ts` & `shared/insurance.ts`)

1. **`shared/activities.ts`** (0 PII dans `details`) :
   - Ajouter `'attestation_assurance'` dans `ACTIVITY_TYPES` (`statut: 'a_valider' | 'valide' | 'rejete' | 'rouvert'`) :
     - `details` _(0 PII)_ : `{ piece_id?: string; source: 'pepin' | 'humain'; assureur?: string | null; couverture_debut_le?: string | null; couverture_fin_le?: string | null; confiance?: number; controles: Array<{ cle: string; libelle: string; statut: 'pass' | 'warn' | 'fail' }> }`.
     - `technique.attestation` _(`datastore.sqlite` uniquement)_ : `{ attendu?: { titulaire: string; adresse: string; echeance: string }; lu?: { titulaire?: string | null; adresse?: string | null; assureur?: string | null; police?: string | null; periode?: string | null }; motif?: string | null; signaux?: string[] }`.
   - Ajouter `'pause'` dans `ACTIVITY_CHANGE_FIELDS` (`avant/apres ∈ {'oui', 'non', null}`, module `'assurances'`).
   - Ajouter la projection `attestation_assurance` (~15 lignes) dans **`server/utils/timeline.ts`** afin que ces décisions apparaissent aussi dans la frise 360° de tout autre module.

2. **`shared/insurance.ts`** (~12 colonnes Board nettes, zéro redondance) :
   ```ts
   export type InsuranceStatus =
     'a_valider' | 'coordonnees_a_corriger' | 'echeance_depassee' | 'en_cours' | 'renouvele'

   export type InsuranceWorkflowStep = {
     id: string
     label: string
     channel: 'email' | 'rcs' | 'courrier' | 'lrar'
     day_offset: number
     message_action?: string
   }

   export type InsuranceCaseRow = {
     id_bail: string
     id_client: string | null
     id_lot_principal: string
     noms_titulaires: string | null
     adresse_voie: string | null
     nom_commune: string | null
     gestion_hierarchie: string | null
     echeance_assurance_habitation_le: string | null
     jours_restants: number | null
     statut: InsuranceStatus
     etape_workflow: string | null
     prochaine_etape: string | null // null si a_valider/renouvele, 'En pause' si en_pause
     assureur: string | null
     couverture_fin_le: string | null
     derniere_activite: string | null
     referents: string[]
     etiquettes: string[]
     [extra: `extra_${string}`]: string | number | boolean | null | undefined
   }
   ```
   - `InsuranceCaseDetail` : la ligne `InsuranceCaseRow` + `en_pause`, `emails_titulaires`, `telephones_titulaires`, `piece_id`, et la dernière `attestation_assurance` assemblée (`details` + `technique.attestation`).

### 4.2 Routes HTTP (`server/routes/insurance.ts`, monté sur `/insurance` dans `server/app.ts`)

Protégées par `authenticate` + `authorizeModule('insurance')` :

1. `GET /insurance` → `{ data: { today, windowDays, enabled, cases } }` _(calcule `etape_workflow` / `prochaine_etape` dynamiquement depuis `settings['insurance'].workflow`)_.
2. `GET /insurance/:id_bail` → `{ data: InsuranceCaseDetail }`.
3. `GET /insurance/documents/:id` → streaming `Bun.file(pdfPath)` (`Content-Type: application/pdf`, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff`).
4. `POST /insurance/:id_bail/decision` (`{ decision: 'valide' | 'rejete' | 'rouvert', assureur?, couverture_debut_le?, couverture_fin_le?, motif?, notifyTenant?: boolean }`) → enregistre l’activité `attestation_assurance` (`source: 'humain'`) dans `activites` (+ si `notifyTenant`, enregistre une activité `message_sortant` **simulée** dans la timeline — **jamais d’appel CM.com en mode démo**).
5. `POST /insurance/:id_bail/contact` _(mode démo uniquement)_ → enregistre l’activité `message_sortant` **simulée** dans la timeline à partir d’un modèle Email/RCS de `settings['insurance/messages']` résolu sur le bail (**jamais d’appel CM.com**).

_(Notes, tâches, actions réalisées, pause, import `.eml`, tags et référents utilisent directement `POST /activities`.)_

---

## 5. Interface Desktop & conformité `desktop/DESIGN.md`

### 5.1 Mise à jour préalable de `desktop/DESIGN.md`

- §2 Page types : passer `Assurances` de `Placeholder` à `Board` ; retirer `Assurances` de `Placeholder`.
- §2 `Administration` : passer de 6 à **7 modules** en ajoutant `Assurances` (sans `ModuleGate`, `Configuration` JSON + `ModuleMessagesFieldSet` + Card `Documents` dynamique par étape `courrier`/`lrar` + `Consignes métier` + `Connaissances`).
- §5 `Inspector` : documenter `InsuranceCaseDrawer` (`w-80` gauche `Contexte` + synthèse `Attendu vs Lu` + `OpenActionsCard` + pile de verbes avec `Valider l’attestation` unique `filled` sur `a_valider` ; panneau droit `Document | Historique` avec aperçu PDF `<canvas>` `pdfjs-dist` à chrome minimal sans barre d’outils ni zoom/rotation + auto-avance).

### 5.2 Board (`desktop/src/features/insurance/`)

- Retirer `insurance` de `PANEL_FLAGS` (`desktop/src/shared/lib/tab-registry.ts`) et `PLACEHOLDER_COPY` (`desktop/src/features/placeholder/placeholder-feature-view.tsx`) ; monter `InsuranceView` (lazy-loaded) dans `desktop/src/app/tab-workspace.tsx`.
- **`BoardCanvas` sans onglets (`tabs` omis)** :
  - Barre haute `h-10` : indicateur de contexte (`N baux · K à valider`) + `BoardToolbarActions` (`Effacer les filtres`, `Effacer les tris`, `Colonnes`, `Actualiser`).
  - `BoardTable` (`DualTable`, `id_bail` épinglée par défaut, en-têtes `snake_case`, préférences `localStorage` `pierre.insurance-table-prefs`) : colonne `statut` colorisée via `TableCellValue` (OKLCH) avec facette 1-clic, tri par défaut par priorité de `statut` puis `jours_restants` croissant.
  - `BoardSelectionDock` (`noun: 'dossier'`, `phaseLabel` omis) : **`Tags`** + **`Demander à Pierre`** (réutilisation 100 % native de `CaseBulkActionDialog`).

### 5.3 Drawer droit complet (`insurance-case-drawer.tsx`) & lecteur PDF à chrome minimal

`DrawerContent variant="inspector"` (`60 rem`, 2 colonnes, 100 % fonctionnel) :

- **Colonne gauche (`w-80`)** :
  1. **Card `Contexte`** (`ShieldCheck` + `id_bail` + `CopyIdButton`) : lignes scalaires (`Titulaire`, `Lot`, `Adresse`, `Échéance`, `Étape`, `Prochaine étape`, `Référent`) + nuage `Classement` (`Statut` + `Tags`) + bloc compact **`Analyse PÉPIN`** (`Attendu vs Lu` + liste des contrôles `pass` / `warn` / `fail` et signaux d’alerte en `text-destructive`).
  2. **`OpenActionsCard`** : liste live des tâches ouvertes (créer, réaliser, modifier, ignorer, supprimer).
  3. **Pile verticale de verbes** (tous fonctionnels, via `InspectorComposeShell` et `useCaseActivityActions`) :
     - Si `statut === 'a_valider'` : **`Valider l’attestation`** (unique `filled`, pré-remplit `assureur`, `couverture_debut_le`, `couverture_fin_le` éditables) et **`Rejeter et relancer`** (motif pré-rempli depuis les contrôles `fail` + case « Notifier le locataire » simulée).
     - Si `statut === 'renouvele'` : `Rouvrir l’arbitrage`.
     - Toujours actifs : **`Contacter le locataire`** (menu des messages Email/RCS de `settings['insurance/messages']` résolus avec les variables du bail, enregistrement simulé en timeline sans appel CM.com), `Ajouter une note`, `Créer une tâche`, `Consigner une action réalisée`, `Mettre en pause / Reprendre`, `Importer un email` (`.eml`), `Changer les tags`, `Affecter à un référent`.
- **Panneau droit (`flex-1 border rounded-md`)** :
  - Bandeau haut `h-10` aligné à `y = 57 px` : bascule **`Document | Historique`** à gauche (ouvert sur `Document` si une pièce existe et `statut === 'a_valider'`, sinon sur `Historique`), et à droite uniquement la méta discrète `N pages` (`text-xs text-muted-foreground tabular-nums`) lorsque `Document` est actif.
  - **Onglet `Document` — chrome `pdfjs-dist` minimaliste** :
    - **Aucune barre d’outils secondaire**, aucun bouton de zoom, aucune rotation, aucun fond gris sombre navigateur.
    - Scroll vertical fluide sur fond papier PIERRE (`bg-muted/30` + `p-4 gap-3`), chaque page rendue directement en `<canvas>` haute densité (`devicePixelRatio`, largeur ajustée automatiquement au conteneur via `ResizeObserver`), encadrée d’un simple filet `border border-border/60 rounded-sm bg-background`.
    - Loading initial discret par `Skeleton` (jamais de texte « Chargement… ») ; fichier chargé via `GET /insurance/documents/:id` (`IpcChannel.http.request` `responseType: 'arrayBuffer'`, **0 nouveau canal IPC**).
  - **Onglet `Historique`** : `InspectorTimelineFilterBar` + `InspectorTimelineList` complet (`GET /timeline` 360° du bail, `'assurances'` ajouté à `TIMELINE_DOMAINS`, verbes `attestation_assurance` et `changement` `pause`, réponses, éditions, suppressions, boosts, `@mentions`).
- **Fluidité & intégration Home/Inbox** :
  - Après validation ou rejet d’un dossier `a_valider`, **auto-avance** sur le dossier `a_valider` suivant ; raccourcis clavier `J` / `K` pour parcourir la liste.
  - Câbler `'assurances'` dans `desktop/src/features/activity/components/activity-reader-overlay.tsx`, `activity-inspector-content.tsx` et `desktop/src/shared/lib/navigation-snapshot.ts` pour ouvrir `InsuranceCaseDrawer` depuis la Home et l’Inbox.

---

## 6. Plan d’implémentation démo en 4 Lots

### Lot 1 — Design System, Contrats partagés & `otto demo` (`desktop/DESIGN.md`, `shared/`, `etl/`)

1. Mettre à jour `desktop/DESIGN.md` (§2 Page types + Administration 7 modules, §5 Inspector `InsuranceCaseDrawer` + rendu PDF minimaliste).
2. Créer `shared/insurance.ts` (`InsuranceStatus`, `InsuranceWorkflowStep`, `InsuranceConfig`, `DEFAULT_INSURANCE_CONFIG`, `DEFAULT_INSURANCE_MESSAGES`, `parseInsuranceConfig`, `resolveNextWorkflowStep`, `InsuranceCaseRow`, `InsuranceCaseDetail`).
3. Étendre `shared/activities.ts` (`'attestation_assurance'`, `'pause'`), `shared/module-messages.ts` (`MessageModule` étendu à `'insurance'`) et `shared/prompts.ts` (profil `insurance`).
4. Mettre à jour `etl/demo.ts` et `etl/demo-catalog.ts` : renommer en **`Pierre Habitat`**, utiliser **`charnould@pierre-ia.org`** et **`+33621804969`** sur tous les baux/candidatures avec coordonnées, calibrer `echeance_assurance_habitation_le` sur ~20 baux par cas-métier + dates futures `today + 45..365 j` sur `remainingStandard`, et resynchroniser `etl/demo.test.ts` / `etl/bench.test.ts` / archives `core-data-hlm.zip`.
5. **Vérifier** : `shared/insurance.test.ts` → `bun run test:core`, `bun test ./etl/` et `bun test config/checks/design-system-primitives.test.ts`.

### Lot 2 — `Administration > Assurances` & `@Pierre` (`server/`, `desktop/`)

1. Étendre `server/utils/module-messages.ts` et `server/routes/setup/messages.ts` pour `module: 'insurance'` (Email Markdown + RCS JSON).
2. Créer `server/utils/prompts/insurance.md`, câbler `server/utils/activities/mention-runner.ts` (`'assurances' → 'insurance'`) et `server/utils/knowledge/run-pipeline.ts`.
3. Étendre `server/utils/setup-store.ts` (support regex `^insurance/letters/[a-z0-9_]+\.docx$` dans `setupFileContentType` & `writeSetup`), `server/routes/setup/admin.ts` et `server/routes/setup/get.ts` (`GET /setup` + `desktop/src/shared/lib/instance-customization.ts`).
4. Généraliser `RepaymentDocuments` en `ModuleDocumentsCard` dans `desktop/src/features/administration/components/setup-panel.tsx` (dérivé en direct du `jsonDraft` parsé), initialiser `messageDrafts.current` avec les 6 messages par défaut dans `module-messages-field-set.tsx`, et ajouter la 7e porte `Assurances` dans `administration-view.tsx`, `setup-panel.tsx`, `setup-pieces.ts` et `setup-json.ts`.
5. **Vérifier** : tests setup serveur & `setup-panel.test.tsx` → `bun run test:server` et `bun run test:desktop`.

### Lot 3 — 5 Fixtures PDF, Requête SQLite, Seed démo (~100 dossiers), `/timeline` & Routes `/insurance` (`server/`)

1. Copier `/Users/charnould/Desktop/demo-hic.pdf` vers `server/assets/insurance/attestation-axa-decennale-pro.pdf` et créer les 4 fausses attestations PDF propres dans `server/assets/insurance/` (`attestation-maif-mrh-ecart-nom.pdf`, `attestation-macif-mrh-falsifiee.pdf`, `avis-echeance-matmut-mrh.pdf`, `attestation-allianz-mrh-valide.pdf`).
2. Implémenter `server/utils/insurance/demo-seed.ts` (seed idempotent ~20 dossiers par cas-métier dans `activites` + `readInsuranceDemoDocument`) et `server/utils/insurance/query.ts` (requête SQLite unique filtrée `NULL` / `<= window_days` / `a_valider` / renouvelé `<= 30 j`).
3. Ajouter la projection `attestation_assurance` dans `server/utils/timeline.ts`.
4. Implémenter `server/routes/insurance.ts` (`GET /insurance`, `GET /insurance/:id_bail`, `GET /insurance/documents/:id`, `POST /insurance/:id_bail/decision`, `POST /insurance/:id_bail/contact` simulé) et monter `/insurance` dans `server/app.ts`.
5. **Vérifier** : `server/tests/unit/routes/app/insurance/routes.test.ts` + non-régression `timeline.test.ts` → `bun run test:server`.

### Lot 4 — Board unique, Drawer droit complet, Home/Inbox & Build `pdfjs-dist` (`desktop/`)

1. Ajouter `pdfjs-dist` à `desktop/package.json`, copier `pdf.worker.mjs` dans `desktop/build.ts` et `desktop/dev.ts`, et ajouter les appels API dans `desktop/src/shared/api/index.ts` (0 nouveau canal IPC).
2. Implémenter `desktop/src/features/insurance/` : `insurance-view.tsx`, `components/insurance-columns.tsx`, `hooks/use-insurance-table-preferences.ts`, `components/insurance-case-drawer.tsx`, `components/insurance-document-viewer.tsx` (chrome minimal `<canvas>` pleine largeur + Retina), `components/insurance-checks-card.tsx`, `components/insurance-contact-draft.tsx`.
3. Retirer `insurance` de `PANEL_FLAGS` / `PLACEHOLDER_COPY`, monter `InsuranceView` dans `desktop/src/app/tab-workspace.tsx`, câbler `desktop/src/shared/lib/timeline/{inspector-timeline,timeline-verb}.ts`, `desktop/src/shared/lib/navigation-snapshot.ts`, `desktop/src/features/activity/components/activity-inspector-content.tsx` et `activity-reader-overlay.tsx`.
4. **Vérifier** :
   ```bash
   bun fmt --check
   bun lint --max-warnings 0
   bun check
   bun run test:core
   bun run test:server
   bun run test:desktop
   bun run --cwd desktop build
   bun knip
   ```

---

## 7. Reste à faire pour finaliser le module (mise en production)

Checklist complète des chantiers à réaliser après la démo UI pour passer en production :

### A. Retrait du mode démo & règles d’éligibilité complètes

- [ ] Supprimer `server/utils/insurance/demo-seed.ts`, `POST /insurance/:id_bail/contact` (simulé) et les fixtures `server/assets/insurance/*.pdf`.
- [ ] Compléter la requête `server/utils/insurance/query.ts` sous `createVersionedCache` (`PRAGMA data_version`) :
  - Gestion des **préavis courts** (`fin_juridique_bail_le <= date_echeance + 30 j` exclus des relances annuelles), **OSDT** (visibles si non assurés), `type_titulaire = 'personne_physique'` et **anniversaire de bail** en repli si `echeance_assurance_habitation_le` est absent (`29/02 → 28/02`).
  - Date pivot incrémentale `max(baux.echeance_assurance_habitation_le, derniere_attestation_valide.couverture_fin_le)` + suivi `a_synchroniser_erp`.
  - Exclusion des baux en **assurance pour compte** via index partiel SQLite `idx_ecritures_assurance_compte` dans `server/utils/datastore-indexes.ts` (`ecritures_locataires`, 365 j), avec ré-inclusion + création automatique de la tâche `Résilier l’assurance pour compte` (loi 89 art. 7 g) en cas de transmission volontaire.
  - Résolution multi-titulaires (`\n`) des contacts (`email`, `rcs`, `sms_depot`, `aucun`) en croisant la table `contacts`.

### B. Stockage sécurisé des attestations (CAS disque + SQLite 0-BLOB + RGPD)

- [ ] Ajouter `documents: join(root, 'documents')` dans `datastorePaths()` / `testDatastorePaths()` (`server/utils/paths.ts`) et le stockage Content-Addressed Storage atomique `0600` (`documents/insurance/<aa>/<sha256>`).
- [ ] Ajouter la table `insurance_documents` (métadonnées uniquement, 0 BLOB, déduplication `(id_bail, sha256)`) dans `server/utils/migrations/000.sql`.
- [ ] Ajouter la purge RGPD nocturne (`04:30` dans `server/serve.ts`, expiration 36 mois + nettoyage CAS orphelin) et mettre à jour `cli/src/commands/reset.ts` (fix `selected.has('activities')` → `'activites'`, cascade `insurance_documents` + purge `documents/insurance/`).
- [ ] Durcir `GET /insurance/documents/:id` (`Content-Security-Policy: default-src 'none'; sandbox`, support `inline|attachment`).

### C. Moteur PÉPIN (normalisation PDF + perception aveugle + règles déterministes + flywheel)

- [ ] **Étage 0 — Pré-analyse binaire, forensique & normalisation** (`server/utils/insurance/forensics.ts`) : détection PDF `/Encrypt` (refus mot de passe), métadonnées `/Producer`/`/Creator`/`%%EOF` (signaux iLovePDF/Sejda/Photoshop), résolution minimale et **redressement / conversion en PDF normalisé** (garantissant un PDF toujours orienté et au bon format pour le viewer Desktop).
- [ ] **Étage 1 — Port PÉPIN _blind perception_** (`server/utils/pepin.ts`) : reçoit le document seul (0 PII du bail), retourne extraction structurée + scores `[0..1]` + `bbox` + `model_version` + `setPepinExtractorForTests`.
- [ ] **Étage 2 — Contrôles & décision déterministes** (`shared/insurance.ts`) : matching identité multi-titulaires, normalisation adresses FR, trou de couverture, garde-fous `autonomy` (`assisted | auto_validate | full_auto`), interdiction de rejet automatique sur suspicion de faux, motifs locataire déterministes.
- [ ] **Worker asynchrone borné** (`server/utils/insurance/processor.ts`, max 2 concurrents, retry 3×) et **flywheel Gold Dataset** (`technique.attestation.arbitrage` capturant le diff PÉPIN vs humain).

### D. Moteur de relance automatique & envois réels (CM.com / Maileva)

- [ ] **Scheduler cron 5 min** (`server/utils/insurance/{dispatch,scheduler}.ts` dans `server/serve.ts`) : exécution de `settings['insurance'].workflow` selon `day_offset`, plage ouvrée locale lun–ven `08:00–19:00` (`timezone()`), espacement minimal `7 j` par bail, quota journalier `max_sends_per_day`, `runPool(..., 6)` avec verrou anti-réentrance et idempotence multi-canal (`activites.cle_idempotence`).
- [ ] **Envoi réel Email / RCS / SMS+lien dépôt** via CM.com (`POST /communications/email|rcs`) — y compris bascule de `Contacter le locataire` et `Rejeter et relancer` sur les vraies routes d’envoi, substitution `sms_depot` avec `{{ lien_depot }}` pour `sms_compatible`, et bascule automatique après bounce/échec RCS.
- [ ] **Envoi postal & LRAR (loi 89 art. 7 g)** via Maileva (`POST /communications/courrier|lrar`) : fusion `renderDocx` + `docxToPdf` à partir des modèles `settings['insurance/letters/<step.id>.docx']` et suivi du délai légal `J-30` post-LRAR.
- [ ] **Dry-run** (`GET /insurance/dispatch-preview`) et aperçu du prochain tick dans `Administration > Assurances`.

### E. Réception multi-canal (Webhooks Email, RCS, portail public & import manuel)

- [ ] **Webhook Email** (`server/routes/webhooks/email.ts`) : `mark_email_status` (`hard_bounce`/`soft_bounce` dans `server/utils/contacts.ts`), filtre auto-répondeurs / S-MIME / images inline, rattachement 2 niveaux (`In-Reply-To` + `senderEmail` / multi-baux).
- [ ] **Webhook RCS** (`server/routes/webhooks/rcs.ts` & `rcs-sms-fallback.ts`) : `handle_inbound` `async` + `await`, médias sans texte, téléchargement HTTPS anti-SSRF (`redirect: 'manual'`, blocage IP privées/loopback, max `15 Mo`), rattachement niveau 2 protégé anti-capture des autres modules, `mark_sms_compatible()` sur échec RCS automatisé.
- [ ] **Triage multi-pièces** (`server/utils/insurance/inbound.ts`) : `sniffAllowedMime` (`64 o .. 15 Mo`, PDF/JPG/PNG/WebP), `1..5` pièces avec priorité PDF, plafond anti-boucle (2 échecs auto → `a_valider`), réponses symétriques sur le même canal et `id_fil`.
- [ ] **Portail public `/depot-assurance/:token`** (`server/routes/public-insurance.ts`, `server/views/insurance-deposit.ts`, `server/utils/insurance/deposit-token.ts`) : token HMAC-SHA512 stateless (`masterKey().insuranceHmacKey`), CSP `intakeSecureHeaders`, rate-limit IP, capture photo mobile, retour synchrone `< 10 s`.
- [ ] **Import manuel** (`POST /insurance/:id_bail/documents`, modes `analyze` / `validate_direct`) depuis `InsuranceCaseDrawer`.

### F. Export ERP, extinction `/timeline` & pare-feu 0-PII `smolVM`

- [ ] **Export ERP natif** (`GET /insurance/export?format=csv|zip&onlyUnsynced=0|1&ids=...`) : CSV UTF-8 BOM (`;` + `escapeCsvCell`) et ZIP via `Bun.Archive`.
- [ ] **Extinction des alertes `/timeline`** (`server/utils/timeline.ts`) : partager la date pivot effective pour éteindre `assurance_expiree` / `assurance_a_renouveler` dès qu’une attestation est validée.
- [ ] **Pare-feu 0-PII `smolVM`** : masquer `contenu` des messages `assurances` dans `copyActivitesTable` (`server/utils/knowledge/project-profile.ts`) + test d’assertion 0 PII sur `knowledge/*/db.sqlite` et `GET /timeline`.
