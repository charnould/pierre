import { z } from 'zod'

import { type Capability, type ChatbotAccess, STATIC_CAPABILITIES } from '../../shared/access'
import { TRACE_MODES } from '../../shared/chat'
import { type BusinessModuleId, isBusinessModuleId } from '../../shared/modules'

const BusinessModuleIdSchema = z.custom<BusinessModuleId>(isBusinessModuleId)
const StaticCapabilitySchema = z.enum(STATIC_CAPABILITIES)
const SourceCapabilitySchema = z
  .string()
  .trim()
  .regex(/^source:\S.*$/u) as z.ZodType<`source:${string}`>

export const CapabilitySchema: z.ZodType<Capability> = z.union([
  StaticCapabilitySchema,
  SourceCapabilitySchema
])

const PUBLIC_FORBIDDEN_CAPABILITIES = new Set<string>([
  'records',
  'activities:write',
  'knowledge:internal'
])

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
  capabilities: z.array(CapabilitySchema),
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
    if (config.id === 'default') {
      if (config.access !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['access'],
          message: 'access is forbidden on default chatbot'
        })
      }
      if (config.attachments) {
        ctx.addIssue({
          code: 'custom',
          path: ['attachments'],
          message: 'attachments must be false on default chatbot'
        })
      }
      for (const [index, cap] of config.capabilities.entries()) {
        if (PUBLIC_FORBIDDEN_CAPABILITIES.has(cap)) {
          ctx.addIssue({
            code: 'custom',
            path: ['capabilities', index],
            message: `capability ${cap} is forbidden on default chatbot`
          })
        }
      }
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

// Reflects datastore database schema
const ReplySchema = z.object({
  conv_id: z.string(),
  config: ChatbotConfigSchema,
  role: z.enum(['assistant', 'user', 'system']).default('user'),
  content: z.string(),
  user_email: z.string().trim().toLowerCase().nullish().default(null)
})

// AI Context
export const AiContextSchema = ReplySchema.extend({
  conversation: z
    .array(
      z.object({
        role: z.enum(['assistant', 'user', 'system']),
        content: z.string()
      })
    )
    .default([])
})

export type User = z.infer<typeof UserSchema>
export type ChatbotConfig = z.infer<typeof ChatbotConfigSchema>
export type AiContext = z.infer<typeof AiContextSchema>
