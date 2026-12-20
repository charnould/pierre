import type { Context } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod'

import { type ActivityListItem, actorToken } from '../../shared/activities'
import { readRepaymentCaseFile } from '../../shared/repayment-case-file'
import { defaultPhase } from '../../shared/repayment-phases'
import { isMentionRunning } from '../utils/activities/mention-runner'
import { listActivities } from '../utils/activities/query'
import { authenticate, type AuthEnv } from '../utils/authenticate-user'
import { authorizeModule } from '../utils/authorize-role'
import { listLedgerMovements } from '../utils/ledger/query'
import {
  renderRepaymentDocument,
  RepaymentDocumentError,
  RepaymentDocumentRequestSchema
} from '../utils/repayment-documents'
import { readSetupBytes, repaymentPhases } from '../utils/setup-store'

const RepaymentTimelineQuery = z
  .object({
    id_bail: z.string().trim().min(1).max(256)
  })
  .strict()

const parseQuery = (url: string) => {
  const params = new URL(url).searchParams
  if (
    params.getAll('id_bail').length !== 1 ||
    [...params.keys()].some((key) => key !== 'id_bail')
  ) {
    return null
  }
  const parsed = RepaymentTimelineQuery.safeParse({
    id_bail: params.get('id_bail')
  })
  return parsed.success ? parsed.data : null
}

const openActions = (activities: ActivityListItem[]): ActivityListItem[] =>
  activities.filter((activity) => activity.type === 'tache' && activity.status === 'ouvert')

export const listRepayment = (c: Context<AuthEnv>) => {
  const user = c.get('user')

  const query = parseQuery(c.req.url)
  if (!query) {
    return c.json(
      { error: { code: 'invalid_query', message: 'A single id_bail is required' } },
      400
    )
  }

  const { id_bail } = query
  let movements: Record<string, unknown>[] = []
  let notifications: ActivityListItem[] = []
  let openActionEvents: ActivityListItem[] = []
  const errors = {
    movements: false,
    notifications: false,
    openActions: false
  }

  try {
    movements = listLedgerMovements(id_bail).data
  } catch (error) {
    console.error('[repayment.movements]', id_bail, error)
    errors.movements = true
  }
  try {
    notifications = listActivities(actorToken(user.email), {
      module: 'impayes',
      targetRef: id_bail,
      all: true
    })
    openActionEvents = openActions(notifications)
  } catch (error) {
    console.error('[repayment.activities]', id_bail, error)
    errors.notifications = true
    errors.openActions = true
  }

  return c.json({
    data: { movements, notifications, openActionEvents },
    errors,
    agentBusy: isMentionRunning('impayes', id_bail)
  })
}

export const exportRepaymentDocument = async (c: Context<AuthEnv>) => {
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: { code: 'invalid_body', message: 'Dossier illisible.' } }, 400)
  }
  const parsed = RepaymentDocumentRequestSchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: { code: 'invalid_body', message: 'Dossier illisible.' } }, 400)
  }
  const caseFile = readRepaymentCaseFile(parsed.data.dossier)
  if (!caseFile.ok) {
    return c.json({ error: { code: 'invalid_body', message: 'Dossier illisible.' } }, 400)
  }
  const template = readSetupBytes(`repayment/${parsed.data.document}.docx`)
  if (!template) {
    return c.json(
      { error: { code: 'missing_template', message: 'Déposez le modèle Word correspondant.' } },
      400
    )
  }
  try {
    const rendered = await renderRepaymentDocument({
      document: parsed.data.document,
      format: parsed.data.format,
      caseFile: caseFile.value,
      template,
      email: c.get('user').email,
      chronology: parsed.data.chronologie,
      stage: defaultPhase(repaymentPhases())
    })
    const copy = new ArrayBuffer(rendered.bytes.byteLength)
    new Uint8Array(copy).set(rendered.bytes)
    return new Response(new Blob([copy]), {
      headers: {
        'content-type': rendered.mimeType,
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(rendered.filename)}`
      }
    })
  } catch (error) {
    if (error instanceof RepaymentDocumentError) {
      return c.json({ error: { code: 'invalid_template', message: error.message } }, 400)
    }
    throw error
  }
}

export const repayment = new Hono<AuthEnv>()

repayment.get('/', authenticate, authorizeModule('repayment'), listRepayment)
repayment.post('/documents', authenticate, authorizeModule('repayment'), exportRepaymentDocument)
