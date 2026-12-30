import { z } from 'zod'

import {
  ACTIVITY_CHANGE_FIELDS,
  ACTIVITY_MODULES,
  type ActivityModule,
  type ActivityType,
  ACTOR_HANDLE_RE,
  COMMUNICATION_CHANNELS,
  isCivilDate,
  isValidActor,
  type TaskStatus
} from '../../../shared/activities'
import { RepaymentCaseFileSchema } from '../../../shared/repayment-case-file'

const nonEmptyText = z.string().trim().min(1)
const actorHandle = z.string().regex(ACTOR_HANDLE_RE, 'Jeton acteur invalide')
const civilDate = z.string().refine(isCivilDate, { message: 'Date civile invalide' })

const HistoricalStageSchema = z
  .object({
    etape: nonEmptyText,
    date: civilDate,
    note: z.string().trim().min(1).optional()
  })
  .strict()

const OccurredAtSchema = z
  .string()
  .trim()
  .refine(
    (value) =>
      isCivilDate(value) ||
      (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) &&
        !Number.isNaN(Date.parse(value))),
    { message: 'Horodatage invalide' }
  )

export const CreateActivityInputSchema = z.discriminatedUnion('type', [
  z
    .object({
      module: z.enum(ACTIVITY_MODULES),
      targetRef: nonEmptyText,
      type: z.literal('note'),
      content: nonEmptyText,
      occurredAt: OccurredAtSchema.optional(),
      recipients: z.array(nonEmptyText).optional(),
      idempotencyKey: nonEmptyText.nullable().optional()
    })
    .strict(),
  z
    .object({
      module: z.enum(ACTIVITY_MODULES),
      targetRef: nonEmptyText,
      type: z.literal('tache'),
      status: z.enum(['ouvert', 'termine']).optional(),
      subject: nonEmptyText,
      dueOn: civilDate.nullable().optional(),
      assignees: z.array(nonEmptyText).optional(),
      content: z.string().nullable().optional(),
      result: z.string().nullable().optional(),
      recipients: z.array(nonEmptyText).optional(),
      idempotencyKey: nonEmptyText.nullable().optional()
    })
    .strict()
    .superRefine((data, ctx) => {
      if ((data.status ?? 'ouvert') === 'ouvert') {
        if (!data.dueOn) {
          ctx.addIssue({
            code: 'custom',
            path: ['dueOn'],
            message: 'Une tâche ouverte requiert une date d’échéance'
          })
        }
        if (!data.assignees || data.assignees.length === 0) {
          ctx.addIssue({
            code: 'custom',
            path: ['assignees'],
            message: 'Une tâche ouverte requiert au moins un assigné'
          })
        }
      }
    }),
  z
    .object({
      module: z.enum(ACTIVITY_MODULES),
      targetRef: nonEmptyText,
      type: z.literal('changement'),
      field: z.enum(ACTIVITY_CHANGE_FIELDS),
      after: z.union([z.null(), z.string(), z.array(z.string())]),
      content: z.string().nullable().optional(),
      occurredAt: OccurredAtSchema.optional(),
      idempotencyKey: nonEmptyText.nullable().optional()
    })
    .strict(),
  z
    .object({
      module: z.literal('impayes'),
      targetRef: nonEmptyText,
      type: z.literal('dossier_impayes'),
      caseFile: RepaymentCaseFileSchema,
      historicalStages: z.array(HistoricalStageSchema).optional(),
      recipients: z.array(nonEmptyText).optional(),
      idempotencyKey: nonEmptyText.nullable().optional()
    })
    .strict(),
  z
    .object({
      module: z.enum(ACTIVITY_MODULES),
      targetRef: nonEmptyText,
      type: z.literal('brouillon_ia'),
      subject: nonEmptyText,
      content: z.string(),
      competence: nonEmptyText,
      mission: z.enum(['reponse', 'synthese', 'autre']),
      channel: z.enum(COMMUNICATION_CHANNELS).nullable().optional(),
      idempotencyKey: nonEmptyText.nullable().optional()
    })
    .strict()
])

export type CreateActivityInput = z.infer<typeof CreateActivityInputSchema>

