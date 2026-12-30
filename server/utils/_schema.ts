import { z } from 'zod'

import type { ChatbotAccess } from '../../shared/access'
import { TRACE_MODES } from '../../shared/chat'
import { type BusinessModuleId, isBusinessModuleId } from '../../shared/modules'

const BusinessModuleIdSchema = z.custom<BusinessModuleId>(isBusinessModuleId)

export const ChatbotAccessSchema: z.ZodType<ChatbotAccess> = z.union([
  z.literal('all'),
  z.literal('admin'),
  z.object({ modules: z.array(BusinessModuleIdSchema).min(1) }).strict(),
  z.object({ profiles: z.array(z.string().trim().min(1)).min(1) }).strict()
])

export const UserSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  isAdministrator: z.boolean(),
  moduleIds: z.array(BusinessModuleIdSchema),
  profileId: z.string().trim().min(1).nullable()
})

const AGENT_FIELDS = {
  id: z.string(),
  display: z.string(),
  community_knowledge: z.boolean(),
  trace: z.enum(TRACE_MODES)
}

const chromeLines = z.array(z.string()).nullish()
const chromeDisclaimer = z.string().nullish()

const SHARED_CHATBOT_FIELDS = {
  ...AGENT_FIELDS,
  access: ChatbotAccessSchema.optional(),
  attachments: z.boolean(),
  greetings: chromeLines,
  examples: chromeLines,
  disclaimer: chromeDisclaimer
}

export const ChatbotConfigSchema = z
  .object(SHARED_CHATBOT_FIELDS)
  .strict()
  .superRefine((config, ctx) => {
    if (config.id === 'default' && config.access !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['access'],
        message: 'access is forbidden on default chatbot'
      })
    }
  })

export function isDefaultChatbotConfig(config: ChatbotConfig): boolean {
  return config.id === 'default'
}

function chromeList(value: string[] | null | undefined): string[] {
  return (value ?? []).map((line) => line.trim()).filter((line) => line.length > 0)
}

function chromeText(value: string | null | undefined): string | null {
  const text = value?.trim() ?? ''
  return text.length > 0 ? text : null
}

export function chatbotSiteFields(config: ChatbotConfig): {
  greetings: string[]
  examples: string[]
  disclaimer: string | null
} {
  return {
    greetings: chromeList(config.greetings),
    examples: chromeList(config.examples),
    disclaimer: chromeText(config.disclaimer)
  }
}

//
// Reflects datastore database schema
const ReplySchema = z.object({
  conv_id: z.string(),
  config: ChatbotConfigSchema,
  role: z.enum(['assistant', 'user', 'system']).default('user'),
  content: z.string(),
  user_email: z.string().trim().toLowerCase().nullish().default(null)
})

//
// Structured JSON LLM must output for each request
const AugmentedQuerySchema = z.object({
  lang: z.string(),
  contains_profanity: z.boolean(),
  bm25_keywords: z.array(z.string()),
  search_queries: z.array(z.string()),
  standalone_questions: z.array(z.string())
})

//
// AI Context
export const AiContextSchema = z.object({
  ...ReplySchema.extend({
    query: AugmentedQuerySchema.nullable().default(null)
  }).shape,
  ...z.object({
    chunks: z
      .object({
        community: z
          .array(z.object({ chunk_text: z.string(), chunk_file: z.string() }))
          .default([]),
        proprietary: z
          .array(z.object({ chunk_text: z.string(), chunk_file: z.string() }))
          .default([])
      })
      .default({ community: [], proprietary: [] }),
    custom_data: z.object({
      raw: z.array(z.string()),
      transformed: z.string().default('')
    }),
    conversation: z
      .array(
        z.object({
          role: z.enum(['assistant', 'user', 'system']),
          content: z.string()
        })
      )
      .default([])
  }).shape
})

export type User = z.infer<typeof UserSchema>
export type ChatbotConfig = z.infer<typeof ChatbotConfigSchema>
export type AiContext = z.infer<typeof AiContextSchema>
