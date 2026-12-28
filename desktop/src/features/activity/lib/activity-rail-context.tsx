import { createContext, type ReactNode, use, useMemo, useState } from 'react'

import type { ReaderTarget } from '@/features/activity/lib/reader-target'

export type ActivityTarget =
  | {
      view: 'repayment'
      tenantId: string
      clientId?: string | null
      activityId?: number
    }
  | { view: 'insurance'; id_bail: string; activityId?: number }
  | {
      view: 'relocation'
      id_lot: string
      rotationId?: string
      activityId?: number
    }
  | { view: 'tickets'; id_reclamation: string; activityId?: number }
  | { view: 'automations'; automationId: string; activityId?: number }
  | { view: 'updates'; slug: string; title: string; date: string }

export type ActivityRailTab = 'notifications' | 'mine' | 'delegated' | 'team'

type ActionsValue = {
  setOpen: (open: boolean) => void
  setRailTab: (tab: ActivityRailTab) => void
  openRail: (tab: ActivityRailTab) => void
  openContextTarget: (target: ActivityTarget) => void
  closeContextTarget: () => void
  openReader: (target: ReaderTarget) => void
  closeReader: () => void
}
type TargetValue = {
  contextTarget: ActivityTarget | null
  contextOpenToken: number
}
type PanelValue = {
  open: boolean
  railTab: ActivityRailTab
  readerTarget: ReaderTarget | null
}

function noop() {}
const ActionsCtx = createContext<ActionsValue>({
  setOpen: noop,
  setRailTab: noop,
  openRail: noop,
  openContextTarget: noop,
  closeContextTarget: noop,
  openReader: noop,
  closeReader: noop
})
const TargetCtx = createContext<TargetValue>({
  contextTarget: null,
  contextOpenToken: 0
})
const PanelCtx = createContext<PanelValue>({
  open: false,
  railTab: 'notifications',
  readerTarget: null
})

export function ActivityRailProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [railTab, setRailTab] = useState<ActivityRailTab>('notifications')
  const [contextTarget, setContextTarget] = useState<ActivityTarget | null>(null)
  const [contextOpenToken, setContextOpenToken] = useState(0)
  const [readerTarget, setReaderTarget] = useState<ReaderTarget | null>(null)

  const actions = useMemo<ActionsValue>(
    () => ({
      setOpen,
      setRailTab,
      openRail: (tab) => (setRailTab(tab), setOpen(true)),
      openContextTarget: (t) => (setContextTarget(t), setContextOpenToken((n) => n + 1)),
      closeContextTarget: () => setContextTarget(null),
      openReader: (t) => (setOpen(false), setContextTarget(null), setReaderTarget(t)),
      closeReader: () => setReaderTarget(null)
    }),
    []
  )
  const targetVal = useMemo(
    () => ({ contextTarget, contextOpenToken }),
    [contextTarget, contextOpenToken]
  )
  const panelVal = useMemo(() => ({ open, railTab, readerTarget }), [open, railTab, readerTarget])

  return (
    <ActionsCtx value={actions}>
      <TargetCtx value={targetVal}>
        <PanelCtx value={panelVal}>{children}</PanelCtx>
      </TargetCtx>
    </ActionsCtx>
  )
}

export function useActivityRailActions() {
  return use(ActionsCtx)
}
export function useActivityRailContextTarget() {
  return use(TargetCtx)
}
export function useActivityRailPanel() {
  return use(PanelCtx)
}
