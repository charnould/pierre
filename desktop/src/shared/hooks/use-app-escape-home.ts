import { useEffect } from 'react'

import {
  hasOpenChatWindow,
  hasOpenDialog,
  hasOpenFindInPage,
  isFocusInHiddenPanel,
  isTypingInField,
  shouldNavigateHomeOnEscape
} from '@/shared/lib/dom-utils'
import type { Tab } from '@/shared/lib/tab-registry'

export function useAppEscapeHome(options: {
  activeTab: Tab
  isLoggedIn: boolean
  onGoHome: () => void
}) {
  const { activeTab, isLoggedIn, onGoHome } = options

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      const typing = isTypingInField(e.target) && !isFocusInHiddenPanel(e.target)
      if (
        !shouldNavigateHomeOnEscape({
          activeTab,
          isLoggedIn,
          isTypingInField: typing,
          hasOpenDialog: hasOpenDialog(),
          hasOpenFindInPage: hasOpenFindInPage(),
          hasOpenChatWindow: hasOpenChatWindow()
        })
      ) {
        return
      }
      e.preventDefault()
      onGoHome()
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeTab, isLoggedIn, onGoHome])
}
