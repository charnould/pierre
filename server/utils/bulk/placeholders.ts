import type {
  BulkDelivery,
  PlaceholderBindings,
  SimpleDeliveryStep
} from '../../../shared/bulk-operations'

const PLACEHOLDER_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g

export function collectPlaceholders(input: unknown, acc = new Set<string>()): Set<string> {
  if (typeof input === 'string') {
    for (const match of input.matchAll(PLACEHOLDER_RE)) {
      const key = match[1]
      if (key) acc.add(key)
    }
    return acc
  }
  if (Array.isArray(input)) {
    for (const item of input) collectPlaceholders(item, acc)
    return acc
  }
  if (input && typeof input === 'object') {
    for (const value of Object.values(input as Record<string, unknown>)) {
      collectPlaceholders(value, acc)
    }
  }
  return acc
}

export function applyPlaceholders(input: unknown, values: Record<string, string>): unknown {
  if (typeof input === 'string') {
    return input.replace(PLACEHOLDER_RE, (_, key: string) => values[key] ?? `{{${key}}}`)
  }
  if (Array.isArray(input)) return input.map((item) => applyPlaceholders(item, values))
  if (input && typeof input === 'object') {
    const next: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      next[key] = applyPlaceholders(value, values)
    }
    return next
  }
  return input
}

export function unresolvedPlaceholders(rendered: unknown): string[] {
  return [...collectPlaceholders(rendered)]
}

export function stringifyPlaceholderValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'oui' : 'non'
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim()
  return ''
}

export class BulkPlaceholderError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BulkPlaceholderError'
  }
}

export function stepPlaceholders(step: SimpleDeliveryStep): Set<string> {
  if ('placeholders' in step) {
    return new Set(step.placeholders)
  }
  return collectPlaceholders(
    step.medium === 'email' || step.medium === 'lre' ? [step.subject, step.body] : step.body
  )
}

export function deliveryPlaceholders(delivery: BulkDelivery): Set<string> {
  const placeholders = new Set<string>()
  if (delivery.kind === 'fallback') {
    for (const step of delivery.steps) {
      for (const key of stepPlaceholders(step)) placeholders.add(key)
    }
  } else {
    for (const node of delivery.nodes) {
      collectPlaceholders([node.body, node.richContent], placeholders)
    }
  }
  return placeholders
}

function today(now: Date): string {
  const yyyy = now.getFullYear()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `${dd}/${mm}/${yyyy}`
}

export function validateBindings(
  placeholders: Iterable<string>,
  bindings: PlaceholderBindings,
  columns: ReadonlySet<string>
): void {
  const expected = [...new Set(placeholders)].toSorted()
  const actual = Object.keys(bindings).toSorted()
  const missing = expected.filter((key) => !(key in bindings))
  const obsolete = actual.filter((key) => !expected.includes(key))
  if (missing.length || obsolete.length) {
    throw new BulkPlaceholderError(
      [
        missing.length ? `Bindings manquants : ${missing.join(', ')}` : '',
        obsolete.length ? `Bindings obsolètes : ${obsolete.join(', ')}` : ''
      ]
        .filter(Boolean)
        .join('; ')
    )
  }
  for (const [key, column] of Object.entries(bindings)) {
    if (column !== 'date_du_jour' && !columns.has(column)) {
      throw new BulkPlaceholderError(`Colonne inconnue pour {{${key}}} : ${column}`)
    }
  }
}

export function renderContent(
  content: unknown,
  bindings: PlaceholderBindings,
  rowValues: Record<string, unknown>,
  now: Date
): unknown {
  const placeholders = collectPlaceholders(content)
  validateBindings(placeholders, bindings, new Set(Object.keys(rowValues)))
  return applyPlaceholders(content, resolveBindingValues(bindings, rowValues, now))
}

export function resolveBindingValues(
  bindings: PlaceholderBindings,
  rowValues: Record<string, unknown>,
  now: Date
): Record<string, string> {
  const values: Record<string, string> = {}
  for (const [key, column] of Object.entries(bindings)) {
    values[key] =
      column === 'date_du_jour' ? today(now) : stringifyPlaceholderValue(rowValues[column])
  }
  return values
}
