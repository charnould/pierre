import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react'

import type { ReaderTarget } from '@/features/activity/lib/reader-target'
import type { ActivityTarget } from '@/shared/lib/navigation-snapshot'

export type ActivityRailTab = 'notifications' | 'activities'
export type TasksRailTab = 'mine' | 'delegated'

interface ActivityRailActionsValue {
  setOpen: (open: boolean) => void
  setRailTab: (tab: ActivityRailTab) => void
  openRail: (tab: ActivityRailTab) => void
  setTasksOpen: (open: boolean) => void
  setTasksTab: (tab: TasksRailTab) => void
  openTasksRail: (tab: TasksRailTab) => void
  openContextTarget: (target: ActivityTarget) => void
  closeContextTarget: () => void
  openReader: (target: ReaderTarget) => void
  closeReader: () => void
}

interface ActivityRailContextTargetValue {
  contextTarget: ActivityTarget | null
  contextOpenToken: number
}

interface ActivityRailPanelValue {
  open: boolean
  railTab: ActivityRailTab
  tasksOpen: boolean
  tasksTab: TasksRailTab
  readerTarget: ReaderTarget | null
}

const NOOP = () => {}

const DEFAULT_ACTIONS: ActivityRailActionsValue = {
  setOpen: NOOP,
  setRailTab: NOOP,
  openRail: NOOP,
  setTasksOpen: NOOP,
  setTasksTab: NOOP,
  openTasksRail: NOOP,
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
  railTab: 'notifications',
  tasksOpen: false,
  tasksTab: 'mine',
  readerTarget: null
}

const ActivityRailActionsContext = createContext<ActivityRailActionsValue>(DEFAULT_ACTIONS)
const ActivityRailContextTargetContext =
  createContext<ActivityRailContextTargetValue>(DEFAULT_CONTEXT_TARGET)
const ActivityRailPanelContext = createContext<ActivityRailPanelValue>(DEFAULT_PANEL)

export function ActivityRailProvider({ children }: { children: ReactNode }) {
  const [open, setOpenState] = useState(false)
  const [railTab, setRailTab] = useState<ActivityRailTab>('notifications')
  const [tasksOpen, setTasksOpenState] = useState(false)
  const [tasksTab, setTasksTab] = useState<TasksRailTab>('mine')
  const [contextTarget, setContextTarget] = useState<ActivityTarget | null>(null)
  const [contextOpenToken, setContextOpenToken] = useState(0)
  const [readerTarget, setReaderTarget] = useState<ReaderTarget | null>(null)

  const setOpen = useCallback((next: boolean) => {
    setOpenState(next)
    if (next) setTasksOpenState(false)
  }, [])

  const setTasksOpen = useCallback((next: boolean) => {
    setTasksOpenState(next)
    if (next) setOpenState(false)
  }, [])

  const openRail = useCallback((tab: ActivityRailTab) => {
    setRailTab(tab)
    setOpenState(true)
    setTasksOpenState(false)
  }, [])

  const openTasksRail = useCallback((tab: TasksRailTab) => {
    setTasksTab(tab)
    setTasksOpenState(true)
    setOpenState(false)
  }, [])

  const openContextTarget = useCallback((target: ActivityTarget) => {
    setContextTarget(target)
    setContextOpenToken((token) => token + 1)
  }, [])

  const closeContextTarget = useCallback(() => {
    setContextTarget(null)
  }, [])

  const openReader = useCallback((target: ReaderTarget) => {
    setOpenState(false)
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
      setTasksOpen,
      setTasksTab,
      openTasksRail,
      openContextTarget,
      closeContextTarget,
      openReader,
      closeReader
    }),
    [
      setOpen,
      openRail,
      setTasksOpen,
      openTasksRail,
      openContextTarget,
      closeContextTarget,
      openReader,
      closeReader
    ]
  )

  const targetValue = useMemo<ActivityRailContextTargetValue>(
    () => ({ contextTarget, contextOpenToken }),
    [contextTarget, contextOpenToken]
  )

  const panelValue = useMemo<ActivityRailPanelValue>(
    () => ({ open, railTab, tasksOpen, tasksTab, readerTarget }),
    [open, railTab, tasksOpen, tasksTab, readerTarget]
  )

  return (
    <ActivityRailActionsContext.Provider value={actions}>
      <ActivityRailContextTargetContext.Provider value={targetValue}>
        <ActivityRailPanelContext.Provider value={panelValue}>
          {children}
        </ActivityRailPanelContext.Provider>
      </ActivityRailContextTargetContext.Provider>
    </ActivityRailActionsContext.Provider>
  )
}

export function useActivityRailActions(): ActivityRailActionsValue {
  return useContext(ActivityRailActionsContext)
}

export function useActivityRailContextTarget(): ActivityRailContextTargetValue {
  return useContext(ActivityRailContextTargetContext)
}

export function useActivityRailPanel(): ActivityRailPanelValue {
  return useContext(ActivityRailPanelContext)
}
