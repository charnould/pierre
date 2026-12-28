function loginLocalPart(value: string): string {
  const trimmed = value.trim().replace(/^@/, '')
  const at = trimmed.indexOf('@')
  return (at === -1 ? trimmed : trimmed.slice(0, at)).trim()
}

export function avatarInitials(login: string): string {
  const local = loginLocalPart(login)
  const parts = local.split(/[._+\s-]+/).filter(Boolean)
  const [first, second] = parts
  if (first && second) {
    return `${first.charAt(0)}${second.charAt(0)}`.toUpperCase()
  }
  const compact = local.replace(/[^a-zA-Z0-9]/g, '')
  return compact.slice(0, 2).toUpperCase() || '?'
}
