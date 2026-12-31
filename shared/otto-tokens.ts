import { z } from 'zod'

const OTTO_TOKEN_ACCESSES = ['push', 'pull', 'all'] as const
export type OttoTokenAccess = (typeof OTTO_TOKEN_ACCESSES)[number]

export const CreateOttoTokenBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Le nom du jeton est requis.').max(100),
    access: z.enum(OTTO_TOKEN_ACCESSES).optional().default('all')
  })
  .strict()

export type OttoTokenSummary = {
  id: string
  name: string
  prefix: string
  access: OttoTokenAccess
  createdAt: string
  lastUsedAt: string | null
}

export type CreateOttoTokenResponse = {
  token: string
  summary: OttoTokenSummary
}
