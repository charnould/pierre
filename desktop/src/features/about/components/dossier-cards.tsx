import type { TimelineResponse } from '@pierre/shared/timeline'
import type { UnitRow } from '@pierre/shared/units'
import { Hourglass } from 'lucide-react'

import { contextFacts, type DossierFact, openFacts } from '@/features/about/lib/dossier-facts'
import { CopyableId } from '@/shared/components/inspector/copy-id-button'
import {
  InspectorSnapshotCard,
  InspectorSnapshotFact
} from '@/shared/components/inspector/inspector-snapshot-card'
import { Badge } from '@/shared/components/ui/badge'
import { PANEL_IDENTITY } from '@/shared/lib/tab-registry'

function Facts({ facts }: { facts: readonly DossierFact[] }) {
  return facts.map((fact, index) => (
    <InspectorSnapshotFact key={`${fact.label}-${index}`} label={fact.label}>
      {fact.copyable ? (
        <span className="text-xs">
          <CopyableId value={fact.value} />
        </span>
      ) : (
        <span
          className="text-foreground min-w-0 truncate text-xs leading-4 tabular-nums"
          title={fact.value}
        >
          {fact.value}
        </span>
      )}
      {fact.late && <Badge variant="destructive">En retard</Badge>}
    </InspectorSnapshotFact>
  ))
}

export function DossierCards(p: { unit: UnitRow; timeline: TimelineResponse }) {
  const open = openFacts(p.timeline)
  return (
    <>
      <InspectorSnapshotCard
        icon={PANEL_IDENTITY.about.icon}
        title={p.timeline.cible.id}
        copyValue={p.timeline.cible.id}
      >
        <Facts facts={contextFacts(p.unit, p.timeline)} />
      </InspectorSnapshotCard>
      {open.length > 0 && (
        <InspectorSnapshotCard icon={Hourglass} title="En cours">
          <Facts facts={open} />
        </InspectorSnapshotCard>
      )}
    </>
  )
}
