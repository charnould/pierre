import { zonedDateParts } from '@pierre/shared/zoned-date'

import { skillHasDocxTemplate } from '@/features/tickets/lib/knowledge-skills'
import { serverApi } from '@/shared/api'
import { instanceTimezone } from '@/shared/lib/instance-customization'

export function generateDocxFilename(): string {
  const parts = zonedDateParts(new Date(), instanceTimezone())
  const yyyy = parts.year
  const mm = String(parts.month).padStart(2, '0')
  const dd = String(parts.day).padStart(2, '0')
  return `${yyyy}-${mm}-${dd} - Courrier sortant`
}

export async function generateDocxFromTemplate(
  templateBuffer: ArrayBuffer,
  data: {
    SUBJECT: string
    BODY: string
    ADRESSE: string
    CODE_POSTAL: string
    VILLE: string
  }
): Promise<Uint8Array> {
  const [{ default: docxtemplaterCtor }, { default: pizZipCtor }] = await Promise.all([
    import('docxtemplater'),
    import('pizzip')
  ])
  const doc = new docxtemplaterCtor(new pizZipCtor(templateBuffer), {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: '{{', end: '}}' }
  })
  doc.render({
    ...data,
    DATE: new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: instanceTimezone()
    }).format(new Date())
  })
  return doc.getZip().generate({ type: 'uint8array' })
}

export async function downloadTicketLetterDocx(
  url: string | undefined,
  body: string,
  skillId: string,
  fields: {
    subject?: string
    adresse?: string
    codePostal?: string
    ville?: string
  } = {}
): Promise<boolean> {
  if (!url || !skillHasDocxTemplate(skillId)) return false
  const buf = await serverApi.getSetupFile({ url, id: 'tickets/letter.docx' })
  if (!buf) return false
  const bytes = await generateDocxFromTemplate(buf, {
    SUBJECT: fields.subject ?? '',
    BODY: body,
    ADRESSE: fields.adresse ?? '',
    CODE_POSTAL: fields.codePostal ?? '',
    VILLE: fields.ville ?? ''
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    })
  )
  a.download = `${generateDocxFilename()}.docx`
  a.click()
  URL.revokeObjectURL(a.href)
  return true
}
