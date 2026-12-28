import { createContext, use } from 'react'

import type { Tab } from '@/shared/lib/tab-registry'

const TabNavigationContext = createContext<(tab: Tab) => void>(() => {})

export const TabNavigationProvider = TabNavigationContext

export function useNavigateTab(): (tab: Tab) => void {
  return use(TabNavigationContext)
}
