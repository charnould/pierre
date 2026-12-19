import { type ReactNode, useEffect } from 'react'

import { isTypingInField } from '@/shared/lib/typing-target'

function applyLightTheme() {
  document.documentElement.classList.remove('dark')
  document.documentElement.classList.add('light')
}

/**
 * Pierre is light-only. The provider owns the document theme class so the
 * shell has a single place that enforces that product decision.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    applyLightTheme()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTypingInField(event.target)) return
      if (event.key.toLowerCase() !== 'd') return
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey) return
      event.preventDefault()
      applyLightTheme()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return children
}
