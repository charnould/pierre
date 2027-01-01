import { UNIT_SUMMARY_COLUMNS, type UnitRow } from '@pierre/shared/units'
import { useRef, useState } from 'react'
import { useDefaultLayout } from 'react-resizable-panels'

import { DossierCards } from '@/features/about/components/dossier-cards'
import { DossierChat } from '@/features/about/components/dossier-chat'
import { serverApi } from '@/shared/api'
import {
  InspectorHistoryPane,
  InspectorPresentPane
} from '@/shared/components/inspector/inspector-split'
import {
  InspectorTimelineFilterBar,
  InspectorTimelineList,
  LeaseSelect
} from '@/shared/components/inspector/inspector-timeline-pane'
import { InspectorTimelineSkeleton } from '@/shared/components/inspector/inspector-timeline-skeleton'
import { ErpTimelineEvent } from '@/shared/components/timeline/erp-timeline-event'
import { Button } from '@/shared/components/ui/button'
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from '@/shared/components/ui/empty'
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup
} from '@/shared/components/ui/resizable'
import { Tabs, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import { UnitSearch } from '@/shared/components/unit-search'
import { useInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import {
  type InspectorTimelineFilter,
  mergeInspectorTimeline
} from '@/shared/lib/timeline/inspector-timeline'

const ALL: InspectorTimelineFilter = { mode: 'all' }

/** `leaseId` est null pour un lot vacant. */
type Selection = {
  unit: UnitRow
  scope: 'locataire' | 'logement'
  leaseId: string | null
  lotId: string
}

function selectUnit(unit: UnitRow): Selection {
  const leaseId = unit.id_bail ?? null
  return { unit, scope: leaseId ? 'locataire' : 'logement', leaseId, lotId: unit.id_lot }
}

export function AboutView(p: { url: string; unit: UnitRow; onClose: () => void }) {
  const { url } = p
  const [selection, setSelection] = useState(() => selectUnit(p.unit))
  const [filter, setFilter] = useState<InspectorTimelineFilter>(ALL)
  const scrollRef = useRef<HTMLDivElement>(null)
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: 'synthese',
    storage: localStorage,
    onlySaveAfterUserInteractions: true
  })

  // Le dossier ouvert pilote les trois colonnes. C’est aussi, tel quel, le `payload` de l’IA.
  const leaseId = selection.scope === 'locataire' ? selection.leaseId : null
  const unitId = leaseId ? null : selection.lotId
  const dossierKey = leaseId ?? selection.lotId
  const { timeline, loading, refresh } = useInspectorTimeline({
    url,
    leaseId,
    unitId,
    enabled: true
  })
  const entries = mergeInspectorTimeline({
    caseActivities: [],
    timelineEvents: timeline?.evenements
  })

  function openDossier(next: Selection) {
    setFilter(ALL)
    setSelection(next)
  }

  return (
    <div
      data-tab-panel
      className="bg-background flex min-h-0 min-w-0 flex-1 justify-center overflow-hidden"
    >
      <div className="flex min-h-0 w-full max-w-384 min-w-0 gap-4 p-4">
        <InspectorPresentPane>
          <div className="flex flex-col gap-3">
            <UnitSearch
              id="synthese-recherche"
              label="Chercher un locataire ou un logement"
              placeholder="Nom, téléphone, adresse, identifiant…"
              columns={UNIT_SUMMARY_COLUMNS}
              search={(query) => serverApi.searchUnits({ url, query })}
              onSelect={(unit) => {
                if (!unit) return
                openDossier(selectUnit(unit))
                refresh()
              }}
              autoFocus
              defaultUnit={selection.unit}
              onClose={p.onClose}
              closeLabel="Fermer le dossier"
            />
            <div className="flex items-center justify-between gap-2">
              <Tabs
                value={selection.scope}
                onValueChange={(scope: Selection['scope']) => openDossier({ ...selection, scope })}
              >
                <TabsList>
                  <TabsTrigger value="locataire" disabled={!selection.leaseId}>
                    Locataire
                  </TabsTrigger>
                  <TabsTrigger value="logement">Logement</TabsTrigger>
                </TabsList>
              </Tabs>
              {leaseId && (
                <LeaseSelect
                  activeLeaseId={leaseId}
                  relatedLeases={timeline?.autres_baux}
                  onSelectLease={(next) =>
                    openDossier({
                      ...selection,
                      leaseId: next,
                      lotId:
                        timeline?.autres_baux?.find((lease) => lease.id_bail === next)
                          ?.id_lot_principal ?? selection.lotId
                    })
                  }
                />
              )}
            </div>
            {loading && <InspectorTimelineSkeleton variant="repayment" pane="present" />}
            {timeline && <DossierCards unit={selection.unit} timeline={timeline} />}
          </div>
        </InspectorPresentPane>
        <ResizablePanelGroup
          id="synthese"
          className="min-w-0 flex-1"
          defaultLayout={defaultLayout}
          onLayoutChanged={onLayoutChanged}
        >
          <ResizablePanel id="historique" minSize="20rem" className="flex">
            <InspectorHistoryPane
              ref={scrollRef}
              header={
                <InspectorTimelineFilterBar
                  entries={entries}
                  filter={filter}
                  onFilterChange={setFilter}
                />
              }
            >
              {timeline ? (
                <InspectorTimelineList
                  key={dossierKey}
                  entries={entries}
                  filter={filter}
                  scrollRootRef={scrollRef}
                  alerts={timeline.alertes}
                  renderEntry={(entry, _index, meta) =>
                    entry.kind === 'timeline' ? (
                      <ErpTimelineEvent
                        key={entry.id}
                        event={entry.event}
                        provenance={entry.provenance}
                        showDay={meta?.showDay}
                        newDay={meta?.newDay}
                        workOrderMeta={meta?.workOrderMeta}
                        dataTimelineId={entry.id}
                      />
                    ) : null
                  }
                />
              ) : loading ? (
                <InspectorTimelineSkeleton variant="repayment" pane="history" />
              ) : (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>Ce dossier n’a pas pu être chargé.</EmptyTitle>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button type="button" variant="outline" onClick={refresh}>
                      Réessayer
                    </Button>
                  </EmptyContent>
                </Empty>
              )}
            </InspectorHistoryPane>
          </ResizablePanel>
          <ResizableHandle aria-label="Largeur de la discussion" />
          <ResizablePanel
            id="agent"
            defaultSize="24rem"
            minSize="20rem"
            groupResizeBehavior="preserve-pixel-size"
            className="flex"
          >
            <DossierChat
              key={dossierKey}
              url={url}
              payload={leaseId ? { id_bail: leaseId } : { id_lot: selection.lotId }}
              hasOtherLeases={Boolean(leaseId && timeline?.autres_baux?.length)}
            />
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  )
}
