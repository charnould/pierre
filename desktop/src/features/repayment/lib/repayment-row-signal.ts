import type { ActivityModule } from '@/shared/types/activities'

export type RepaymentRowSignal = {
  hasUnread: boolean
}

/** Stable key of unread repayment refs. Same tenants keep the same string. */
export function unreadRepaymentTenantKey(
  rows: readonly { module: ActivityModule; targetRef: string; read?: boolean }[]
): string {
  const ids: string[] = []
  for (const row of rows) {
    if (row.read !== false || row.module !== 'impayes') continue
    ids.push(row.targetRef)
  }
  ids.sort()
  return ids.join('\0')
}

export const EMPTY_REPAYMENT_ROW_SIGNAL: RepaymentRowSignal = {
  hasUnread: false
}

export function repaymentRowSignalAriaLabel(signal: RepaymentRowSignal): string {
  return signal.hasUnread ? 'Notification non lue' : 'Aucune notification'
}
