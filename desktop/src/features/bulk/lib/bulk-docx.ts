import type Docxtemplater from 'docxtemplater'

import { bytesToBase64 } from '@/shared/lib/base64'

export const MAX_BULK_DOCX_BYTES = 1_000_000
type DocxPart = Docxtemplater.DXT.Part
export type BulkDocxUpload = {
  filename: string
  fileBase64: string
  placeholders: string[]
}

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

export async function inspectBulkDocx(
  filename: string,
  buffer: ArrayBuffer
): Promise<BulkDocxUpload> {
  if (!filename.toLowerCase().endsWith('.docx')) throw new Error('Sélectionnez un fichier .docx.')
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_BULK_DOCX_BYTES) {
    throw new Error('Le fichier Word doit peser entre 1 octet et 1 Mo.')
  }
  const [{ default: docxtemplaterCtor }, { default: pizZipCtor }] = await Promise.all([
    import('docxtemplater'),
    import('pizzip')
  ])
  let zip: InstanceType<typeof pizZipCtor>
  try {
    zip = new pizZipCtor(buffer)
  } catch {
    throw new Error('Le fichier sélectionné n’est pas un document Word valide.')
  }
  if (!zip.file('[Content_Types].xml') || !zip.file('word/document.xml')) {
    throw new Error('Le fichier sélectionné n’est pas un document Word valide.')
  }
  const parts: DocxPart[] = []
  const template = new docxtemplaterCtor(zip, {
    delimiters: { start: '{{', end: '}}' },
    linebreaks: true,
    paragraphLoop: true,
    modules: [
      {
        set: (o: { inspect?: { postparsed?: DocxPart[] } }) =>
          o.inspect?.postparsed && parts.push(...o.inspect.postparsed)
      }
    ]
  })
  template.getZip()
  const tags = parts.filter((p) => p.type === 'placeholder')
  if (tags.some((p) => p.module === 'loop' || p.subparsed?.length)) {
    throw new Error('Les boucles et conditions ne sont pas autorisées dans un modèle Bulk.')
  }
  const placeholders = [...new Set(tags.map((p) => p.value))].toSorted((a, b) => a.localeCompare(b))
  const invalid = placeholders.find((p) => !IDENTIFIER_RE.test(p))
  if (invalid) throw new Error(`Placeholder Word invalide : {{${invalid}}}.`)
  return {
    filename,
    fileBase64: bytesToBase64(new Uint8Array(buffer)),
    placeholders
  }
}
