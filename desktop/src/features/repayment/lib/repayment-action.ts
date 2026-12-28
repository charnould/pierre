import { moduleActionsFor } from '@/shared/lib/instance-customization'
import { generateColumnValueStyles } from '@/shared/lib/ui-settings/column-value-palette'
import {
  type ColumnValueStyle,
  normalizeColumnValueKey
} from '@/shared/lib/ui-settings/tickets-table'

export type RepaymentActionId = string
export type RepaymentActionOption = {
  id: string
  label: string
  color: ColumnValueStyle
}

const FALLBACK: ColumnValueStyle = { bgColor: '#E8E8E8', textColor: '#333333' }

function buildOptions(labels: readonly string[]): RepaymentActionOption[] {
  const colors = generateColumnValueStyles([...labels], { random: () => 0.42 })
  return labels.map((label) => ({
    id: label,
    label,
    color: colors[normalizeColumnValueKey(label)] ?? colors[label] ?? FALLBACK
  }))
}

export function repaymentCaseActionOptions() {
  return buildOptions(moduleActionsFor('impayes').dossier)
}
export function repaymentBulkActionOptions() {
  return buildOptions(moduleActionsFor('impayes').lot)
}
export function repaymentActionOptions() {
  const seen = new Set<string>()
  return [...repaymentCaseActionOptions(), ...repaymentBulkActionOptions()].filter((o) =>
    seen.has(o.label) ? false : (seen.add(o.label), true)
  )
}
export function isRepaymentActionId(v: string): v is RepaymentActionId {
  return v.trim().length > 0
}
export function getRepaymentActionMeta(id: RepaymentActionId): RepaymentActionOption {
  return (
    repaymentActionOptions().find((o) => o.id === id) ?? {
      id,
      label: id,
      color: FALLBACK
    }
  )
}
export function getRepaymentActionByLabel(label: string) {
  return repaymentActionOptions().find((o) => o.label === label)
}
