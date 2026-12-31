import { basename } from 'node:path'

import type { IntakeAllowedMime } from '../../../shared/intakes'

export type IntakeSubmittedFile = {
  id_document: string
  champ: string
  nom_fichier: string
  type_mime: string
  taille_octets: number
}

export type IntakeFileRef = {
  id_document: string
  nom_fichier: string
}

export type IntakeUploadFile = {
  field: string
  filename: string
  mimeType: IntakeAllowedMime
  bytes: Uint8Array
}

/** Sniffs real MIME type from binary magic bytes — never trusts extension or Content-Type. */
export function sniffAllowedMime(bytes: Uint8Array): IntakeAllowedMime | null {
  if (bytes.byteLength >= 5) {
    // %PDF-
    if (
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    ) {
      return 'application/pdf'
    }
  }
  if (bytes.byteLength >= 3) {
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg'
    }
  }
  if (bytes.byteLength >= 8) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return 'image/png'
    }
  }
  if (bytes.byteLength >= 12) {
    // WebP: RIFF....WEBP
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'image/webp'
    }
  }
  return null
}

/** Sanitizes an uploaded filename: basename, strip control chars / path separators. */
export function sanitizeIntakeFilename(raw: string): string {
  const normalized = raw.replaceAll('\\', '/')
  const base = Array.from(basename(normalized))
    .filter((ch) => {
      const code = ch.charCodeAt(0)
      return code >= 0x20 && code !== 0x7f
    })
    .join('')
    .replace(/[/\\<>:"|?*]/g, '_')
    .trim()
  if (!base || /^\.+$/.test(base)) return 'fichier'
  return base.slice(0, 180)
}

/**
 * Deduplicates filenames deterministically within one submission:
 * `photo.jpg`, `photo-2.jpg`, `photo-3.jpg`.
 */
export function deduplicateFilename(filename: string, usedLower: Set<string>): string {
  const clean = sanitizeIntakeFilename(filename)
  if (!usedLower.has(clean.toLowerCase())) {
    usedLower.add(clean.toLowerCase())
    return clean
  }
  const dot = clean.lastIndexOf('.')
  const hasExt = dot > 0 && dot < clean.length - 1
  const stem = hasExt ? clean.slice(0, dot) : clean
  const ext = hasExt ? clean.slice(dot) : ''
  let suffix = 2
  while (true) {
    const candidate = `${stem}-${suffix}${ext}`
    if (!usedLower.has(candidate.toLowerCase())) {
      usedLower.add(candidate.toLowerCase())
      return candidate
    }
    suffix += 1
  }
}

/** Parses an `intake_*` JSON file column (`[{"id_document","nom_fichier"}]`). */
export function parseIntakeFileColumn(raw: unknown): IntakeFileRef[] {
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    if (!raw.trim()) return []
    try {
      parsed = JSON.parse(raw)
    } catch {
      return []
    }
  }
  if (!Array.isArray(parsed)) return []
  const refs: IntakeFileRef[] = []
  for (const item of parsed) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    if (
      typeof record['id_document'] === 'string' &&
      record['id_document'].trim().length > 0 &&
      typeof record['nom_fichier'] === 'string' &&
      record['nom_fichier'].trim().length > 0
    ) {
      refs.push({
        id_document: record['id_document'],
        nom_fichier: record['nom_fichier']
      })
    }
  }
  return refs
}
