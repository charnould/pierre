import type { Tab } from '@/shared/lib/tab-registry'

export function preloadTab(tab: Tab): void {
  switch (tab) {
    case 'tickets':
      void import('@/features/tickets/tickets-view')
      return
    case 'repayment':
      void import('@/features/repayment/repayment-view')
      return
    case 'relocation':
      void import('@/features/relocation/relocation-view')
      return
    case 'automations':
      void import('@/features/automations/automations-view')
      return
    case 'intake':
      void import('@/features/intakes/intakes-view')
      return
    case 'bulk':
      void import('@/features/bulk/bulk-operations-view')
      return
    case 'about':
      void import('@/features/about/about-view')
      return
    case 'administration':
      void import('@/features/administration/administration-view')
      return
    default:
      return
  }
}
