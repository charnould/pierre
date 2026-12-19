type TypingCandidate = {
  tagName?: unknown
  readOnly?: unknown
  isContentEditable?: unknown
}

export function isTypingInField(target: EventTarget | null): boolean {
  const field = target as TypingCandidate | null
  if (!field) return false
  if (field.isContentEditable === true) return true
  const tag = typeof field.tagName === 'string' ? field.tagName : ''
  if (tag === 'INPUT' || tag === 'TEXTAREA') return field.readOnly !== true
  return tag === 'SELECT'
}
