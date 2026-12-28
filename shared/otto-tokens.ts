import { z } from 'zod'

export const CreateOttoTokenBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Le nom du jeton est requis.').max(100)
  })
  .strict()

export type OttoTokenSummary = {
  id: string
  name: string
  prefix: string
  createdAt: string
  lastUsedAt: string | null
}

export type CreateOttoTokenResponse = {
  token: string
  summary: OttoTokenSummary
}
