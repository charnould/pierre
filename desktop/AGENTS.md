# Desktop development

Design law lives in `desktop/DESIGN.md`. Read it before touching any UI.

## Files and folders

- **100 % `kebab-case` filenames** across `desktop/{src,electron,preload,test}` (`tickets-table-view.tsx`, `use-user-avatar.ts`, `title-bar.tsx`). No `PascalCase` or `camelCase` filenames.
- **Canonical hook placement**: every `use-*.ts(x)` hook lives in `src/shared/hooks/` or `src/features/<feature>/hooks/`. Never bury hooks in `lib/` or `components/`.
- **Zero pass-through barrels**: import concrete modules directly (`@/features/tickets/tickets-view`). Do not add `index.ts` re-exports in `src/features/*` or 1-line compatibility aliases. `src/shared/lib/utils.ts` is the sole exception required by `desktop/components.json` (`aliases.utils`).
- **Cohesive modules**: avoid 5–20 line single-use wrapper files; colocate tightly coupled cells, types, and pure helpers inside their feature module.

## TypeScript and React 19

- **Strict Core Data HLM boundary**: keep French `snake_case` strictly on Core Data HLM / `activites` wire payloads and Board row keys (`id_bail`, `id_client`, `id_lot`, `id_reclamation`, Board `columnId`s, French domain values). Every internal TypeScript variable, parameter, function, hook, and prop uses **English `camelCase`** (no internal Franglais such as `assigneA`, `dateEcheance`, `destinataireEmail`, `soldeAfter`, or `idBail`).
- **Types**: prefer `type` over `interface` for props and data shapes (`type TicketDrawerProps` for exported props, inline object types for small private components; avoid anonymous `interface Props`).
- **Naming**:
  - Components and types: `PascalCase`
  - Functions and variables: `camelCase`, verb-led functions (`build*`, `parse*`, `resolve*`, `format*`, `create*`)
  - Booleans: `is*`, `has*`, `can*`, `should*`
  - Callback props: `on*`; local event handlers: `handle*`
  - Immutable module constants: `SCREAMING_SNAKE_CASE`
- **React 19 + React Compiler** (`reactCompiler: true` in `desktop/build.ts`):
  - Use `use(Context)` and `<Context value={...}>` instead of `useContext` and `<Context.Provider>`.
  - Store mutable non-rendering state in `useRef`, never in unread `useState`.
  - Do not add manual `useMemo`/`useCallback` cargo cult where React Compiler already optimizes; invest effort in real IPC/network caching (e.g. `useInspectorTimeline` LRU cache) and avoiding root context re-renders.

## Verification

Run from the repository root:

```bash
bun fmt --check
bun lint --max-warnings 0
bun check
bun knip
bun run test:core
bun run test:desktop
bun desktop/build.ts
```

`config/checks/repo-conventions.test.ts` and `config/checks/design-system-primitives.test.ts` enforce file naming, hook placement, barrel bans, `bunfig.toml` override validity, and shadcn primitive usage automatically under `bun run test:core`.
