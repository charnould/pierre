import { z } from 'zod'

const WORKFLOW_PAYLOAD_MARKER = '{{workflow-payload}}'

const AboutWorkflowPayloadSchema = z.union([
  z.object({ id_bail: z.string().trim().min(1) }).strict(),
  z.object({ id_lot: z.string().trim().min(1) }).strict()
])

const RepaymentWorkflowPayloadSchema = z
  .object({
    id_bail: z.string().trim().min(1),
    context: z.string().trim().min(1)
  })
  .strict()

const RepliesWorkflowPayloadSchema = z
  .object({
    id_reclamation: z.string().trim().min(1),
    context: z.string().trim().min(1)
  })
  .strict()

const RelocationWorkflowPayloadSchema = z
  .object({
    id_lot: z.string().trim().min(1),
    context: z.string().trim().min(1)
  })
  .strict()

export type WorkflowPayload =
  | z.infer<typeof AboutWorkflowPayloadSchema>
  | z.infer<typeof RepaymentWorkflowPayloadSchema>
  | z.infer<typeof RepliesWorkflowPayloadSchema>
  | z.infer<typeof RelocationWorkflowPayloadSchema>

const PAYLOAD_SCHEMAS: Record<string, z.ZodType<WorkflowPayload>> = {
  about: AboutWorkflowPayloadSchema,
  repayment: RepaymentWorkflowPayloadSchema,
  insurance: RepaymentWorkflowPayloadSchema,
  replies: RepliesWorkflowPayloadSchema,
  relocation: RelocationWorkflowPayloadSchema
}

export function parseWorkflowPayload(payload: unknown, skillId: string): WorkflowPayload | null {
  return PAYLOAD_SCHEMAS[skillId]?.safeParse(payload).data ?? null
}

export function injectWorkflowPayload(
  prompt: string,
  payload: Record<string, unknown> | null | undefined
): string {
  if (!payload) return prompt
  const compact = Object.fromEntries(
    Object.entries(payload).filter(
      ([, value]) => value !== null && value !== undefined && value !== ''
    )
  )
  if (Object.keys(compact).length === 0) return prompt
  const json = JSON.stringify(compact, null, 2)
  if (prompt.includes(WORKFLOW_PAYLOAD_MARKER))
    return prompt.replaceAll(WORKFLOW_PAYLOAD_MARKER, json)
  return [prompt.trim(), json].filter(Boolean).join('\n\n')
}

export const WORKFLOW_USER_PROMPT = 'Exécute la mission.'
