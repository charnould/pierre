import type { AutomationRecord } from '@pierre/shared/automations'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'

import { useNotificationTimeline } from '@/features/activity/hooks/use-notification-timeline'
import { buildAutomationRunEntries } from '@/features/automations/lib/automation-runs'
import { Button } from '@/shared/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/shared/components/ui/dropdown-menu'

function stop(e: React.SyntheticEvent) {
  return e.stopPropagation()
}

export function AutomationRunsMenu({
  automation,
  url
}: {
  automation: AutomationRecord
  url?: string
}) {
  const [open, setOpen] = useState(false)
  const { rows, initialLoading } = useNotificationTimeline(
    url,
    'automatisations',
    automation.id,
    open
  )
  const entries = buildAutomationRunEntries(automation, rows)

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="inline"
            size="inline"
            className="shrink-0"
            aria-label="Historique des rapports"
            onClick={stop}
            onPointerDown={stop}
          />
        }
      >
        Historique
        <ChevronDown data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-48" onClick={stop}>
        <DropdownMenuGroup>
          {initialLoading || entries.length === 0 ? (
            <DropdownMenuItem disabled>
              {initialLoading ? 'Chargement…' : 'Aucun élément généré'}
            </DropdownMenuItem>
          ) : (
            entries.map((entry) => (
              <DropdownMenuItem
                key={entry.id}
                stacked
                onClick={() => {
                  const html = entry.target.content?.trim()
                  if (html) void window.api?.openAutomationReport({ html })
                  setOpen(false)
                }}
              >
                <span className="text-foreground text-sm whitespace-nowrap tabular-nums">
                  {entry.label}
                </span>
                <span className="text-muted-foreground text-xs">{entry.subtitle}</span>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
