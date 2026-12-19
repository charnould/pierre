import { firstListLine } from '@pierre/shared/core-data'
import { FolderKanban, Minus, MoveDownRight, MoveUpRight } from 'lucide-react'
import { memo } from 'react'

import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { CopyableId } from '@/shared/components/inspector/copy-id-button'
import {
  InspectorSnapshotCard,
  InspectorSnapshotFact as SnapshotFact,
  InspectorSnapshotPills
} from '@/shared/components/inspector/inspector-snapshot-card'
import { Badge } from '@/shared/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { PANEL_IDENTITY } from '@/shared/lib/tab-registry'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'
import { cn } from '@/shared/lib/utils'

import { type DebtEpisodeTrend } from '../lib/build-tenant-balance-series'
import type { TenantRepaymentRow } from '../lib/classify-tenants'
import {
  formatContactValue,
  hasContactValue,
  resolveContactStatusBadge
} from '../lib/contact-status'
import { formatDebtRentRatioMonthsOneDecimal, formatEuro } from '../lib/format-repayment'
import { isRepaymentActionId, type RepaymentActionId } from '../lib/repayment-action'
import type { RepaymentGestionnaireAssignment } from '../lib/repayment-advancement'
import {
  getRepaymentBucketMeta,
  type RepaymentBucketId,
  resolveBucketForTenantRow
} from '../lib/repayment-bucket'
import { InspectorFactText } from './inspector-fact-line'
import { RepaymentActionBadge, RepaymentBucketBadge, RepaymentTagBadge } from './repayment-cells'

const TREND_ARIA: Record<DebtEpisodeTrend, string> = {
  up: 'Dette en hausse',
  down: 'Dette en baisse',
  flat: 'Dette stable'
}

type TenantSnapshotCardProps = {
  tenant: TenantRepaymentRow
  debtTrend?: DebtEpisodeTrend
  bucket?: RepaymentBucketId | null
  lastAction?: RepaymentActionId | null
  tags?: readonly string[]
  gestionnaire: RepaymentGestionnaireAssignment
  leaseLotId?: string | null
  columnValues?: ColumnValuesConfig
  className?: string
}

function debtLineParts(
  solde: number,
  ratio: number | null | undefined
): { amount: string; rentEquiv: string | null } {
  const amount = formatEuro(solde)
  if (ratio == null || ratio <= 0) return { amount, rentEquiv: null }
  return { amount, rentEquiv: formatDebtRentRatioMonthsOneDecimal(ratio) }
}

function GestionnaireFact({ assignment }: { assignment: RepaymentGestionnaireAssignment }) {
  const login = assignment.login?.trim() ?? ''
  const handle = assignment.handle?.trim() ?? ''
  const identity = login || handle

  if (!identity) return <InspectorFactText>Non affecté</InspectorFactText>

  return <CollaboratorChip identity={identity} title={handle || undefined} compact />
}

function ContactValue({
  kind,
  value,
  status
}: {
  kind: 'email' | 'telephone'
  value: unknown
  status: unknown
}) {
  const badge = resolveContactStatusBadge(value, status, kind)
  const display = formatContactValue(value)
  const present = hasContactValue(value)

  return (
    <>
      <InspectorFactText title={present ? display : undefined}>{display}</InspectorFactText>
      {badge ? (
        <Badge variant={badge.variant} className="max-w-full shrink-0">
          {badge.label}
        </Badge>
      ) : null}
    </>
  )
}

function DebtTrendIcon({ trend }: { trend: DebtEpisodeTrend }) {
  const Icon = trend === 'up' ? MoveUpRight : trend === 'down' ? MoveDownRight : Minus
  return (
    <span
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center rounded-md',
        trend === 'up' && 'bg-muted text-foreground',
        trend === 'down' && 'bg-muted text-muted-foreground',
        trend === 'flat' && 'bg-muted text-muted-foreground'
      )}
      aria-label={TREND_ARIA[trend]}
    >
      <Icon aria-hidden className="size-3.5" />
    </span>
  )
}

