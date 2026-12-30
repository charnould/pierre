import { basename } from 'node:path'

import { z } from 'zod'

import type { KnowledgeVisibility } from '../../../shared/access'
import { DATASTORE_TABLES } from '../../../shared/core-data'

const Sha256HexSchema = z.string().regex(/^[a-f0-9]{64}$/)

export const KnowledgeVisibilitySchema: z.ZodType<KnowledgeVisibility> = z.enum([
  'public',
  'internal',
  'restricted'
])

export const KnowledgeSourceDocumentSchema = z
  .object({
    originalName: z
      .string()
      .trim()
      .min(1)
      .refine((name) => name === basename(name), {
        message: 'Invalid filename'
      }),
    fileType: z.enum(['csv', 'md', 'docx', 'xlsx', 'intake']),
    sizeBytes: z.number().int().nonnegative(),
    contentHash: Sha256HexSchema.nullable().default(null),
    fileHash: Sha256HexSchema.nullable().default(null),
    title: z.string().trim().min(1),
    description: z.string().trim().min(1).nullable().optional(),
    sheetName: z.string().trim().min(1).nullable().default(null),
    headerRow: z.number().int().positive().nullable().default(null),
    headerHash: Sha256HexSchema.nullable().default(null),
    visibility: KnowledgeVisibilitySchema.default('internal')
  })
  .strict()
  .superRefine((source, context) => {
    if (source.fileType === 'xlsx') {
      if (source.sheetName === null) {
        context.addIssue({
          code: 'custom',
          path: ['sheetName'],
          message: 'Spreadsheet sources require sheetName'
        })
      }
      if ((source.headerRow === null) !== (source.headerHash === null)) {
        context.addIssue({
          code: 'custom',
          path: ['headerRow'],
          message: 'Spreadsheet sources require both headerRow and headerHash, or neither'
        })
      }
      return
    }
    if (source.sheetName !== null || source.headerRow !== null || source.headerHash !== null) {
      context.addIssue({
        code: 'custom',
        path: ['sheetName'],
        message: 'Non-spreadsheet sources cannot set spreadsheet fields'
      })
    }
  })

export type KnowledgeSourceDocument = z.infer<typeof KnowledgeSourceDocumentSchema>
export type KnowledgeSourceDocumentInput = z.input<typeof KnowledgeSourceDocumentSchema>

export type KnowledgeSource = KnowledgeSourceDocument & {
  id: string
  createdAt: string
  updatedAt: string
}

export type KnowledgeCatalogSnapshot = {
  sources: KnowledgeSource[]
  fingerprint: string
}

const RESERVED_SYSTEM_NAMES = new Set([
  'activites',
  'documents',
  '_readme',
  '_build',
  '_sources',
  '_core_meta'
])

export function isReservedCoreDataTitle(title: string): boolean {
  return (DATASTORE_TABLES as readonly string[]).includes(title)
}

export function isReservedKnowledgeTitle(title: string): boolean {
  return isReservedCoreDataTitle(title) || RESERVED_SYSTEM_NAMES.has(title)
}
