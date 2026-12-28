import { Hono } from 'hono'
import { z } from 'zod'

import { loginFromEmail } from '../../shared/activities'
import { type AuthContext, authenticate, type AuthEnv } from '../utils/authenticate-user'
import { authorizeAdministrator, authorizeModule } from '../utils/authorize-role'
import { BulkDocxError } from '../utils/bulk/docx'
import { previewMessage, previewQuery } from '../utils/bulk/preview'
import { BulkOperationDefinitionSchema, BulkQueryError } from '../utils/bulk/query'
import { listBulkReports } from '../utils/bulk/reports'
import { BulkExecutionError, executeBulkOperation as runBulkOperation } from '../utils/bulk/send'
import {
  BulkOperationsError,
  createBulkOperation as insertBulkOperation,
  CreateBulkOperationBodySchema,
  deleteBulkOperation as removeBulkOperation,
  getBulkOperation as readBulkOperation,
  listBulkOperations as queryBulkOperations,
  PatchBulkOperationBodySchema,
  updateBulkOperation
} from '../utils/bulk/store'
import { jsonDomainError, parseJsonBody } from '../utils/http-body'

const PreviewQueryBodySchema = z.object({
  definition: BulkOperationDefinitionSchema,
  bulkOperationId: z.string().trim().min(1).optional(),
  offset: z.number().int().nonnegative().optional()
})

const PreviewMessageBodySchema = z.object({
  definition: BulkOperationDefinitionSchema,
  id_bail: z.string().trim().min(1),
  bulkOperationId: z.string().trim().min(1).optional(),
  nodeId: z.string().trim().min(1).optional()
})

const ExecuteBodySchema = z
  .object({
    mode: z.enum(['send', 'apply_without_send']),
    clientCommandId: z.string().trim().min(1)
  })
  .strict()

export async function previewBulkQuery(c: AuthContext) {
  const parsed = await parseJsonBody(c, PreviewQueryBodySchema, 'Invalid JSON body')
  if (!parsed.ok) return parsed.response
  try {
    return c.json({
      data: previewQuery({
        definition: parsed.data.definition,
        bulkOperationId: parsed.data.bulkOperationId,
        offset: parsed.data.offset
      })
    })
  } catch (error) {
    if (error instanceof BulkQueryError) return jsonDomainError(c, error)
    console.error('[bulk.preview.query]', error)
    return c.json(
      {
        error: {
          code: 'internal_error',
          message: 'Prévisualisation impossible'
        }
      },
      500
    )
  }
}

export async function previewBulkMessage(c: AuthContext) {
  const parsed = await parseJsonBody(c, PreviewMessageBodySchema, 'Invalid JSON body')
  if (!parsed.ok) return parsed.response
  try {
    return c.json({
      data: await previewMessage({
        definition: parsed.data.definition,
        id_bail: parsed.data.id_bail,
        bulkOperationId: parsed.data.bulkOperationId,
        nodeId: parsed.data.nodeId
      })
    })
  } catch (error) {
    if (error instanceof BulkQueryError) return jsonDomainError(c, error)
    if (error instanceof BulkDocxError) {
      return c.json({ error: { code: 'preview_failed', message: error.message } }, 400)
    }
    console.error('[bulk.preview.message]', error)
    return c.json(
      {
        error: {
          code: 'internal_error',
          message: 'Prévisualisation impossible'
        }
      },
      500
    )
  }
}

export function listBulkOperations(c: AuthContext) {
  return c.json({ data: queryBulkOperations() })
}

export async function createBulkOperation(c: AuthContext) {
  const user = c.get('user')
  const parsed = await parseJsonBody(c, CreateBulkOperationBodySchema, 'Invalid JSON body')
  if (!parsed.ok) return parsed.response
  try {
    return c.json({ data: insertBulkOperation(loginFromEmail(user.email), parsed.data) }, 201)
  } catch (error) {
    if (error instanceof BulkOperationsError) return jsonDomainError(c, error)
    console.error('[bulk.create]', error)
    return c.json({ error: { code: 'internal_error', message: 'Création impossible' } }, 500)
  }
}

export function listBulkOperationReports(c: AuthContext) {
  const id = c.req.param('id')!
  if (!readBulkOperation(id)) {
    return c.json({ error: { code: 'not_found', message: 'Bulk operation not found' } }, 404)
  }
  return c.json({ data: listBulkReports(id) })
}

export function getBulkOperation(c: AuthContext) {
  const bulkOperation = readBulkOperation(c.req.param('id')!)
  if (!bulkOperation) {
    return c.json({ error: { code: 'not_found', message: 'Bulk operation not found' } }, 404)
  }
  return c.json({ data: bulkOperation })
}

export async function patchBulkOperation(c: AuthContext) {
  const user = c.get('user')
  const parsed = await parseJsonBody(c, PatchBulkOperationBodySchema, 'Invalid JSON body')
  if (!parsed.ok) return parsed.response
  try {
    return c.json({
      data: updateBulkOperation(c.req.param('id')!, loginFromEmail(user.email), parsed.data)
    })
  } catch (error) {
    if (error instanceof BulkOperationsError) return jsonDomainError(c, error)
    console.error('[bulk.patch]', error)
    return c.json(
      {
        error: { code: 'internal_error', message: 'Enregistrement impossible' }
      },
      500
    )
  }
}

export function deleteBulkOperation(c: AuthContext) {
  try {
    return c.json({
      data: removeBulkOperation(c.req.param('id')!)
    })
  } catch (error) {
    if (error instanceof BulkOperationsError) return jsonDomainError(c, error)
    console.error('[bulk.delete]', error)
    return c.json({ error: { code: 'internal_error', message: 'Suppression impossible' } }, 500)
  }
}

export async function executeBulkOperation(c: AuthContext) {
  const user = c.get('user')
  const parsed = await parseJsonBody(c, ExecuteBodySchema, 'Invalid JSON body')
  if (!parsed.ok) return parsed.response
  try {
    return c.json({
      data: await runBulkOperation(user.email, c.req.param('id')!, parsed.data)
    })
  } catch (error) {
    if (error instanceof BulkExecutionError) return jsonDomainError(c, error)
    console.error('[bulk.execute]', error)
    return c.json({ error: { code: 'internal_error', message: 'Envoi impossible' } }, 500)
  }
}

export const bulk = new Hono<AuthEnv>()

bulk.use('*', authenticate, authorizeModule('bulk'))
bulk.post('/preview/query', previewBulkQuery)
bulk.post('/preview/message', previewBulkMessage)
bulk.get('/', listBulkOperations)
bulk.post('/', createBulkOperation)
bulk.get('/:id/reports', listBulkOperationReports)
bulk.get('/:id', getBulkOperation)
bulk.patch('/:id', patchBulkOperation)
bulk.delete('/:id', deleteBulkOperation)
bulk.post('/:id/execute', authorizeAdministrator, executeBulkOperation)
