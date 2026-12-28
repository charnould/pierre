# Server development

API de référence : <https://bun.com/docs>. Les prendre avant toute API Node familière.

## Conventions

- **100 % `kebab-case` filenames** and **strict canonical English TypeScript naming** across `server/` and `shared/` (`function` declarations, `UPPER_CASE` module constants, `StrictPascalCase` + `Schema` for Zod schemas, `strictCamelCase` variables/parameters; SQLite table/column names remain English `snake_case`; Core Data HLM / `activites` wire JSON keys remain French `snake_case`). Enforced natively by `bun lint` in `bunfig.toml`.
- **Shared HTTP helpers**: validate JSON request bodies with `parseJsonBody(c, schema)` and map domain error codes with `domainErrorStatus` / `jsonDomainError` from `server/utils/http-body.ts`.
- **Rate limiting**: compose `createSlidingWindow` or `createFixedWindow` from `server/utils/rate-limit.ts`.

## Bun-first runtime

This server runs on Bun. Prefer Bun-native and Web-standard APIs when they make the code
smaller or remove a dependency:

- IDs created by server code: `Bun.randomUUIDv7()`.
- Cryptographic hashes: `Bun.CryptoHasher`; passwords: `Bun.password`; encryption:
  Web Crypto (`crypto.subtle`). Do not import `node:crypto`.
- Binary encodings: `Uint8Array.fromBase64()`, `.toBase64()`, `.fromHex()`, and `.toHex()`
  instead of `Buffer`.
- Files and processes: `Bun.file`, `Bun.write`, `Bun.Glob`, `Bun.spawn`, and Bun Shell.
- Images supported by Bun: `Bun.Image`.
- Browser E2E tests: `Bun.WebView` with the Chrome backend. Use CDP only for capabilities
  absent from the high-level API, such as file inputs and `HttpOnly` cookies.

Keep a Node-compatible API when Bun has no equivalent that preserves behavior or makes the
code simpler. Current exceptions are `node:path`, filesystem streams required by `xlsx`,
`Buffer.from(bytes)` required by `mammoth` (`server/utils/knowledge/parse-upload.ts`), and
ImageMagick/Ghostscript for rasterizing and joining multi-page PDFs.

`Bun.WebView` requires Chrome, Chromium, Edge, or Brave. Set `BUN_CHROME_PATH` when Bun
cannot find the executable automatically.

## Verification

Run commands from the repository root. Use targeted tests while iterating, then run `bun check`,
`bun run test:core`, `bun run test:server`, `bun fmt --check`, `bun lint --max-warnings 0`,
`bun knip`, and `bun run test:e2e` for browser flows. `bun test` does not start the server or seed
the datastore; `server/tests/e2e/run.ts` does, then runs `bun test tests/e2e`.
