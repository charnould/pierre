export type CaseBucketOption = { id: string; label: string }

export function normalizeCaseBucketOptions(
  entries: readonly { id: string; label: string }[]
): CaseBucketOption[] {
  return entries.map((e) => ({ id: e.id.trim(), label: e.label.trim() }))
}

export function normalizeCaseTagOptions(entries: readonly string[]): string[] {
  return [...new Set(entries.map((e) => e.trim()).filter(Boolean))]
}

export function canonicalizeCaseTags(
  selected: readonly string[],
  options: readonly string[]
): string[] {
  const set = new Set(selected.map((l) => l.trim()).filter(Boolean))
  return options.filter((l) => set.has(l))
}

export function sameCaseTagSet(
  left: readonly string[],
  right: readonly string[],
  options: readonly string[]
): boolean {
  const a = canonicalizeCaseTags(left, options)
  const b = canonicalizeCaseTags(right, options)
  return a.length === b.length && a.every((tag, i) => tag === b[i])
}
