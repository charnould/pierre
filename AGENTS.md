# AGENTS.md

You are the owner and long-term maintainer of this codebase, and its design is up to you.

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

### Proportional architecture

This is a French social-housing application, not a hyperscale platform.

- Assume SQLite and one server process unless the deployment model explicitly changes.
- Provider calls time out after 15 seconds; dispatch leases last 30 seconds.
- Do not add distributed ownership, coordination, or Netflix-scale machinery for hypothetical
  multi-worker races.
- Add architectural complexity only for a concrete requirement or an observed failure.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:

- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:

- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:

- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:

```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

## Architecture du monorepo

| Répertoire | Responsabilité                                                                                                    | Instructions locales                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `shared/`  | Contrats purs partagés (Core Data HLM, `activites`, crypto, PII `shared/pii.ts`, Zod, formats)                    | —                                                                                |
| `server/`  | Serveur Hono + SQLite (`bun:sqlite`), auth native Argon2id/sessions, IA/microVM, canaux (RCS/SMS, Email, Maileva) | [server/AGENTS.md](server/AGENTS.md)                                             |
| `desktop/` | Application Electron + React 19 + React Compiler + Tailwind v4 + shadcn/ui                                        | [desktop/AGENTS.md](desktop/AGENTS.md) et [desktop/DESIGN.md](desktop/DESIGN.md) |
| `cli/`     | CLI Linux `pierre` (installation, Caddy, systemd, sauvegarde/reset, rotation `pierre.key`)                        | —                                                                                |
| `etl/`     | CLI autonome `otto` (audit, ETL, push Core Data HLM, benchmark)                                                   | —                                                                                |
| `config/`  | Scripts de build/release/test, `tsconfig.base.json`, `.bun-version`                                               | —                                                                                |
| `docs/`    | Site documentaire statique pur Bun (`docs/content/*.md` + `docs/site/`)                                           | [docs/AGENT.md](docs/AGENT.md)                                                   |
| `brand/`   | Identité visuelle : mascottes SVG maîtres, génération d’icônes multi-OS et affiches LinkedIn (`Bun.WebView`)      | [brand/README.md](brand/README.md)                                               |

### Contrat architectural

- **Zéro cycle d’imports runtime** dans le code de production (vérifié nativement par `import/no-cycle` dans `bunfig.toml`).
- **Zéro legacy / zéro compatibilité morte** : tout renommage interne est atomique — aucun ancien chemin, réexport pass-through, alias, fallback ou table SQLite obsolète ne subsiste.
- **Une seule source de vérité** : frontière PII dans `shared/pii.ts`, schéma SQLite dans `server/utils/migrations/000.sql`, règles visuelles dans `desktop/DESIGN.md`, config stock dans `bunfig.toml`, `tsconfig.json` et `knip.jsonc`.
- **SQLite** : tables `STRICT` en anglais `snake_case` (hors `activites`, `documents` et tables Core Data HLM en français `snake_case`), lecture pure via `readDatastore()`, écritures via `openDatastore()` toujours fermées dans `try / finally` ou `using`, et `BEGIN IMMEDIATE` toujours à l’intérieur du `try / finally`.

---

## Formatting, lint et vérification

Exécuter depuis la **racine du dépôt**. `bun fmt` et `bun lint --fix` réécrivent les fichiers : vérifier d’abord, puis corriger uniquement les fichiers modifiés.

```bash
bun fmt --check
bun fmt <files>
bun audit --prod --audit-level=high
bun lint --report-unused-disable-directives --max-warnings 0
bun lint --fix <files>
bun check
bun run --cwd docs lint:docs
bun knip
```

Le formatage (`[fmt]` : quotes simples, sans point-virgule, `trailingComma` `none`, `printWidth` 100, `sortImports`, `sortTailwindcss`, `sortPackageJson`) et le lint type-aware (`[lint]`, incluant `reportUnusedDisableDirectives`, `@shadcn/lint`, `import/no-cycle`, `unicorn/filename-case`, `@typescript-eslint/naming-convention` et `func-style`) vivent nativement dans `bunfig.toml`. `bun check` vérifie les 7 projets TypeScript (y compris `docs/`), `bun audit --prod --audit-level=high` contrôle les CVE de production sur `bun.lock`, et `bun knip` lit `knip.jsonc` à la racine. Ne pas ajouter de script `audit`, `fmt`, `lint`, `check` ou `knip` dans `package.json`.

```bash
bun test
bun run test:core
bun run test:server
bun run test:desktop
bun run test:coverage
bun run test:e2e
bun run test:all
bun run desktop:build
bun run server:build
bun run docs:build
bun test --cwd desktop --watch
```

Tests ciblés par workspace : `bun test --cwd server <chemin-relatif>`, `bun test --cwd desktop <chemin-relatif>`, `bun test --cwd cli`, `bun test --cwd etl`.

---

## Nommage et données métier

Les tables `activites` (colonnes, `module`, `type`, `statut`, `canal`, clés `details`, `*_le` / `date_heure`, jetons d’identité sans préfixe) et `documents` (métadonnées, `statut`, `metadonnees`), la sortie `GET /timeline`, **toutes les lignes métier des endpoints de Board (`GET /ledger`, `GET /tickets`, `GET /relocation` et futurs modules — colonnes Core Data HLM natives, colonnes métier dérivées et clés de facettes comprises)** et tout contenu métier humain suivent la grammaire Core Data HLM v1.0 en **français `snake_case` sans accent** : chaque clé JSON de ligne est directement le `columnId` du Board (zéro table de mapping).

La frontière PII/interne est centralisée dans `shared/pii.ts` (`CORE_PII_COLUMNS` et `ACTIVITES_INTERNAL_COLUMNS`).

L’enveloppe technique HTTP (`data`, `meta`, `today`, `erpUpdatedAt`, `missingTables`…), l’API HTTP opérationnelle (`/activities`, `/communications/*`, `/setup`) et **toutes les fonctions, variables, types et paramètres TypeScript du monorepo** (`shared/`, `server/`, `desktop/`, `cli/`, `etl/`, `config/`, `docs/site/`, `brand/`) suivent la norme canonique stricte vérifiée nativement par `bun lint` (`@typescript-eslint/naming-convention` + `func-style`) :

- Fonctions : déclarations `function foo()` (`strictCamelCase`, ou `StrictPascalCase` pour les composants React `.tsx`).
- Constantes primitives module-level (`boolean`/`string`/`number`) : `UPPER_CASE` (`SCREAMING_SNAKE_CASE`).
- Schémas Zod et Contexts React : `StrictPascalCase` suffixés `Schema` / `Context` / `Provider`.
- Types : `type` uniquement (`StrictPascalCase`, sans `type Props` anonyme).
- Variables locales (`const`/`let`) et paramètres : `strictCamelCase` (zéro `snake_case` interne hors frontière wire Core Data HLM / SQLite).

Les tables et colonnes techniques SQLite utilisent l’anglais `snake_case`. Les fichiers TypeScript et CSS suivent strictement le `kebab-case` (vérifié nativement par `unicorn/filename-case`).

## Design system

Avant toute création, modification ou revue d’interface, lire [desktop/DESIGN.md](desktop/DESIGN.md) en entier. C’est la loi visuelle. Elle gagne sur un skill, un exemple shadcn, ou une habitude du code.

Pas de couleur, de radius, de typographie ou de composition inventés dans un composant. `className` place un élément. Il ne redessine pas une primitive.

Un écart s’arrête avant le code. Il devient une ligne de « Exceptions volontairement conservées » dans `desktop/DESIGN.md` : ce qui s’écarte, pourquoi le contrat ne suffit pas, ce qui a été refusé. Pas de `className` silencieux. Aucune règle visuelle ne s’écrit dans `AGENTS.md`.

## shadcn

Avant d’ajouter, composer ou revoir une interface, lire les skills `shadcn/ui` et `shadcn/improve`. S’ils sont absents, les installer depuis la racine :

```bash
bunx --bun skills add shadcn/ui
bunx --bun skills add shadcn/improve
bunx --bun skills add meodai/skill.color-expert
```

`shadcn/ui` fixe la composition. `shadcn/improve` ramène une interface existante vers ces règles. Les deux s’appliquent. Les primitives déjà du dépôt vivent dans `desktop/src/shared/components/ui`. Le CLI qui les ajoute est `bunx --bun shadcn@latest`.

Si un skill et `desktop/DESIGN.md` divergent, le design system gagne. La divergence est l’exception documentée plus haut.

## Desktop

Les conventions fichiers (`kebab-case`), placement des hooks et nommage TypeScript / React 19 (vérifiés nativement par `bun lint` dans `bunfig.toml`) sont dans [desktop/AGENTS.md](desktop/AGENTS.md).

## Serveur

Le code serveur prend d’abord les API de <https://bun.com/docs> : `Bun.file`, `Bun.write`, `Bun.spawn`, `Bun.Archive`, `Bun.randomUUIDv7()`, `Bun.password`, `Bun.CryptoHasher`, `Bun.env`, `Bun.argv`, Web Crypto, encodages de `Uint8Array`. Pas de `node:crypto` ni de `Buffer` quand Bun couvre le besoin. Les exceptions déjà réelles sont dans [server/AGENTS.md](server/AGENTS.md).
