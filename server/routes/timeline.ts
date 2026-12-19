import { Hono } from 'hono'

import { isCivilDate } from '../../shared/activities'
import type { TimelineAnchor } from '../../shared/timeline'
import { authenticate, type AuthEnv } from '../utils/authenticate-user'
import { activityModulesForUser, userCanAccessModule } from '../utils/authorize-role'
import { readDatastore } from '../utils/datastore-db'
import { getTimeline, resolveLeaseIdForClient } from '../utils/timeline'
import { authorizeTimelineGrantCall, findTimelineGrant } from '../utils/vm-registry'

const MAX_ID_LENGTH = 256
const ANCHOR_PARAMS = [
  ['id_bail', 'bail'],
  ['id_reclamation', 'reclamation'],
  ['id_lot', 'lot']
] as const
const ALLOWED_QUERY_PARAMS = new Set(['id_bail', 'id_reclamation', 'id_lot', 'comptes', 'depuis'])
const ALLOWED_DESKTOP_QUERY_PARAMS = new Set([
  'id_bail',
  'id_reclamation',
  'id_lot',
  'id_client',
  'comptes',
  'depuis'
])
const PROXY_HEADERS = ['x-forwarded-for', 'forwarded', 'x-real-ip', 'via'] as const

export type ParsedTimelineQuery =
  | { ok: true; anchor: TimelineAnchor; comptes?: '0' | '1'; depuis?: string }
  | { ok: false; message: string }

type ParsedDesktopTimelineQuery =
  | {
      ok: true
      anchor?: TimelineAnchor
      id_client?: string
      comptes?: '0' | '1'
      depuis?: string
    }
  | { ok: false; message: string }

const validateCommonOptions = (
  searchParams: URLSearchParams
): { ok: true; comptes?: '0' | '1'; depuis?: string } | { ok: false; message: string } => {
  const rawComptes = searchParams.get('comptes')
  if (rawComptes !== null && rawComptes !== '0' && rawComptes !== '1') {
    return { ok: false, message: "comptes must be '0' or '1'" }
  }
  const rawDepuis = searchParams.get('depuis')
  if (rawDepuis !== null) {
    const trimmed = rawDepuis.trim()
    if (!isCivilDate(trimmed)) {
      return { ok: false, message: 'depuis must be a valid YYYY-MM-DD date' }
    }
    return {
      ok: true,
      ...(rawComptes !== null ? { comptes: rawComptes } : {}),
      depuis: trimmed
    }
  }
  return {
    ok: true,
    ...(rawComptes !== null ? { comptes: rawComptes } : {})
  }
}

export const parseTimelineQuery = (searchParams: URLSearchParams): ParsedTimelineQuery => {
  const seen = new Set<string>()
  for (const key of searchParams.keys()) {
    if (!ALLOWED_QUERY_PARAMS.has(key)) {
      return { ok: false, message: `Unknown query parameter: ${key}` }
    }
    if (seen.has(key)) {
      return { ok: false, message: `Duplicate query parameter: ${key}` }
    }
    seen.add(key)
  }

  let anchor: TimelineAnchor | null = null
  for (const [param, type] of ANCHOR_PARAMS) {
    const raw = searchParams.get(param)
    if (raw === null) continue
    if (anchor !== null) {
      return {
        ok: false,
        message: 'Provide exactly one of id_bail, id_reclamation, or id_lot'
      }
    }
    const id = raw.trim()
    if (!id) return { ok: false, message: `${param} must not be empty` }
    if (id.length > MAX_ID_LENGTH) {
      return { ok: false, message: `${param} must be at most ${MAX_ID_LENGTH} characters` }
    }
    anchor = { type, id }
  }
  if (!anchor) {
    return { ok: false, message: 'One of id_bail, id_reclamation, or id_lot is required' }
  }

  const opts = validateCommonOptions(searchParams)
  if (!opts.ok) return opts
  return {
    ok: true,
    anchor,
    ...(opts.comptes !== undefined ? { comptes: opts.comptes } : {}),
    ...(opts.depuis !== undefined ? { depuis: opts.depuis } : {})
  }
}

