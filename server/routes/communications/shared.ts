import { z } from 'zod'

import type { Activity, ActivityModule } from '../../../shared/activities'
import { getActivity } from '../../utils/activities/rows'
import type { AuthContext } from '../../utils/authenticate-user'
import { userCanWriteActivityModule } from '../../utils/authorize-role'
import { nextStatusTimestamp } from '../../utils/communications/parsing'
import {
  claimOutboundDispatch,
  CommunicationsError,
  DISPATCH_RETRY_AFTER_SECONDS,
  releaseOutboundDispatch
} from '../../utils/communications/storage'
import { settleDelivery } from '../../utils/delivery-status'
import { jsonDomainError, parseJsonBody } from '../../utils/http-body'

export function requireIdempotencyKey(c: AuthContext): string | Response {
  const idempotencyKey = c.req.header('Idempotency-Key')?.trim() ?? ''
  if (!z.uuid().safeParse(idempotencyKey).success) {
    return c.json(
      {
        error: {
          code: 'invalid_idempotency_key',
          message: 'Idempotency-Key UUID requis'
        }
      },
      400
    )
  }
  return idempotencyKey
}

export async function parseValidatedBody<T>(
  c: AuthContext,
  schema: z.ZodType<T>
): Promise<T | Response> {
  const parsed = await parseJsonBody(c, schema)
  return parsed.ok ? parsed.data : parsed.response
}

export function assertModuleAccess(c: AuthContext, module: ActivityModule): Response | null {
  if (!userCanWriteActivityModule(c.get('user'), module)) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  return null
}

export function claimOrRespondDispatch(
  c: AuthContext,
  activity: Activity,
  replayed: boolean
): Response | null {
  const dispatch = claimOutboundDispatch(activity.id)
  const current = getActivity(activity.id) ?? activity
  if (dispatch === 'pending') {
    c.header('Retry-After', String(DISPATCH_RETRY_AFTER_SECONDS))
    return c.json(
      {
        error: {
          code: 'dispatch_pending',
          message: 'Envoi déjà en cours, réessayez plus tard'
        },
        data: current
      },
      503
    )
  }
  if (dispatch === 'not_queued') return c.json({ data: current }, replayed ? 200 : 201)
  return null
}

export function respondDispatchFailure(
  c: AuthContext,
  params: {
    activity: Activity
    type: Parameters<typeof settleDelivery>[0]['type']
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
    releaseOutboundDispatch(activity.id)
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
  const failed = settleDelivery({
    activity_id: activity.id,
    type,
    statut: 'failed',
    ...(includeReason ? { reason: error.message } : {}),
    occurred_at: nextStatusTimestamp(activity)
  }).activity
  return c.json({ error: { code: error.code, message: error.message }, data: failed }, 502)
}

export function respondCommunicationsError(c: AuthContext, error: unknown): Response {
  if (error instanceof CommunicationsError) return jsonDomainError(c, error)
  throw error
}
