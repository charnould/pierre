import type { TicketsTableSettings } from './schema'

export function mergeTicketsTablePatches(
  base: Partial<TicketsTableSettings>,
  next: Partial<TicketsTableSettings>
): Partial<TicketsTableSettings> {
  return { ...base, ...next }
}
