import { firstListLine } from '@pierre/shared/core-data'
import { FolderKanban, Minus, MoveDownRight, MoveUpRight, Tag } from 'lucide-react'
import type { ReactNode } from 'react'

import { CaseBucketBadge } from '@/shared/components/inspector/case-bucket-badge'
import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { CopyableId } from '@/shared/components/inspector/copy-id-button'
import {
  InspectorSnapshotCard,
  InspectorSnapshotFact as Fact,
  InspectorSnapshotPills
} from '@/shared/components/inspector/inspector-snapshot-card'
import { Badge } from '@/shared/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { formatEuro } from '@/shared/lib/format-fr'
import { PANEL_IDENTITY } from '@/shared/lib/tab-registry'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'
import { cn } from '@/shared/lib/utils'

import type { DebtEpisodeTrend } from '../lib/build-tenant-balance-series'
import type { TenantRepaymentRow } from '../lib/classify-tenants'
import {
  formatContactValue,
  hasContactValue,
  resolveContactStatusBadge
} from '../lib/contact-status'
import { formatDebtRentRatioMonthsOneDecimal } from '../lib/format-repayment'
import { isRepaymentActionId, type RepaymentActionId } from '../lib/repayment-action'
import type { RepaymentGestionnaireAssignment } from '../lib/repayment-advancement'
import {
  getRepaymentBucketMeta,
  type RepaymentBucketId,
  resolveBucketForTenantRow
} from '../lib/repayment-bucket'
import { getRepaymentTagMeta } from '../lib/repayment-tags'
import { RepaymentActionBadge } from './repayment-columns'

const FACT_CLS = 'text-foreground min-w-0 truncate text-xs leading-4 font-normal'
const TREND_ARIA = {
  up: 'Dette en hausse',
  down: 'Dette en baisse',
  flat: 'Dette stable'
} as const

function Tip({ tip, children }: { tip: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex max-w-full min-w-0">{children}</span>} />
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}

const EMPTY_TAGS: readonly string[] = []

export function TenantSnapshotCard({
  tenant,
  debtTrend = 'flat',
  bucket = null,
  lastAction = null,
  tags = EMPTY_TAGS,
  gestionnaire,
  leaseLotId,
  columnValues,
  className
}: {
  tenant: TenantRepaymentRow
  debtTrend?: DebtEpisodeTrend
  bucket?: RepaymentBucketId | null
  lastAction?: RepaymentActionId | null
  tags?: readonly string[]
  gestionnaire: RepaymentGestionnaireAssignment
  leaseLotId?: string | null
  columnValues?: ColumnValuesConfig
  className?: string
}) {
  const rawB = typeof tenant['bucket'] === 'string' ? tenant['bucket'] : undefined
  const bucketMeta = getRepaymentBucketMeta(bucket ?? resolveBucketForTenantRow(tenant, rawB))
  const rawAct = tenant['derniere_action_realisee']
  const action =
    lastAction ?? (typeof rawAct === 'string' && isRepaymentActionId(rawAct) ? rawAct : null)
  const ratio = tenant.ratio_dette_loyer
  const debt =
    ratio != null && ratio > 0
      ? `${formatEuro(tenant.solde_locataire)} · ${formatDebtRentRatioMonthsOneDecimal(ratio)} de loyer`
      : formatEuro(tenant.solde_locataire)
  const lot =
    (typeof tenant['id_lot_principal'] === 'string' ? tenant['id_lot_principal'].trim() : '') ||
    leaseLotId?.trim() ||
    ''
  const ref = (gestionnaire.login?.trim() || gestionnaire.handle?.trim()) ?? ''
  const TrendIcon = debtTrend === 'up' ? MoveUpRight : debtTrend === 'down' ? MoveDownRight : Minus
  const ids = [
    ['Client', tenant.id_client],
    ['Locataire', tenant.id_bail],
    ['Lot', lot]
  ] as const
  const contacts = [
    [
      'Courriel',
      'email',
      typeof tenant['emails_titulaires'] === 'string'
        ? firstListLine(tenant['emails_titulaires'])
        : '',
      tenant['email_status']
    ],
    [
      'Téléphone',
      'telephone',
      typeof tenant['telephones_titulaires'] === 'string'
        ? firstListLine(tenant['telephones_titulaires'])
        : '',
      tenant['telephone_status']
    ]
  ] as const

  return (
    <InspectorSnapshotCard
      icon={PANEL_IDENTITY.repayment.icon}
      title={[tenant.id_client, tenant.id_bail].filter(Boolean).join(' · ') || 'Impayé'}
      copyValue={tenant.id_bail || undefined}
      className={className}
    >
      <Fact label="Dette">
        <span className={cn(FACT_CLS, 'tabular-nums')} title={debt}>
          {debt}
        </span>
        <span
          className={cn(
            'bg-muted inline-flex size-4 shrink-0 items-center justify-center rounded-md',
            debtTrend === 'up' ? 'text-foreground' : 'text-muted-foreground'
          )}
          aria-label={TREND_ARIA[debtTrend]}
        >
          <TrendIcon aria-hidden className="size-3.5" />
        </span>
      </Fact>
      {ids.map(([k, v]) =>
        v ? (
          <Fact key={k} label={k}>
            <CopyableId value={v} />
          </Fact>
        ) : null
      )}
      {contacts.map(([label, kind, val, status]) => {
        const badge = resolveContactStatusBadge(val, status, kind)
        const display = formatContactValue(val)
        return (
          <Fact key={label} label={label}>
            <span className={FACT_CLS} title={hasContactValue(val) ? display : undefined}>
              {display}
            </span>
            {badge ? (
              <Badge variant={badge.variant} className="max-w-full shrink-0">
                {badge.label}
              </Badge>
            ) : null}
          </Fact>
        )
      })}
      <Fact label="Référent">
        {ref ? (
          <CollaboratorChip
            identity={ref}
            title={gestionnaire.handle?.trim() || undefined}
            compact
          />
        ) : (
          <span className={FACT_CLS}>Non affecté</span>
        )}
      </Fact>
      {action ? (
        <Fact label="Dernière action">
          <RepaymentActionBadge
            action={action}
            columnValues={columnValues}
            className="max-w-full"
          />
        </Fact>
      ) : null}
      <InspectorSnapshotPills title="Classement">
        <Tip tip={`Phase : ${bucketMeta.label}`}>
          <CaseBucketBadge
            bucket={bucketMeta}
            columnValues={columnValues}
            icon={<FolderKanban data-icon="inline-start" aria-hidden />}
            className="max-w-full"
          />
        </Tip>
        {tags.map((tag) => (
          <Tip key={tag} tip={`Tag : ${tag}`}>
            <Badge variant="secondary" className="max-w-full min-w-0">
              <Tag data-icon="inline-start" aria-hidden />
              <span className="truncate">{getRepaymentTagMeta(tag).label}</span>
            </Badge>
          </Tip>
        ))}
      </InspectorSnapshotPills>
    </InspectorSnapshotCard>
  )
}