export const TenantSnapshotCard = memo(function TenantSnapshotCard({
  tenant,
  debtTrend = 'flat',
  bucket = null,
  lastAction = null,
  tags = [],
  gestionnaire,
  leaseLotId,
  columnValues,
  className
}: TenantSnapshotCardProps) {
  const debt = debtLineParts(tenant.solde_locataire, tenant.ratio_dette_loyer)
  const displayBucket =
    bucket ??
    resolveBucketForTenantRow(tenant, typeof tenant.bucket === 'string' ? tenant.bucket : undefined)
  const displayAction =
    lastAction ??
    (typeof tenant.derniere_action_realisee === 'string' &&
    isRepaymentActionId(tenant.derniere_action_realisee)
      ? tenant.derniere_action_realisee
      : null)

  const debtLabel = debt.rentEquiv ? `${debt.amount} · ${debt.rentEquiv} de loyer` : debt.amount
  const tenantLot =
    (typeof tenant.id_lot_principal === 'string' ? tenant.id_lot_principal.trim() : '') ||
    leaseLotId?.trim() ||
    ''
  const cardTitle = [tenant.id_client, tenant.id_bail].filter(Boolean).join(' · ') || 'Impayé'
  const primaryEmail =
    typeof tenant.emails_titulaires === 'string' ? firstListLine(tenant.emails_titulaires) : ''
  const primaryPhone =
    typeof tenant.telephones_titulaires === 'string'
      ? firstListLine(tenant.telephones_titulaires)
      : ''

  return (
    <InspectorSnapshotCard
      icon={PANEL_IDENTITY.repayment.icon}
      title={cardTitle}
      copyValue={tenant.id_bail || undefined}
      className={className}
    >
      <SnapshotFact label="Dette">
        <InspectorFactText className="min-w-0 truncate tabular-nums" title={debtLabel}>
          {debtLabel}
        </InspectorFactText>
        <DebtTrendIcon trend={debtTrend} />
      </SnapshotFact>

      {tenant.id_client ? (
        <SnapshotFact label="Client">
          <CopyableId value={tenant.id_client} />
        </SnapshotFact>
      ) : null}

      {tenant.id_bail ? (
        <SnapshotFact label="Locataire">
          <CopyableId value={tenant.id_bail} />
        </SnapshotFact>
      ) : null}

      {tenantLot ? (
        <SnapshotFact label="Lot">
          <CopyableId value={tenantLot} />
        </SnapshotFact>
      ) : null}

      <SnapshotFact label="Courriel">
        <ContactValue kind="email" value={primaryEmail} status={tenant.email_status} />
      </SnapshotFact>

      <SnapshotFact label="Téléphone">
        <ContactValue kind="telephone" value={primaryPhone} status={tenant.telephone_status} />
      </SnapshotFact>

      <SnapshotFact label="Référent">
        <GestionnaireFact assignment={gestionnaire} />
      </SnapshotFact>

      {displayAction ? (
        <SnapshotFact label="Dernière action">
          <RepaymentActionBadge
            action={displayAction}
            columnValues={columnValues}
            className="max-w-full"
          />
        </SnapshotFact>
      ) : null}

      <InspectorSnapshotPills title="Classement">
        <Tooltip>
          <TooltipTrigger
            render={
              <span className="inline-flex max-w-full min-w-0">
                <RepaymentBucketBadge
                  bucket={displayBucket}
                  columnValues={columnValues}
                  icon={<FolderKanban data-icon="inline-start" aria-hidden />}
                  className="max-w-full"
                />
              </span>
            }
          />
          <TooltipContent>{`Phase : ${getRepaymentBucketMeta(displayBucket).label}`}</TooltipContent>
        </Tooltip>
        {tags.map((tag) => (
          <Tooltip key={tag}>
            <TooltipTrigger
              render={
                <span className="inline-flex max-w-full min-w-0">
                  <RepaymentTagBadge tag={tag} className="max-w-full" />
                </span>
              }
            />
            <TooltipContent>{`Tag : ${tag}`}</TooltipContent>
          </Tooltip>
        ))}
      </InspectorSnapshotPills>
    </InspectorSnapshotCard>
  )
})
