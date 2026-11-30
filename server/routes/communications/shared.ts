import { z } from 'zod'

import type { Activity, ActivityContext } from '../../../shared/activities'
import { businessModuleForActivityContext } from '../../../shared/modules'
import { get_activity } from '../../utils/activities/rows'
import type { AuthContext } from '../../utils/authenticate-user'
import { userCanAccessModule } from '../../utils/authorize-role'
import { next_status_timestamp } from '../../utils/communications/parsing'
import {
  claim_outbound_dispatch,
  CommunicationsError,
  DISPATCH_RETRY_AFTER_SECONDS,
  release_outbound_dispatch
} from '../../utils/communications/storage'
import { settle_delivery } from '../../utils/delivery-status'
import { readJsonBody } from '../../utils/http-body'

const communicationsErrorStatus = (error: CommunicationsError): 400 | 403 | 404 | 409 =>
  error.code === 'forbidden'
    ? 403
    : error.code === 'not_found'
      ? 404
      : error.code === 'conflict'
        ? 409
        : 400

export function requireIdempotencyKey(c: AuthContext): string | Response {
  const idempotencyKey = c.req.header('Idempotency-Key')?.trim() ?? ''
  if (!z.uuid().safeParse(idempotencyKey).success) {
    return c.json(
      { error: { code: 'invalid_idempotency_key', message: 'Idempotency-Key UUID requis' } },
      400
    )
  }
  return idempotencyKey
}

export async function parseValidatedBody<T>(
  c: AuthContext,
  schema: z.ZodType<T>
): Promise<T | Response> {
  const raw = await readJsonBody(c)
  if (!raw.ok) return raw.response
  const parsed = schema.safeParse(raw.data)
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: 'invalid_body',
          message: parsed.error.issues.map((issue) => issue.message).join('; ')
        }
      },
      400
    )
  }
  return parsed.data
}

export function assertModuleAccess(c: AuthContext, contexte: ActivityContext): Response | null {
  if (!userCanAccessModule(c.get('user'), businessModuleForActivityContext(contexte))) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  return null
}

export function claimOrRespondDispatch(c: AuthContext, activity: Activity): Response | null {
  const dispatch = claim_outbound_dispatch(activity.id)
  const current = get_activity(activity.id) ?? activity
  if (dispatch === 'pending') {
    c.header('Retry-After', String(DISPATCH_RETRY_AFTER_SECONDS))
    return c.json(
      {
        error: { code: 'dispatch_pending', message: 'Envoi déjà en cours, réessayez plus tard' },
        data: current
      },
      503
    )
  }
  if (dispatch === 'not_queued') return c.json({ data: current }, 201)
  return null
}

export function respondDispatchFailure(
  c: AuthContext,
  params: {
    activity: Activity
    type: Parameters<typeof settle_delivery>[0]['type']
    error: unknown
    isProviderError: (
      error: unknown
    ) => error is { code: string; message: string; retryable: boolean }
    fallbackMessage: string
    logUnexpected: () => void
    includeReason?: boolean
  }
): Response {
  const { activity, type, error, isProviderError, fallbackMessage, logUnexpected, includeReason } =
    params
  if (!isProviderError(error) || error.retryable) {
    release_outbound_dispatch(activity.id)
    if (!isProviderError(error)) logUnexpected()
    c.header('Retry-After', String(DISPATCH_RETRY_AFTER_SECONDS))
    return c.json(
      {
        error: {
          code: isProviderError(error) ? error.code : 'provider_unavailable',
          message: error instanceof Error ? error.message : fallbackMessage
        },
        data: activity
      },
      503
    )
  }
  const failed = settle_delivery({
    activity_id: activity.id,
    type,
    statut: 'failed',
    ...(includeReason ? { reason: error.message } : {}),
    occurred_at: next_status_timestamp(activity)
  }).activity
  return c.json({ error: { code: error.code, message: error.message }, data: failed }, 502)
}

export function respondCommunicationsError(c: AuthContext, error: unknown): Response {
  if (error instanceof CommunicationsError) {
    return c.json(
      { error: { code: error.code, message: error.message } },
      communicationsErrorStatus(error)
    )
  }
  throw error
}
