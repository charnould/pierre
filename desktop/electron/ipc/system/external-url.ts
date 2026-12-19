import type { LaunchTarget } from '@pierre/shared/external-application'

const ALLOWED_PROTOCOLS = new Set(['https:', 'mailto:'])
const DENIED_EXTERNAL_LAUNCH_PROTOCOLS = new Set(['smb:', 'ms-msdt:', 'search-ms:', 'vbscript:'])
const EXECUTABLE_PATH_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.com',
  '.ps1',
  '.vbs',
  '.sh',
  '.app',
  '.command'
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

/** Refuse les schémas dangereux et les extensions exécutables pour `openExternalApplication`. */
export function isAllowedExternalLaunchTarget(target: LaunchTarget): boolean {
  if (target.kind === 'path') {
    const trimmed = target.path.replace(/[\\/]+$/, '')
    const segment = trimmed.split(/[\\/]/).pop()?.toLowerCase() ?? ''
    const dot = segment.lastIndexOf('.')
    if (dot < 0) return true
    return !EXECUTABLE_PATH_EXTENSIONS.has(segment.slice(dot))
  }
  try {
    return !DENIED_EXTERNAL_LAUNCH_PROTOCOLS.has(new URL(target.href).protocol.toLowerCase())
  } catch {
    return false
  }
}