export const VmCreateActivityInputSchema = z
  .discriminatedUnion('type', [
    z
      .object({
        type: z.literal('note'),
        module: z.enum(ACTIVITY_MODULES).optional(),
        targetRef: nonEmptyText.optional(),
        content: nonEmptyText
      })
      .strict(),
    z
      .object({
        type: z.literal('tache'),
        module: z.enum(ACTIVITY_MODULES).optional(),
        targetRef: nonEmptyText.optional(),
        subject: nonEmptyText,
        dueOn: civilDate,
        assignees: z.array(nonEmptyText).min(1).optional(),
        content: z.string().nullable().optional()
      })
      .strict()
  ])
  .refine((data) => Boolean(data.module) === Boolean(data.targetRef), {
    message: 'module and targetRef must be provided together'
  })

export const ActivityPatchInputSchema = z.discriminatedUnion('operation', [
  z
    .object({
      operation: z.literal('editNote'),
      content: nonEmptyText
    })
    .strict(),
  z
    .object({
      operation: z.literal('updateTask'),
      subject: nonEmptyText,
      assignees: z.array(nonEmptyText).min(1),
      dueOn: civilDate,
      content: z.string().nullable().optional()
    })
    .strict(),
  z
    .object({
      operation: z.literal('completeTask'),
      result: z.string().optional()
    })
    .strict(),
  z
    .object({
      operation: z.literal('reopenTask'),
      assignees: z.array(nonEmptyText).min(1),
      dueOn: civilDate,
      content: z.string().nullable().optional()
    })
    .strict(),
  z
    .object({
      operation: z.literal('ignoreTask'),
      reason: z.string().optional()
    })
    .strict(),
  z
    .object({
      operation: z.literal('saveRepaymentCaseFile'),
      caseFile: RepaymentCaseFileSchema,
      historicalStages: z.array(HistoricalStageSchema).optional()
    })
    .strict(),
  z
    .object({
      operation: z.literal('transitionRepaymentCaseFile'),
      status: z.enum(['finalise', 'cloture'])
    })
    .strict(),
  z
    .object({
      operation: z.literal('updateAiDraft'),
      content: z.string().optional(),
      status: z.literal('finalise').optional()
    })
    .strict()
    .refine((data) => data.content !== undefined || data.status !== undefined, {
      message: 'At least one field (content or status) is required'
    }),
  z
    .object({
      operation: z.literal('evaluateAiDraft'),
      score: z.number().int().min(1).max(5).nullable(),
      comment: z.string().nullable().optional()
    })
    .strict(),
  z
    .object({
      operation: z.literal('setMentionRead'),
      read: z.boolean()
    })
    .strict(),
  z
    .object({
      operation: z.literal('setBoost'),
      emoji: z.string().trim().max(16).nullable()
    })
    .strict(),
  z
    .object({
      operation: z.literal('setBoostRead'),
      reactor: actorHandle,
      read: z.boolean()
    })
    .strict(),
  z
    .object({
      operation: z.literal('reportAiNote'),
      reason: z.string().trim().max(500).optional()
    })
    .strict(),
  z
    .object({
      operation: z.literal('unreportAiNote')
    })
    .strict()
])

export type ActivityPatchInput = z.infer<typeof ActivityPatchInputSchema>

export const TrustedAuthorSchema = z.string().refine(isValidActor, {
  message: 'Jeton auteur invalide'
})

export type ListActivitiesOptions = {
  modules?: ActivityModule[]
  visibleTargetRefs?: Partial<Record<'collectes' | 'automatisations', string[]>>
  module?: ActivityModule
  targetRef?: string
  inbox?: boolean
  unreadOnly?: boolean
  authors?: string[]
  id_client?: string
  id_bail?: string
  id_lot?: string
  id_reclamation?: string
  type?: ActivityType
  taskStatus?: TaskStatus
  assignee?: 'me' | 'other'
  createdBy?: 'me'
  order?: 'due_asc'
  limit?: number
  offset?: number
  all?: boolean
}

export class ActivitiesError extends Error {
  readonly code: 'not_found' | 'forbidden' | 'invalid_body' | 'conflict'

  constructor(
    message: string,
    code: 'not_found' | 'forbidden' | 'invalid_body' | 'conflict' = 'invalid_body'
  ) {
    super(message)
    this.code = code
    this.name = 'ActivitiesError'
  }
}
