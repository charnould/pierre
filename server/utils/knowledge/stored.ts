import { z } from 'zod'

import {
  type KnowledgeSourceDocument,
  KnowledgeSourceDocumentSchema,
  KnowledgeVisibilitySchema
} from './catalog-schema'

const StoredSourceSchema = z
  .object({
    original_name: z.string(),
    file_type: z.enum(['csv', 'md', 'docx', 'xlsx', 'intake']),
    size_bytes: z.number(),
    content_hash: z.string().nullable(),
    file_hash: z.string().nullable().optional(),
    title: z.string(),
    description: z.string().nullable().optional(),
    sheet_name: z.string().nullable(),
    header_row: z.number().int().positive().nullable(),
    header_hash: z.string().nullable(),
    visibility: KnowledgeVisibilitySchema
  })
  .strict()

function storedSourceDocument(document: KnowledgeSourceDocument) {
  return StoredSourceSchema.parse({
    original_name: document.originalName,
    file_type: document.fileType,
    size_bytes: document.sizeBytes,
    content_hash: document.contentHash,
    ...(document.fileHash !== null ? { file_hash: document.fileHash } : {}),
    title: document.title,
    ...(document.description ? { description: document.description } : {}),
    sheet_name: document.sheetName,
    header_row: document.headerRow,
    header_hash: document.headerHash,
    visibility: document.visibility
  })
}

export function parseStoredSourceDocument(raw: unknown): KnowledgeSourceDocument {
  const stored = StoredSourceSchema.parse(raw)
  return KnowledgeSourceDocumentSchema.parse({
    originalName: stored.original_name,
    fileType: stored.file_type,
    sizeBytes: stored.size_bytes,
    contentHash: stored.content_hash,
    fileHash: stored.file_hash ?? null,
    title: stored.title,
    ...(stored.description ? { description: stored.description } : {}),
    sheetName: stored.sheet_name,
    headerRow: stored.header_row,
    headerHash: stored.header_hash,
    visibility: stored.visibility
  })
}

export function stringifyStoredSourceDocument(document: KnowledgeSourceDocument): string {
  return JSON.stringify(storedSourceDocument(document))
}
