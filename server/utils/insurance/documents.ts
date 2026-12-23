import { chmodSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { datastorePaths, resolvePathWithin } from '../paths'

const SAFE_PIECE_ID_RE = /^[a-z0-9-]+$/

function insuranceDocumentsDir(): string {
  return join(datastorePaths().root, 'insurance-documents')
}

function resolveDocumentPath(pieceId: string): string | null {
  const clean = pieceId.trim().replace(/\.pdf$/i, '')
  if (!SAFE_PIECE_ID_RE.test(clean)) return null
  try {
    return resolvePathWithin(insuranceDocumentsDir(), `${clean}.pdf`)
  } catch {
    return null
  }
}

export function readInsuranceDocument(pieceId: string): ReturnType<typeof Bun.file> | null {
  const path = resolveDocumentPath(pieceId)
  if (!path || !existsSync(path)) return null
  return Bun.file(path)
}

export async function writeInsuranceDocument(pieceId: string, bytes: Uint8Array): Promise<void> {
  const path = resolveDocumentPath(pieceId)
  if (!path) throw new Error(`Identifiant de pièce assurance invalide : ${pieceId}`)
  const dir = insuranceDocumentsDir()
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  await Bun.write(path, bytes)
  chmodSync(path, 0o600)
}
