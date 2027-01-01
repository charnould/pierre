export type SlashFieldTrigger = { start: number; query: string }
export type SlashFieldItem = { value: string; label: string }

export function getSlashFieldTrigger(value: string, caret: number): SlashFieldTrigger | null {
  const match = /(^|\s)\/([A-Za-z0-9_]*)$/.exec(value.slice(0, caret))
  return match ? { start: caret - (match[2] ?? '').length - 1, query: match[2] ?? '' } : null
}

export function insertSlashField(
  value: string,
  trigger: SlashFieldTrigger,
  field: string,
  caret: number
) {
  const before = value.slice(0, trigger.start)
  const after = value.slice(caret)
  const token = `{{${field}}}`
  const sep = after.startsWith(' ') || after.startsWith('\n') ? '' : ' '
  return {
    value: `${before}${token}${sep}${after}`,
    caret: before.length + token.length + sep.length
  }
}

export function filterSlashFields(fields: SlashFieldItem[], query: string): SlashFieldItem[] {
  const q = query.toLocaleLowerCase('fr')
  return fields
    .filter(
      (f) =>
        f.value.toLocaleLowerCase('fr').includes(q) || f.label.toLocaleLowerCase('fr').includes(q)
    )
    .slice(0, 20)
}

export function bindMatchingPlaceholders(
  placeholders: string[],
  bindings: Record<string, string>,
  fields: Array<{ value: string }>
): Record<string, string> {
  const available = new Set(fields.map((f) => f.value))
  return Object.fromEntries(
    placeholders.map((p) => [p, bindings[p] || (available.has(p) ? p : '')])
  )
}
