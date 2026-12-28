/** Stable prefix-free actor token for the desktop AI agent. */
export const DESKTOP_AGENT_ACTOR = '@agent'

/** Derive the selectable @handle from the configured desktop agent display name. */
export function desktopAgentMentionHandle(name: unknown): string {
  if (typeof name !== 'string') return 'agent'
  const handle = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '')
  return handle || 'agent'
}

export function isDesktopAgentIdentity(value: unknown, name: unknown): boolean {
  if (typeof value !== 'string') return false
  const normalized = value.trim().toLowerCase()
  const handle = desktopAgentMentionHandle(name)
  return normalized === DESKTOP_AGENT_ACTOR || normalized === `@${handle}` || normalized === handle
}