const parseDesktopTimelineQuery = (searchParams: URLSearchParams): ParsedDesktopTimelineQuery => {
  const seen = new Set<string>()
  for (const key of searchParams.keys()) {
    if (!ALLOWED_DESKTOP_QUERY_PARAMS.has(key)) {
      return { ok: false, message: `Unknown query parameter: ${key}` }
    }
    if (seen.has(key)) {
      return { ok: false, message: `Duplicate query parameter: ${key}` }
    }
    seen.add(key)
  }

  let anchor: TimelineAnchor | undefined
  let idClient: string | undefined
  let count = 0

  for (const [param, type] of ANCHOR_PARAMS) {
    const raw = searchParams.get(param)
    if (raw === null) continue
    count += 1
    const id = raw.trim()
    if (!id) return { ok: false, message: `${param} must not be empty` }
    if (id.length > MAX_ID_LENGTH) {
      return { ok: false, message: `${param} must be at most ${MAX_ID_LENGTH} characters` }
    }
    anchor = { type, id }
  }

  const rawClient = searchParams.get('id_client')
  if (rawClient !== null) {
    count += 1
    const id = rawClient.trim()
    if (!id) return { ok: false, message: 'id_client must not be empty' }
    if (id.length > MAX_ID_LENGTH) {
      return { ok: false, message: `id_client must be at most ${MAX_ID_LENGTH} characters` }
    }
    idClient = id
  }

  if (count === 0) {
    return {
      ok: false,
      message: 'One of id_bail, id_reclamation, id_lot, or id_client is required'
    }
  }
  if (count > 1) {
    return {
      ok: false,
      message: 'Provide only one of id_bail, id_reclamation, id_lot, or id_client'
    }
  }

  const opts = validateCommonOptions(searchParams)
  if (!opts.ok) return opts
  return {
    ok: true,
    ...(anchor ? { anchor } : {}),
    ...(idClient ? { id_client: idClient } : {}),
    ...(opts.comptes !== undefined ? { comptes: opts.comptes } : {}),
    ...(opts.depuis !== undefined ? { depuis: opts.depuis } : {})
  }
}

function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null
  const trimmed = header.trim()
  if (trimmed.toLowerCase() === 'bearer') return ''
  if (trimmed.slice(0, 7).toLowerCase() !== 'bearer ') return null
  return trimmed.slice(7).trim()
}

export const timeline = new Hono<AuthEnv>()

timeline.get(
  '/',
  async (c, next) => {
    const bearer = extractBearerToken(c.req.header('authorization'))
    if (bearer === null) return authenticate(c, next)

    if (PROXY_HEADERS.some((header) => c.req.header(header) !== undefined)) {
      return c.json(
        { error: { code: 'forbidden', message: 'Direct internal access required' } },
        403
      )
    }
    const grant = findTimelineGrant(bearer)
    if (!grant) {
      return c.json({ error: { code: 'unauthorized', message: 'Authentication required' } }, 401)
    }
    const parsed = parseTimelineQuery(new URL(c.req.url).searchParams)
    if (!parsed.ok) {
      return c.json({ error: { code: 'invalid_query', message: parsed.message } }, 400)
    }
    const decision = authorizeTimelineGrantCall(grant, parsed.anchor)
    if (!decision.ok) {
      return c.json({ error: { code: decision.code, message: decision.message } }, decision.status)
    }
    const result = getTimeline(readDatastore().db, {
      anchor: parsed.anchor,
      includeLedger: grant.allowLedger && parsed.comptes === '1',
      allowedModules: grant.allowedContexts,
      since: parsed.depuis
    })
    if (!result) {
      return c.json({ error: { code: 'not_found', message: 'Target not found' } }, 404)
    }
    return c.json(result, 200, { 'Cache-Control': 'private, no-store' })
  },
  (c) => {
    const parsed = parseDesktopTimelineQuery(new URL(c.req.url).searchParams)
    if (!parsed.ok) {
      return c.json({ error: { code: 'invalid_query', message: parsed.message } }, 400)
    }

    const db = readDatastore().db
    let anchor = parsed.anchor
    if (!anchor && parsed.id_client) {
      const resolved = resolveLeaseIdForClient(db, parsed.id_client)
      if (!resolved) {
        return c.json({ error: { code: 'not_found', message: 'Target not found' } }, 404)
      }
      anchor = { type: 'bail', id: resolved }
    }
    if (!anchor) {
      return c.json({ error: { code: 'not_found', message: 'Target not found' } }, 404)
    }

    const user = c.get('user')
    const includeLedger = userCanAccessModule(user, 'repayment') && parsed.comptes !== '0'
    const allowedModules = new Set(activityModulesForUser(user))
    const result = getTimeline(db, {
      anchor,
      includeLedger,
      allowedModules,
      since: parsed.depuis,
      includeDesktopMeta: true
    })
    if (!result) {
      return c.json({ error: { code: 'not_found', message: 'Target not found' } }, 404)
    }

    return c.json(result, 200, { 'Cache-Control': 'private, no-store' })
  }
)
