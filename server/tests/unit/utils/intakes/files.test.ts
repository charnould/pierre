import { describe, expect, it } from 'bun:test'

import {
  deduplicateFilename,
  parseIntakeFileColumn,
  sanitizeIntakeFilename,
  sniffAllowedMime
} from '../../../../utils/intakes/files'

const PDF_BYTES = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n')
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x12, 0x00, 0x00, 0x00, 0x57, 0x45, 0x50, 0x42
])
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x12, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20
])

describe('intake files helpers', () => {
  it('sniffs allowed PDF, JPEG, PNG and WebP magic bytes and rejects spoofed buffers', () => {
    expect(sniffAllowedMime(PDF_BYTES)).toBe('application/pdf')
    expect(sniffAllowedMime(JPEG_BYTES)).toBe('image/jpeg')
    expect(sniffAllowedMime(PNG_BYTES)).toBe('image/png')
    expect(sniffAllowedMime(VALID_WEBP_BYTES)).toBe('image/webp')

    expect(sniffAllowedMime(WEBP_BYTES)).toBeNull()
    expect(sniffAllowedMime(new TextEncoder().encode('<html>not a pdf</html>'))).toBeNull()
    expect(sniffAllowedMime(new Uint8Array([0x25, 0x50]))).toBeNull()
  })

  it('sanitizes and deduplicates filenames cleanly', () => {
    expect(sanitizeIntakeFilename('../../etc/passwd')).toBe('passwd')
    expect(sanitizeIntakeFilename('  Facture été 2026?.pdf ')).toBe('Facture été 2026_.pdf')
    expect(sanitizeIntakeFilename('...')).toBe('fichier')

    const used = new Set<string>()
    expect(deduplicateFilename('photo.jpg', used)).toBe('photo.jpg')
    expect(deduplicateFilename('PHOTO.JPG', used)).toBe('PHOTO-2.JPG')
    expect(deduplicateFilename('photo.jpg', used)).toBe('photo-3.jpg')
  })

  it('parses JSON file columns storing { id_document, nom_fichier } refs and ignores malformed entries', () => {
    const serialized = JSON.stringify([
      { id_document: 'doc-1', nom_fichier: 'carte.pdf' },
      { id_document: 'doc-2', nom_fichier: 'photo.png' },
      { id_document: '', nom_fichier: 'bad.pdf' },
      'legacy-bare-name.pdf',
      null
    ])
    expect(parseIntakeFileColumn(serialized)).toEqual([
      { id_document: 'doc-1', nom_fichier: 'carte.pdf' },
      { id_document: 'doc-2', nom_fichier: 'photo.png' }
    ])
    expect(parseIntakeFileColumn([{ id_document: 'doc-3', nom_fichier: 'a.pdf' }])).toEqual([
      { id_document: 'doc-3', nom_fichier: 'a.pdf' }
    ])
    expect(parseIntakeFileColumn(null)).toEqual([])
    expect(parseIntakeFileColumn('')).toEqual([])
    expect(parseIntakeFileColumn('{not-json')).toEqual([])
  })
})
