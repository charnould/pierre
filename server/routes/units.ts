import { Hono } from 'hono'
import { z } from 'zod'

import { LEASE_WRITER_MODULES } from '../../shared/modules'
import { UNIT_FACET_IDS } from '../../shared/units'
import { authenticate, type AuthEnv } from '../utils/authenticate-user'
import { authorizeAnyModule } from '../utils/authorize-role'
import { parseJsonBody } from '../utils/http-body'
import { searchUnits } from '../utils/units'

const SearchBodySchema = z.object({ query: z.string().max(500) }).strict()

export const units = new Hono<AuthEnv>()

// POST : un nom ou un téléphone ne doit jamais apparaître dans une URL journalisée.
units.post('/', authenticate, authorizeAnyModule(...LEASE_WRITER_MODULES), async (c) => {
  const body = await parseJsonBody(c, SearchBodySchema)
  if (!body.ok) return body.response
  const result = searchUnits({
    query: body.data.query,
    search: UNIT_FACET_IDS,
    display: UNIT_FACET_IDS,
    currentOnly: false
  })
  return c.json({ data: result.units, meta: { total: result.total } })
})
