import { createContext, type ReactNode, use, useCallback, useMemo, useState } from 'react'

import type { ReaderTarget } from '@/features/activity/lib/reader-target'
import type { ActivityTarget } from '@/shared/lib/navigation-snapshot'

export type ActivityRailTab = 'personal' | 'team'

type ActivityRailActionsValue = {
  setOpen: (open: boolean) => void
  setRailTab: (tab: ActivityRailTab) => void
  openRail: (tab: ActivityRailTab) => void
  openContextTarget: (target: ActivityTarget) => void
  closeContextTarget: () => void
  openReader: (target: ReaderTarget) => void
  closeReader: () => void
}

type ActivityRailContextTargetValue = {
  contextTarget: ActivityTarget | null
  contextOpenToken: number
}

type ActivityRailPanelValue = {
  open: boolean
  railTab: ActivityRailTab
  readerTarget: ReaderTarget | null
}

const NOOP = () => {}

const DEFAULT_ACTIONS: ActivityRailActionsValue = {
  setOpen: NOOP,
  setRailTab: NOOP,
  openRail: NOOP,
  openContextTarget: NOOP,
  closeContextTarget: NOOP,
  openReader: NOOP,
  closeReader: NOOP
}

const DEFAULT_CONTEXT_TARGET: ActivityRailContextTargetValue = {
  contextTarget: null,
  contextOpenToken: 0
}

const DEFAULT_PANEL: ActivityRailPanelValue = {
  open: false,
  railTab: 'personal',
  readerTarget: null
}

const ActivityRailActionsContext = createContext<ActivityRailActionsValue>(DEFAULT_ACTIONS)
const ActivityRailContextTargetContext =
  createContext<ActivityRailContextTargetValue>(DEFAULT_CONTEXT_TARGET)
const ActivityRailPanelContext = createContext<ActivityRailPanelValue>(DEFAULT_PANEL)

export function ActivityRailProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [railTab, setRailTab] = useState<ActivityRailTab>('personal')
  const [contextTarget, setContextTarget] = useState<ActivityTarget | null>(null)
  const [contextOpenToken, setContextOpenToken] = useState(0)
  const [readerTarget, setReaderTarget] = useState<ReaderTarget | null>(null)

  const openRail = useCallback((tab: ActivityRailTab) => {
    setRailTab(tab)
    setOpen(true)
  }, [])

  const openContextTarget = useCallback((target: ActivityTarget) => {
    setContextTarget(target)
    setContextOpenToken((token) => token + 1)
  }, [])

  const closeContextTarget = useCallback(() => {
    setContextTarget(null)
  }, [])

  const openReader = useCallback((target: ReaderTarget) => {
    setOpen(false)
    setContextTarget(null)
    setReaderTarget(target)
  }, [])

  const closeReader = useCallback(() => {
    setReaderTarget(null)
  }, [])

  const actions = useMemo<ActivityRailActionsValue>(
    () => ({
      setOpen,
      setRailTab,
      openRail,
      openContextTarget,
      closeContextTarget,
      openReader,
      closeReader
    }),
    [openRail, openContextTarget, closeContextTarget, openReader, closeReader]
  )

  const targetValue = useMemo<ActivityRailContextTargetValue>(
    () => ({ contextTarget, contextOpenToken }),
    [contextTarget, contextOpenToken]
  )

  const panelValue = useMemo<ActivityRailPanelValue>(
    () => ({ open, railTab, readerTarget }),
    [open, railTab, readerTarget]
  )

  return (
    <ActivityRailActionsContext value={actions}>
      <ActivityRailContextTargetContext value={targetValue}>
        <ActivityRailPanelContext value={panelValue}>{children}</ActivityRailPanelContext>
      </ActivityRailContextTargetContext>
    </ActivityRailActionsContext>
  )
}

export function useActivityRailActions(): ActivityRailActionsValue {
  return use(ActivityRailActionsContext)
}

export function useActivityRailContextTarget(): ActivityRailContextTargetValue {
  return use(ActivityRailContextTargetContext)
}

export function useActivityRailPanel(): ActivityRailPanelValue {
  return use(ActivityRailPanelContext)
}
