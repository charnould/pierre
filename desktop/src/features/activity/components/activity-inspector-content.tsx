import type { InsuranceCaseDetail } from '@pierre/shared/insurance'
import type { RelocationRotation } from '@pierre/shared/relocation'
import type { TicketRow } from '@pierre/shared/tickets'
import { FolderX } from 'lucide-react'
import { useEffect, useEffectEvent, useState } from 'react'

import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import {
  type ActivityTarget,
  useActivityRailActions,
  useActivityRailContextTarget
} from '@/features/activity/lib/activity-rail-context'
import { InsuranceCaseDrawer } from '@/features/insurance/components/insurance-case-drawer'
import { RelocationLotDrawer } from '@/features/relocation/components/relocation-lot-drawer'
import { RepaymentInspector } from '@/features/repayment/components/repayment-inspector'
import { TicketReclamationDrawer } from '@/features/tickets/components/ticket-reclamation-drawer'
import { serverApi } from '@/shared/api'
import { InspectorSplit } from '@/shared/components/inspector/inspector-split'
import { InspectorTimelineSkeleton } from '@/shared/components/inspector/inspector-timeline-skeleton'
import { ModuleGate } from '@/shared/components/module-gate'
import { DrawerTitle } from '@/shared/components/ui/drawer'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'

type Fetched =
  | { view: 'insurance'; detail: InsuranceCaseDetail }
  | { view: 'relocation'; today: string; rotation: RelocationRotation }
  | { view: 'tickets'; ticket: TicketRow }

async function loadTarget(url: string, t: ActivityTarget): Promise<Fetched | null> {
  if (t.view === 'insurance' && serverApi.getInsuranceCase) {
    const detail = (await serverApi.getInsuranceCase({ url, id_bail: t.id_bail }))?.data
    return detail ? { view: 'insurance', detail } : null
  }
  if (t.view === 'relocation' && serverApi.getRelocation) {
    const d = (await serverApi.getRelocation({ url }))?.data
    const rot =
      (t.rotationId && d?.rotations.find((r) => r.id_dossier === t.rotationId)) ||
      d?.rotations.find((r) => r.id_lot === t.id_lot)
    return d && rot ? { view: 'relocation', today: d.today, rotation: rot } : null
  }
  if (t.view === 'tickets' && serverApi.getTickets) {
    const res = await serverApi.getTickets({
      url,
      limit: 1,
      filters: { id_reclamation: [t.id_reclamation] }
    })
    const ticket = res?.data?.[0]
    return ticket ? { view: 'tickets', ticket } : null
  }
  return null
}

function useTargetFetch(url: string | undefined, target: ActivityTarget | null) {
  const key =
    !url || !target
      ? ''
      : target.view === 'insurance'
        ? `i\0${url}\0${target.id_bail}`
        : target.view === 'relocation'
          ? `r\0${url}\0${target.id_lot}\0${target.rotationId ?? ''}`
          : target.view === 'tickets'
            ? `t\0${url}\0${target.id_reclamation}`
            : ''
  const [state, setState] = useState<{
    key: string
    data: Fetched | null
    settled: boolean
  }>({
    key: '',
    data: null,
    settled: false
  })
  const loadCurrentTarget = useEffectEvent((targetUrl: string) =>
    target ? loadTarget(targetUrl, target) : Promise.resolve(null)
  )
  useEffect(() => {
    if (!key || !url) return
    let cancelled = false
    void loadCurrentTarget(url)
      .then((data) => !cancelled && setState({ key, data, settled: true }))
      .catch(() => !cancelled && setState({ key, data: null, settled: true }))
    return () => {
      cancelled = true
    }
  }, [key, url])
  return !key
    ? { data: null, settled: true }
    : state.key === key
      ? state
      : { data: null, settled: false }
}

export function ActivityInspectorContent(p: {
  url: string | undefined
  userLogin: string
  notifications: NotificationsApi
}) {
  const { closeContextTarget } = useActivityRailActions()
  const { contextTarget: t, contextOpenToken } = useActivityRailContextTarget()
  const fetched = useTargetFetch(p.url, t)
  if (!t) return null

  if (t.view === 'repayment') {
    return (
      <ModuleGate entry="repayment">
        <RepaymentInspector
          url={p.url}
          userLogin={p.userLogin}
          notifications={p.notifications}
          tenantId={t.tenantId}
          clientId={t.clientId}
          notificationId={t.activityId}
          sheetOpenToken={contextOpenToken}
          onClose={closeContextTarget}
        />
      </ModuleGate>
    )
  }
  if (t.view !== 'insurance' && t.view !== 'relocation' && t.view !== 'tickets') return null

  const meta =
    t.view === 'insurance'
      ? [
          t.id_bail,
          'Dossier introuvable',
          `Le dossier assurance ${t.id_bail} n’est plus disponible.`
        ]
      : t.view === 'relocation'
        ? [t.id_lot, 'Lot introuvable', `La rotation du lot ${t.id_lot} n’est plus en cours.`]
        : [
            t.id_reclamation,
            'Dossier introuvable',
            `La réclamation ${t.id_reclamation} n’est plus disponible.`
          ]

  if (!fetched.settled || !fetched.data || fetched.data.view !== t.view) {
    return (
      <>
        <DrawerTitle className="sr-only">{meta[0]}</DrawerTitle>
        {!fetched.settled ? (
          <InspectorSplit
            left={<InspectorTimelineSkeleton variant="ticket" pane="present" />}
            right={<InspectorTimelineSkeleton variant="ticket" pane="history" />}
          />
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FolderX />
              </EmptyMedia>
              <EmptyTitle>{meta[1]}</EmptyTitle>
              <EmptyDescription>{meta[2]}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </>
    )
  }
  const shared = {
    url: p.url,
    userLogin: p.userLogin,
    open: true,
    onOpenChange: (next: boolean) => {
      if (!next) closeContextTarget()
    },
    sheetOpenToken: contextOpenToken,
    embedded: true,
    highlightActivityId: t.activityId
  }
  if (fetched.data.view === 'insurance')
    return (
      <InsuranceCaseDrawer
        {...shared}
        caseRow={fetched.data.detail}
        initialDetail={fetched.data.detail}
      />
    )
  if (fetched.data.view === 'relocation')
    return (
      <RelocationLotDrawer
        {...shared}
        today={fetched.data.today}
        rotation={fetched.data.rotation}
      />
    )
  if (t.view !== 'tickets') return null
  return (
    <ModuleGate entry="tickets">
      <TicketReclamationDrawer
        {...shared}
        ticket={fetched.data.ticket}
        initialComposeMode={null}
        onPostNote={async (content) => {
          const res = await p.notifications.createActivity({
            module: 'reclamations',
            targetRef: t.id_reclamation,
            type: 'note',
            content
          })
          return res?.data?.id ?? null
        }}
      />
    </ModuleGate>
  )
}
