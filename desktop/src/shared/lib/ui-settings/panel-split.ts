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

  const parsePercent = (value: unknown): number | undefined => {
    const n = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(n)) return undefined
    const rounded = Math.round(n)
    return rounded >= min && rounded <= max ? rounded : undefined
  }

  const parseSplit = (value: unknown): Split | undefined => {
    if (!value || typeof value !== 'object') return undefined
    const percent = parsePercent((value as Record<string, unknown>)[key])
    return percent === undefined ? undefined : ({ [key]: percent } as Split)
  }

  const defaultLayout = (split?: Split): Record<string, number> => {
    const percent = split?.[key] ?? defaultPercent
    return { [primaryPanel]: percent, [secondaryPanel]: 100 - percent }
  }

  const percentFromLayout = (layout: Record<string, number>): number => {
    const value = layout[primaryPanel]
    return typeof value === 'number' && value >= min && value <= max
      ? Math.round(value)
      : defaultPercent
  }

  const splitFromLayout = (layout: Record<string, number>): Split =>
    ({ [key]: percentFromLayout(layout) }) as Split

  return { parsePercent, parseSplit, defaultLayout, percentFromLayout, splitFromLayout }
}
