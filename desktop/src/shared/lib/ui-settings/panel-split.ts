export function createPanelSplit<K extends string>({
  key,
  min,
  max,
  defaultPercent,
  primaryPanel,
  secondaryPanel
}: {
  key: K
  min: number
  max: number
  defaultPercent: number
  primaryPanel: string
  secondaryPanel: string
}) {
  type Split = Partial<Record<K, number>>
  function parsePercent(value: unknown): number | undefined {
    const n = typeof value === 'number' ? value : Number(value)
    const r = Number.isFinite(n) ? Math.round(n) : NaN
    return r >= min && r <= max ? r : undefined
  }
  function parseSplit(value: unknown): Split | undefined {
    const p =
      value && typeof value === 'object'
        ? parsePercent((value as Record<string, unknown>)[key])
        : undefined
    return p === undefined ? undefined : ({ [key]: p } as Split)
  }
  function defaultLayout(split?: Split): Record<string, number> {
    const p = split?.[key] ?? defaultPercent
    return { [primaryPanel]: p, [secondaryPanel]: 100 - p }
  }
  function percentFromLayout(layout: Record<string, number>): number {
    const v = layout[primaryPanel]
    return typeof v === 'number' && v >= min && v <= max ? Math.round(v) : defaultPercent
  }
  function splitFromLayout(layout: Record<string, number>): Split {
    return { [key]: percentFromLayout(layout) } as Split
  }
  return {
    parsePercent,
    parseSplit,
    defaultLayout,
    percentFromLayout,
    splitFromLayout
  }
}
