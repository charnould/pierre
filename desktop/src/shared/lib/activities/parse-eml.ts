import { activityTimestamp } from '@pierre/shared/activities'
import type { Address, Mailbox } from 'postal-mime'

export const MAX_EML_BYTES = 2 * 1024 * 1024
export type ParsedEml = {
  from: string
  to: string
  subject: string
  body: string
  sentAt: string | null
}

const QUOTE_HEADER =
  /^(?:De|From)\s*:|-{3,}\s*(?:Original Message|Message d['’]origine)\s*-{3,}|\ba écrit\s*:|\bwrote\s*:/i
const STRIP_HTML =
  'img, style, script, head, blockquote, #Signature, #signature, .gmail_signature, [data-smartmail="gmail_signature"], #ms-outlook-mobile-signature'

function fmtMailbox({ address, name }: Mailbox): string {
  return name.trim() && address.trim()
    ? `${name.trim()} <${address.trim()}>`
    : name.trim() || address.trim()
}

function fmtAddr(entry?: Address): string {
  return !entry
    ? ''
    : entry.group
      ? entry.group.map(fmtMailbox).filter(Boolean).join(', ')
      : fmtMailbox(entry)
}

function htmlToPlain(html: string): string {
  if (typeof DOMParser === 'undefined') return ''
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll(STRIP_HTML).forEach((n) => n.remove())
  for (let n: ChildNode | null = doc.querySelector('#divRplyFwdMsg, #appendonsend'); n;) {
    const next = n.nextSibling
    n.remove()
    n = next
  }
  return doc.body?.textContent ?? ''
}

export async function parseEml(source: string | ArrayBuffer): Promise<ParsedEml | null> {
  let email
  try {
    const { default: postalMimeCtor } = await import('postal-mime')
    email = await postalMimeCtor.parse(source)
  } catch {
    return null
  }
  const subject = email.subject?.trim() ?? ''
  const lines = (email.html ? htmlToPlain(email.html) : (email.text ?? '')).split(/\r?\n/)
  const cut = lines.findIndex(
    (l) =>
      l === '-- ' || (l.trim() !== '' && (l.trim().startsWith('>') || QUOTE_HEADER.test(l.trim())))
  )
  const body = (cut === -1 ? lines : lines.slice(0, cut))
    .join('\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (!subject && !body) return null
  const date = email.date?.trim() ? new Date(email.date) : null
  return {
    from: fmtAddr(email.from),
    to: (email.to ?? []).map(fmtAddr).filter(Boolean).join(', '),
    subject,
    body,
    sentAt: date && !Number.isNaN(date.getTime()) ? activityTimestamp(date) : null
  }
}

export async function parseEmlFile(file: File): Promise<ParsedEml | null> {
  return (file.type === 'message/rfc822' || file.name.toLowerCase().endsWith('.eml')) &&
    file.size <= MAX_EML_BYTES
    ? parseEml(await file.arrayBuffer())
    : null
}
