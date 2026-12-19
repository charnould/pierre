import { CircleAlert, Settings } from 'lucide-react'
import { type ReactNode, useSyncExternalStore } from 'react'

import { Button } from '@/shared/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { Spinner } from '@/shared/components/ui/spinner'
import {
  moduleReady,
  repaymentGapNames,
  type SetupEntry,
  subscribeCustomization,
  useCustomizationStatus
} from '@/shared/lib/instance-customization'
import { requestSetup, useSetupAdministrator } from '@/shared/lib/open-setup'
import { cn } from '@/shared/lib/utils'

export function ModuleGate({
  entry,
  hidden = false,
  children
}: {
  entry: SetupEntry
  hidden?: boolean
  children: ReactNode
}) {
  const status = useCustomizationStatus()
  const administrator = useSetupAdministrator()
  const ready = useSyncExternalStore(subscribeCustomization, () => moduleReady(entry))
  const gaps = useSyncExternalStore(subscribeCustomization, repaymentGapNames)
  if (status === 'ready' && ready) return children
  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        hidden ? 'hidden' : 'flex'
      )}
    >
      {status === 'error' ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CircleAlert />
            </EmptyMedia>
            <EmptyTitle>Impossible de lire le paramétrage du serveur.</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : status !== 'ready' ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Spinner />
            </EmptyMedia>
            <EmptyTitle>Chargement du paramétrage…</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Settings />
            </EmptyMedia>
            <EmptyTitle>Module non paramétré</EmptyTitle>
            {entry === 'repayment' && gaps.length > 0 ? (
              <EmptyDescription>{gaps.join(' · ')}</EmptyDescription>
            ) : null}
          </EmptyHeader>
          {administrator ? (
            <EmptyContent>
              <Button type="button" variant="outline" onClick={() => requestSetup(entry)}>
                Paramétrer
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      )}
    </div>
  )
}
