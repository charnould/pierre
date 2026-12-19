import type { InsuranceCaseDetail } from '@pierre/shared/insurance'
import type { RelocationRotation } from '@pierre/shared/relocation'
import { FolderX } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import {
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
import type { TicketRow } from '@/shared/types/tickets'

type ActivityInspectorContentProps = {
  url: string | undefined
  userLogin: string
  notifications: NotificationsApi
}

type TicketState = {
  key: string
  ticket: TicketRow | null
  settled: boolean
}

type RelocationState = {
  key: string
  today: string
  rotation: RelocationRotation | null
  settled: boolean
}

type InsuranceState = {
  key: string
  detail: InsuranceCaseDetail | null
  settled: boolean
}

async function fetchInsuranceCase(
  url: string,
  idBail: string
): Promise<InsuranceCaseDetail | null> {
  if (!serverApi.getInsuranceCase) return null
  const response = await serverApi.getInsuranceCase({ url, id_bail: idBail })
  return response?.data ?? null
}

async function fetchRelocationRotation(
  url: string,
  unitId: string,
  rotationId?: string
): Promise<{ today: string; rotation: RelocationRotation | null }> {
  if (!serverApi.getRelocation) return { today: '', rotation: null }
  const response = await serverApi.getRelocation({ url })
  if (!response?.data) return { today: '', rotation: null }
  const { today, rotations } = response.data
  const rotation =
    (rotationId ? rotations.find((r) => r.id_dossier === rotationId) : undefined) ??
    rotations.find((r) => r.id_lot === unitId) ??
    null
  return { today, rotation }
}

async function fetchTicketRow(url: string, ticketId: string): Promise<TicketRow | null> {
  if (!serverApi.getTickets) return null
  const response = await serverApi.getTickets({
    url,
    limit: 1,
    filters: { id_reclamation: [ticketId] }
  })
  return response?.data?.[0] ?? null
}

function TicketInspectorState({ ticketId, loading }: { ticketId: string; loading: boolean }) {
  if (loading) {
    return (
      <>
        <DrawerTitle className="sr-only">{ticketId}</DrawerTitle>
        <InspectorSplit
          left={<InspectorTimelineSkeleton variant="ticket" pane="present" />}
          right={<InspectorTimelineSkeleton variant="ticket" pane="history" />}
        />
      </>
    )
  }

  return (
    <>
      <DrawerTitle className="sr-only">{ticketId}</DrawerTitle>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderX />
          </EmptyMedia>
          <EmptyTitle>Dossier introuvable</EmptyTitle>
          <EmptyDescription>La réclamation {ticketId} n’est plus disponible.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    </>
  )
}

/** Contenu de l’Inspector droit ; ActivityPanel fournit le Drawer frère. */
export function ActivityInspectorContent({
  url,
  userLogin,
  notifications
}: ActivityInspectorContentProps) {
  const { closeContextTarget } = useActivityRailActions()
  const { contextTarget, contextOpenToken } = useActivityRailContextTarget()
  const ticketKey =
    contextTarget?.view === 'tickets' ? `${url ?? ''}\u0000${contextTarget.id_reclamation}` : ''
  const [ticketState, setTicketState] = useState<TicketState>({
    key: '',
    ticket: null,
    settled: false
  })
  const relocationKey =
    contextTarget?.view === 'relocation'
      ? `${url ?? ''}\u0000${contextTarget.id_lot}\u0000${contextTarget.rotationId ?? ''}`
      : ''
  const [relocationState, setRelocationState] = useState<RelocationState>({
    key: '',
    today: '',
    rotation: null,
    settled: false
  })
  const insuranceKey =
    contextTarget?.view === 'insurance' ? `${url ?? ''}\u0000${contextTarget.id_bail}` : ''
  const [insuranceState, setInsuranceState] = useState<InsuranceState>({
    key: '',
    detail: null,
    settled: false
  })

  useEffect(() => {
    if (!contextTarget || contextTarget.view !== 'insurance' || !url) return

    let cancelled = false
    void fetchInsuranceCase(url, contextTarget.id_bail)
      .then((detail) => {
        if (!cancelled) setInsuranceState({ key: insuranceKey, detail, settled: true })
      })
      .catch(() => {
        if (!cancelled) setInsuranceState({ key: insuranceKey, detail: null, settled: true })
      })
    return () => {
      cancelled = true
    }
  }, [contextTarget, insuranceKey, url])

  useEffect(() => {
    if (!contextTarget || contextTarget.view !== 'relocation' || !url) return

    let cancelled = false
    void fetchRelocationRotation(url, contextTarget.id_lot, contextTarget.rotationId)
      .then(({ today, rotation }) => {
        if (!cancelled) setRelocationState({ key: relocationKey, today, rotation, settled: true })
      })
      .catch(() => {
        if (!cancelled) {
          setRelocationState({ key: relocationKey, today: '', rotation: null, settled: true })
        }
      })
    return () => {
      cancelled = true
    }
  }, [contextTarget, relocationKey, url])

  useEffect(() => {
    if (!contextTarget || contextTarget.view !== 'tickets' || !url) return

    let cancelled = false
    void fetchTicketRow(url, contextTarget.id_reclamation)
      .then((ticket) => {
        if (!cancelled) setTicketState({ key: ticketKey, ticket, settled: true })
      })
      .catch(() => {
        if (!cancelled) setTicketState({ key: ticketKey, ticket: null, settled: true })
      })
    return () => {
      cancelled = true
    }
  }, [contextTarget, ticketKey, url])

  const handlePostNote = useCallback(
    async (content: string) => {
      if (!contextTarget || contextTarget.view !== 'tickets') return null
      const response = await notifications.createActivity({
        module: 'reclamations',
        targetRef: contextTarget.id_reclamation,
        type: 'note',
        content
      })
      return response?.data?.id ?? null
    },
    [contextTarget, notifications]
  )

  if (!contextTarget) return null

  if (contextTarget.view === 'repayment') {
    return (
      <ModuleGate entry="repayment">
        <RepaymentInspector
          url={url}
          userLogin={userLogin}
          notifications={notifications}
          tenantId={contextTarget.tenantId}
          clientId={contextTarget.clientId}
          notificationId={contextTarget.activityId}
          sheetOpenToken={contextOpenToken}
          onClose={closeContextTarget}
        />
      </ModuleGate>
    )
  }

  if (contextTarget.view === 'insurance') {
    const currentInsurance = !url
      ? { key: insuranceKey, detail: null, settled: true }
      : insuranceState.key === insuranceKey
        ? insuranceState
        : { key: insuranceKey, detail: null, settled: false }

    if (!currentInsurance.settled) {
      return (
        <>
          <DrawerTitle className="sr-only">{contextTarget.id_bail}</DrawerTitle>
          <InspectorSplit
            left={<InspectorTimelineSkeleton variant="ticket" pane="present" />}
            right={<InspectorTimelineSkeleton variant="ticket" pane="history" />}
          />
        </>
      )
    }

    if (!currentInsurance.detail) {
      return (
        <>
          <DrawerTitle className="sr-only">{contextTarget.id_bail}</DrawerTitle>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FolderX />
              </EmptyMedia>
              <EmptyTitle>Dossier introuvable</EmptyTitle>
              <EmptyDescription>
                Le dossier assurance {contextTarget.id_bail} n’est plus disponible.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </>
      )
    }

    return (
      <InsuranceCaseDrawer
        url={url}
        userLogin={userLogin}
        open
        onOpenChange={(next) => {
          if (!next) closeContextTarget()
        }}
        sheetOpenToken={contextOpenToken}
        embedded
        caseRow={currentInsurance.detail}
        initialDetail={currentInsurance.detail}
        highlightActivityId={contextTarget.activityId}
      />
    )
  }

  if (contextTarget.view === 'relocation') {
    const currentRelocation = !url
      ? { key: relocationKey, today: '', rotation: null, settled: true }
      : relocationState.key === relocationKey
        ? relocationState
        : { key: relocationKey, today: '', rotation: null, settled: false }

    if (!currentRelocation.settled) {
      return (
        <>
          <DrawerTitle className="sr-only">{contextTarget.id_lot}</DrawerTitle>
          <InspectorSplit
            left={<InspectorTimelineSkeleton variant="ticket" pane="present" />}
            right={<InspectorTimelineSkeleton variant="ticket" pane="history" />}
          />
        </>
      )
    }

    if (!currentRelocation.rotation) {
      return (
        <>
          <DrawerTitle className="sr-only">{contextTarget.id_lot}</DrawerTitle>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FolderX />
              </EmptyMedia>
              <EmptyTitle>Lot introuvable</EmptyTitle>
              <EmptyDescription>
                La rotation du lot {contextTarget.id_lot} n’est plus en cours.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </>
      )
    }

    return (
      <RelocationLotDrawer
        url={url}
        userLogin={userLogin}
        today={currentRelocation.today}
        open
        onOpenChange={(next) => {
          if (!next) closeContextTarget()
        }}
        sheetOpenToken={contextOpenToken}
        embedded
        rotation={currentRelocation.rotation}
        highlightActivityId={contextTarget.activityId}
      />
    )
  }

  if (contextTarget.view !== 'tickets') return null

  const currentTicketState = !url
    ? { key: ticketKey, ticket: null, settled: true }
    : ticketState.key === ticketKey
      ? ticketState
      : { key: ticketKey, ticket: null, settled: false }

  if (!currentTicketState.settled || !currentTicketState.ticket) {
    return (
      <TicketInspectorState
        ticketId={contextTarget.id_reclamation}
        loading={!currentTicketState.settled}
      />
    )
  }

  return (
    <ModuleGate entry="tickets">
      <TicketReclamationDrawer
        url={url}
        userLogin={userLogin}
        open
        onOpenChange={(next) => {
          if (!next) closeContextTarget()
        }}
        sheetOpenToken={contextOpenToken}
        embedded
        ticket={currentTicketState.ticket}
        initialComposeMode={null}
        highlightActivityId={contextTarget.activityId}
        onPostNote={handlePostNote}
      />
    </ModuleGate>
  )
}
