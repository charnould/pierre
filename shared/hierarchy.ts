const HIERARCHY_SUFFIX = '_hierarchie'
const HIERARCHY_SEPARATOR = ' > '

export const HIERARCHY_CONVENTION = {
  applies_to_suffix: HIERARCHY_SUFFIX,
  separator: HIERARCHY_SEPARATOR,
  order: 'general_to_specific',
  depth: 'variable',
  missing_levels: 'omitted',
  exact_segment_filter_sql: "instr(' > ' || {column} || ' > ', ' > ' || :segment || ' > ') > 0"
} as const

export function isHierarchyColumn(name: string): boolean {
  return name.endsWith(HIERARCHY_SUFFIX)
}

/** Last segment of a canonical hierarchy path, or `null` when empty or malformed. */
export function hierarchyLeaf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  if (trimmed.includes('>')) {
    const parts = trimmed.split(HIERARCHY_SEPARATOR)
    if (parts.length === 1 || parts.some((part) => part.trim() === '' || part.includes('>'))) {
      return null
    }
    return parts.at(-1)!
  }
  return trimmed
}

/** Safe SQLite predicate for one exact segment. `{column}` must be a bare identifier. */
export function hierarchySegmentSql(column: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(column)) {
    throw new Error(`Colonne hiérarchique invalide : ${column}`)
  }
  return HIERARCHY_CONVENTION.exact_segment_filter_sql
    .replaceAll('{column}', `"${column}"`)
    .replaceAll(':segment', '?')
}
