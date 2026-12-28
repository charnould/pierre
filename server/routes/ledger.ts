import type { Context } from 'hono'
import { Hono } from 'hono'

import { authenticate, type AuthEnv } from '../utils/authenticate-user'
import { authorizeAnyModule, authorizeModule } from '../utils/authorize-role'
import { parseLedgerFilters } from '../utils/ledger/filters'
import { listLedgerBalances } from '../utils/ledger/query'
import {
  LedgerPaginationQuerySchema,
  LedgerQueryError,
  LedgerSchemaError
} from '../utils/ledger/schema'

export function listLedger(c: Context<AuthEnv>) {
  const searchParams = new URL(c.req.url).searchParams
  if (['limit', 'offset', 'sort'].some((key) => searchParams.getAll(key).length > 1)) {
    return c.json(
      {
        error: {
          code: 'invalid_query',
          message: 'Pagination parameters must be unique'
        }
      },
      400
    )
  }
  const parsed = LedgerPaginationQuerySchema.safeParse({
    limit: searchParams.get('limit') ?? undefined,
    offset: searchParams.get('offset') ?? undefined,
    sort: searchParams.get('sort') || undefined
  })

  if (!parsed.success) {
    const message = parsed.error.issues.map((issue) => issue.message).join('; ') || 'invalid query'
    return c.json({ error: { code: 'invalid_query', message } }, 400)
  }

  const filters = parseLedgerFilters(searchParams)

  try {
    const result = listLedgerBalances({ ...parsed.data, filters })
    return c.json(c.req.path.endsWith('/meta') ? { meta: result.meta } : result)
  } catch (error) {
    if (error instanceof LedgerQueryError) {
      return c.json({ error: { code: 'invalid_query', message: error.message } }, 400)
    }
    if (error instanceof LedgerSchemaError) {
      console.error('[ledger] Schema error:', error)
      return c.json(
        {
          error: {
            code: 'invalid_schema',
            message: 'Schema de la table ledger invalide.'
          }
        },
        500
      )
    }
    console.error('[ledger] Error:', error)
    return c.json(
      {
        error: {
          code: 'internal_error',
          message: 'Erreur lors de la lecture du ledger.'
        }
      },
      500
    )
  }
}

export const ledger = new Hono<AuthEnv>()

ledger.get('/meta', authenticate, authorizeAnyModule('repayment', 'bulk'), listLedger)
ledger.get('/', authenticate, authorizeModule('repayment'), listLedger)
