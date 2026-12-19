import { z } from 'zod'

export const CreateOttoTokenBody = z
  .object({
    name: z.string().trim().min(1, 'Le nom du jeton est requis.').max(100)
  })
  .strict()

export type CreateOttoTokenBody = z.infer<typeof CreateOttoTokenBody>

export const OttoTokenSummary = z
  .object({
    id: z.string(),
    name: z.string(),
    prefix: z.string(),
    createdAt: z.string(),
    lastUsedAt: z.string().nullable()
  })
  .strict()

export type OttoTokenSummary = z.infer<typeof OttoTokenSummary>

export const CreateOttoTokenResponse = z
  .object({
    token: z.string(),
    summary: OttoTokenSummary
  })
  .strict()

export type CreateOttoTokenResponse = z.infer<typeof CreateOttoTokenResponse>
