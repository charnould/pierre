import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef
} from 'react'

import {
  createNavigationStack,
  type NavigationStack,
  pushNavigationEntry,
  replaceNavigationEntry
} from '@/shared/lib/navigation-history'
import {
  mergeSnapshot,
  type NavigationSnapshot,
  snapshotsEqual
} from '@/shared/lib/navigation-snapshot'
import type { Tab } from '@/shared/lib/tab-registry'

type SnapshotGetter = () => Partial<NavigationSnapshot>
type SnapshotApplier = (snapshot: NavigationSnapshot) => void | Promise<void>
type BeforeLeaveHook = (leaving: NavigationSnapshot) => void | Promise<void>

type TabHandlers = {
  getSnapshot?: SnapshotGetter
  applySnapshot?: SnapshotApplier
  beforeLeave?: BeforeLeaveHook
}

type NavigateOptions = {
  replace?: boolean
}

type NavigationHistoryContextValue = {
  navigate: (partial: Partial<NavigationSnapshot>, options?: NavigateOptions) => void
  register: (tab: Tab, handlers: TabHandlers) => void
  unregister: (tab: Tab) => void
}

const NavigationHistoryContext = createContext<NavigationHistoryContextValue | null>(null)

type NavigationHistoryProviderProps = {
  children: ReactNode
  activeTab: Tab
  onTabChange: (tab: Tab) => void
}

export function NavigationHistoryProvider({
  children,
  activeTab,
  onTabChange
}: NavigationHistoryProviderProps) {
  const stackRef = useRef<NavigationStack | null>(null)
  const isRestoringRef = useRef(false)
  const activeTabRef = useRef(activeTab)
  const handlersRef = useRef<Partial<Record<Tab, TabHandlers>>>({})

  const readStack = useCallback(() => {
    stackRef.current ??= createNavigationStack({ tab: activeTabRef.current })
    return stackRef.current
  }, [])

  useEffect(() => {
    activeTabRef.current = activeTab
  }, [activeTab])

  const readTabSnapshot = useCallback((tab: Tab): Partial<NavigationSnapshot> => {
    const getter = handlersRef.current[tab]?.getSnapshot
    return getter ? getter() : {}
  }, [])

  const buildCurrentSnapshot = useCallback((): NavigationSnapshot => {
    const tab = activeTabRef.current
    return mergeSnapshot({ tab }, readTabSnapshot(tab))
  }, [readTabSnapshot])

  const buildNavigateSnapshot = useCallback(
    (partial: Partial<NavigationSnapshot>): NavigationSnapshot => {
      const currentTab = activeTabRef.current
      const targetTab = partial.tab ?? currentTab

      if (targetTab !== currentTab) {
        const targetBase: NavigationSnapshot = { tab: targetTab }
        return mergeSnapshot(mergeSnapshot(targetBase, readTabSnapshot(targetTab)), partial)
      }

      return mergeSnapshot(buildCurrentSnapshot(), partial)
    },
    [buildCurrentSnapshot, readTabSnapshot]
  )

  const runBeforeLeave = useCallback(async (leaving: NavigationSnapshot) => {
    const hook = handlersRef.current[leaving.tab]?.beforeLeave
    if (hook) await hook(leaving)
  }, [])

  const applySnapshot = useCallback(
    async (snapshot: NavigationSnapshot) => {
      isRestoringRef.current = true
      try {
        if (snapshot.tab !== activeTabRef.current) {
          onTabChange(snapshot.tab)
        }
        const applier = handlersRef.current[snapshot.tab]?.applySnapshot
        if (applier) await applier(snapshot)
      } finally {
        isRestoringRef.current = false
      }
    },
    [onTabChange]
  )

  const navigate = useCallback(
    (partial: Partial<NavigationSnapshot>, options?: NavigateOptions) => {
      if (isRestoringRef.current) return

      const next = buildNavigateSnapshot(partial)
      const isTabChange = next.tab !== activeTabRef.current

      void (async () => {
        if (isTabChange) {
          await runBeforeLeave(buildCurrentSnapshot())
        }

        const prev = readStack()
        const updated = options?.replace
          ? replaceNavigationEntry(prev, next)
          : (() => {
              const currentLive = buildCurrentSnapshot()
              const entries = [...prev.entries]
              if (entries[prev.index] && !snapshotsEqual(entries[prev.index], currentLive)) {
                entries[prev.index] = currentLive
              }
              return pushNavigationEntry({ entries, index: prev.index }, next)
            })()

        stackRef.current = updated
        const snapshotToApply = updated.entries[updated.index]
        if (snapshotToApply) await applySnapshot(snapshotToApply)
      })()
    },
    [applySnapshot, buildCurrentSnapshot, buildNavigateSnapshot, readStack, runBeforeLeave]
  )

  const register = useCallback(
    (tab: Tab, handlers: TabHandlers) => {
      handlersRef.current[tab] = handlers

      const getter = handlers.getSnapshot
      if (!getter) return

      const prev = readStack()
      const current = prev.entries[prev.index]
      if (!current || current.tab !== tab) return

      const enriched = mergeSnapshot({ tab }, getter())
      if (snapshotsEqual(current, enriched)) return

      const entries = [...prev.entries]
      entries[prev.index] = enriched
      stackRef.current = { ...prev, entries }
    },
    [readStack]
  )

  const unregister = useCallback((tab: Tab) => {
    delete handlersRef.current[tab]
  }, [])

  const value = useMemo<NavigationHistoryContextValue>(
    () => ({ navigate, register, unregister }),
    [navigate, register, unregister]
  )

  return <NavigationHistoryContext value={value}>{children}</NavigationHistoryContext>
}

export function useNavigationHistory() {
  const ctx = use(NavigationHistoryContext)
  if (!ctx) throw new Error('useNavigationHistory must be used within NavigationHistoryProvider')
  return ctx
}

export function useRegisterNavigationHandlers(
  tab: Tab,
  handlers: {
    getSnapshot?: () => Partial<NavigationSnapshot>
    applySnapshot?: (snapshot: NavigationSnapshot) => void | Promise<void>
    beforeLeave?: (leaving: NavigationSnapshot) => void | Promise<void>
  }
) {
  const { register, unregister } = useNavigationHistory()
  const getSnapshot = useEffectEvent(() => handlers.getSnapshot?.() ?? {})
  const applySnapshot = useEffectEvent((snapshot: NavigationSnapshot) =>
    handlers.applySnapshot?.(snapshot)
  )
  const beforeLeave = useEffectEvent((leaving: NavigationSnapshot) =>
    handlers.beforeLeave?.(leaving)
  )

  useEffect(() => {
    register(tab, { getSnapshot, applySnapshot, beforeLeave })
    return () => unregister(tab)
  }, [register, tab, unregister])
}
