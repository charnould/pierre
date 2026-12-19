export type ModuleActions = {
  dossier: readonly string[]
  lot: readonly string[]
}

export const EMPTY_MODULE_ACTIONS: ModuleActions = {
  dossier: [],
  lot: []
}

const ALLOWED_KEYS = new Set(['dossier', 'lot'])

function parseUniqueStringList(value: unknown, label: string, required: boolean): string[] {
  if (!Array.isArray(value)) {
    throw new Error(required ? `${label} requis.` : `${label} doit être un tableau.`)
  }
  if (required && value.length === 0) {
    throw new Error(`${label} requis.`)
  }
  const seen = new Set<string>()
  return value.map((entry, index) => {
    if (typeof entry !== 'string' || !entry.trim()) {
      throw new Error(`${label}[${index}] requis.`)
    }
    const trimmed = entry.trim()
    if (seen.has(trimmed)) {
      throw new Error(`${label} « ${trimmed} » en double.`)
    }
    seen.add(trimmed)
    return trimmed
  })
}

export function parseModuleActions(raw: unknown, label: string): ModuleActions {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${label}.actions requis.`)
  }
  const record = raw as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw new Error(`${label}.actions.${key} : clé inconnue.`)
    }
  }
  const dossier = parseUniqueStringList(record['dossier'], `${label}.actions.dossier`, true)
  const lot =
    record['lot'] === undefined
      ? []
      : parseUniqueStringList(record['lot'], `${label}.actions.lot`, false)
  return { dossier, lot }
}
