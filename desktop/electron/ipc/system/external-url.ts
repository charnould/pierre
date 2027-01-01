import type { LaunchTarget } from '@pierre/shared/external-application'

const ALLOWED_PROTOCOLS = new Set(['https:', 'mailto:'])
const DENIED_EXTERNAL_LAUNCH_PROTOCOLS = new Set([
  'smb:',
  'file:',
  'javascript:',
  'data:',
  'ms-msdt:',
  'search-ms:',
  'vbscript:'
])
const ALLOWED_DOCUMENT_PATH_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.csv',
  '.txt',
  '.rtf',
  '.odt',
  '.ods',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.eml',
  '.msg'
])

/** Autorise uniquement les schémas sûrs pour `shell.openExternal`. */
export function isAllowedExternalUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (!trimmed) return false
  try {
    return ALLOWED_PROTOCOLS.has(new URL(trimmed).protocol)
  } catch {
    return false
  }
}

/** Refuse les chemins UNC/exécutables/sans extension et les schémas dangereux pour `openExternalApplication`. */
export function isAllowedExternalLaunchTarget(target: LaunchTarget): boolean {
  if (target.kind === 'path') {
    if (target.path.startsWith('\\\\') || target.path.startsWith('//')) return false
    const trimmed = target.path.replace(/[\\/]+$/, '')
    const segment = trimmed.split(/[\\/]/).pop()?.toLowerCase() ?? ''
    const dot = segment.lastIndexOf('.')
    if (dot <= 0) return false
    return ALLOWED_DOCUMENT_PATH_EXTENSIONS.has(segment.slice(dot))
  }
  try {
    return !DENIED_EXTERNAL_LAUNCH_PROTOCOLS.has(new URL(target.href).protocol.toLowerCase())
  } catch {
    return false
  }
}
