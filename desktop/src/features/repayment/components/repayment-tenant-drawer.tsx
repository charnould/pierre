import type { Activity } from '@pierre/shared/activities'
import { rcsComposePayload } from '@pierre/shared/rcs-message'
import { useCallback, useEffect, useRef, useState } from 'react'

import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { CaseInspectorDrawer } from '@/shared/components/inspector/case-inspector-drawer'
import type { TimelineRenderMeta } from '@/shared/components/inspector/inspector-timeline-pane'
import { InspectorTimelineSkeleton } from '@/shared/components/inspector/inspector-timeline-skeleton'
import {
  TimelineEnvelope,
  TimelineSwissRow,
  type TimelineTone
} from '@/shared/components/timeline/timeline-envelope'
import { Drawer, DrawerContent } from '@/shared/components/ui/drawer'
import { toast } from '@/shared/components/ui/toast'
import { useCaseActivityActions } from '@/shared/hooks/use-case-activity-actions'
import { useInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import { formatEuro, formatSignedEuro } from '@/shared/lib/format-fr'
import { formatInspectorTimelineDateline } from '@/shared/lib/timeline/activity-notification-date'
import {
  type InspectorTimelineEntry,
  mergeInspectorTimeline
} from '@/shared/lib/timeline/inspector-timeline'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'

import { useRepaymentOutboundState } from '../hooks/use-repayment-outbound-state'
import { useRepaymentTenantTimeline } from '../hooks/use-repayment-tenant-timeline'
import { movementCategoryLabel } from '../lib/build-repayment-timeline'
import { debtEpisodeTrend } from '../lib/build-tenant-balance-series'
import { type ChronologyEntry, chronologyFromActivities } from '../lib/case-file-chronology'
import type { TenantRepaymentRow } from '../lib/classify-tenants'
import { formatPeriodeLabel } from '../lib/format-repayment'
import {
  deriveRepaymentAdvancementFromSorted,
  deriveRepaymentGestionnaireFromSorted,
  latestCaseFileActivity,
  sortRepaymentActivitiesDesc
} from '../lib/repayment-advancement'
import { isDepartedTenantRow, type RepaymentBucketId } from '../lib/repayment-bucket'
import { deriveRepaymentTagsFromSorted, repaymentTagOptions } from '../lib/repayment-tags'
import {
  recordRepaymentEmail,
  repaymentFallbackDestinataire,
  type RepaymentMessageResult,
  sendRepaymentRcs
} from '../lib/send-repayment-message'
import { RepaymentComposeBlock, type RepaymentComposeMode } from './repayment-compose-block'
import { TenantSnapshotCard } from './tenant-snapshot-card'

type ComposeState = {
  mode: RepaymentComposeMode
  seed: string
  editId: number | null
  epoch: number
}
const INIT_COMPOSE: ComposeState = {
  mode: null,
  seed: '',
  editId: null,
  epoch: 0
}

function renderMovement(entry: InspectorTimelineEntry, _idx: number, meta?: TimelineRenderMeta) {
  if (entry.kind !== 'movement') return null
  const r = entry.row
  function str(v: unknown) {
    return typeof v === 'string' ? v.trim() : ''
  }
  const date = typeof r.exigible_le === 'string' ? r.exigible_le : ''
  const num = Number(r.variation_dette_ttc_en_euros)
  const delta =
    entry.balanceDelta ??
    (r.variation_dette_ttc_en_euros != null && Number.isFinite(num) ? num : null)
  const tone: TimelineTone | undefined =
    delta == null ? undefined : delta > 0 ? 'crimson' : delta < 0 ? 'emerald' : undefined
  const mois = str(r.mois_concerne)
  const lib = str(r['libelle_ecriture'])
  const title = [
    movementCategoryLabel(str(r.categorie_ecriture) || null) || 'Écriture comptable',
    mois ? formatPeriodeLabel(mois) : null
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <TimelineSwissRow
      key={entry.id}
      dateTime={date}
      dateLabel={date ? formatInspectorTimelineDateline(date) : '—'}
      weight="envelope"
      showDay={meta?.showDay}
      newDay={meta?.newDay}
      dataTimelineId={entry.id}
    >
      <TimelineEnvelope surface="paper">
        <div className="flex min-w-0 items-baseline justify-between gap-3 px-4 py-2.5">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span data-timeline-voice="title" className="truncate">
              {title}
            </span>
            {lib ? (
              <span data-timeline-ink="meta" className="truncate text-xs leading-4">
                {lib}
              </span>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-0.5">
            {delta != null ? (
              <span
                data-timeline-voice="hero"
                data-timeline-accent={tone}
                data-timeline-ink={tone ? undefined : 'primary'}
              >
                {formatSignedEuro(delta)}
              </span>
            ) : null}
            <span data-timeline-ink="whisper" className="text-xs leading-4 tabular-nums">
              {`Solde : ${formatEuro(entry.balanceAfter)}`}
            </span>
          </div>
        </div>
      </TimelineEnvelope>
    </TimelineSwissRow>
  )
}

export function RepaymentTenantDrawer(p: {
  url: string | undefined
  userLogin: string
  open: boolean
  onOpenChange: (open: boolean) => void
  sheetOpenToken: number
  timelineRefreshToken?: number
  embedded?: boolean
  tenant: TenantRepaymentRow | null
  columnValues?: ColumnValuesConfig
  highlightActivityId?: number
  initialComposeMode?: 'note'
  onMutated?: () => void
  onBucketOptimistic?: (id: string, bucket: RepaymentBucketId, rollback?: boolean) => void
  gestionnaireAssignable?: boolean
  onCreateCaseFile: (tenant: TenantRepaymentRow, chronology: ChronologyEntry[]) => void
  onEditCaseFile?: (
    tenant: TenantRepaymentRow,
    row: Activity,
    chronology: ChronologyEntry[]
  ) => void
}) {
  const { url, userLogin, open, onOpenChange, sheetOpenToken, tenant, embedded = false } = p
  const [presented, setPresented] = useState(false)
  const [nowIso, setNowIso] = useState(() => new Date().toISOString())
  const [compose, setCompose] = useState<ComposeState>(INIT_COMPOSE)
  const [busy, setBusy] = useState(false)
  const seenRefreshRef = useRef(p.timelineRefreshToken ?? 0)

  const lease = useInspectorTimeline({
    url,
    leaseId: tenant?.id_bail,
    clientId: tenant?.id_client,
    enabled: open && tenant != null
  })
  const tl = useRepaymentTenantTimeline(
    url,
    tenant?.id_client,
    tenant?.id_bail,
    open && tenant != null,
    tenant?.solde_locataire,
    lease.refresh
  )
  const refreshAll = useCallback(async () => {
    await tl.refresh({ force: true })
    lease.refresh()
  }, [lease, tl])

  const caseActions = useCaseActivityActions({
    url,
    module: 'impayes',
    ref: tenant?.id_bail ?? '',
    userLogin,
    refresh: refreshAll
  })
  const outbound = useRepaymentOutboundState(
    () => toast.add({ title: 'Impossible d’ouvrir le client mail', type: 'error' }),
    tenant?.id_bail
  )
  function closeCompose() {
    return setCompose((c) => ({
      mode: null,
      seed: '',
      editId: null,
      epoch: c.epoch + 1
    }))
  }

  const [seenKey, setSeenKey] = useState<string | null>(null)
  const [seenTenantId, setSeenTenantId] = useState(tenant?.id_bail)
  const initKey =
    open && p.initialComposeMode === 'note' ? `${tenant?.id_bail ?? ''}:${sheetOpenToken}` : null
  if (seenTenantId !== tenant?.id_bail) {
    setSeenTenantId(tenant?.id_bail)
    setBusy(false)
    closeCompose()
  }
  if (initKey !== null && seenKey !== initKey) {
    setSeenKey(initKey)
    setCompose((c) => ({
      mode: 'note',
      seed: '',
      editId: null,
      epoch: c.epoch
    }))
  }

  const refreshToken = p.timelineRefreshToken ?? 0
  useEffect(() => {
    if (seenRefreshRef.current === refreshToken) return
    seenRefreshRef.current = refreshToken
    if (open && tenant) void refreshAll()
  }, [open, refreshAll, refreshToken, tenant])

  function onOpenComplete(next: boolean) {
    setPresented(next)
    if (next) setNowIso(new Date().toISOString())
  }

  if (!tenant) {
    return embedded ? null : (
      <Drawer
        open={false}
        onOpenChange={onOpenChange}
        onOpenChangeComplete={onOpenComplete}
        swipeDirection="right"
      >
        <DrawerContent variant="inspector" />
      </Drawer>
    )
  }

  const sorted = sortRepaymentActivitiesDesc(tl.notifications)
  const advancement = deriveRepaymentAdvancementFromSorted(sorted)
  const gestionnaire = deriveRepaymentGestionnaireFromSorted(sorted)
  const currentTags = deriveRepaymentTagsFromSorted(sorted)
  const showLoader = (!embedded && !presented) || tl.initialLoading

  const mergedEntries = mergeInspectorTimeline({
    currentRef: tenant.id_bail,
    currentModule: 'impayes',
    caseActivities: lease.isDefaultLease ? tl.entries.filter((e) => e.source === 'activity') : [],
    movements: lease.isDefaultLease ? tl.entries.filter((e) => e.source === 'movement') : [],
    timelineEvents: lease.timeline?.evenements
  })

  function finish(ok: boolean, mutate = false) {
    if (!ok) return
    if (mutate) p.onMutated?.()
    closeCompose()
  }

  function runSend(
    task: () => Promise<RepaymentMessageResult>,
    okTitle: string,
    onOk: () => void,
    errTitle?: string
  ) {
    if (busy) return
    setBusy(true)
    void task()
      .then(async (res) => {
        if (!res.ok) {
          if (res.activity) await refreshAll()
          if (errTitle) toast.add({ title: res.message ?? errTitle, type: 'error' })
          return
        }
        await refreshAll()
        toast.add({ title: okTitle, type: 'success' })
        onOk()
      })
      .catch(() =>
        toast.add({
          title: 'Impossible d’enregistrer la modification',
          type: 'error'
        })
      )
      .finally(() => setBusy(false))
  }

  function editCaseFileRow(row: Activity) {
    return (
      tenant &&
      p.onEditCaseFile &&
      row.type === 'dossier_impayes' &&
      p.onEditCaseFile(tenant, row, chronologyFromActivities(row.caseFile, tl.notifications))
    )
  }

  return (
    <CaseInspectorDrawer
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenComplete}
      embedded={embedded}
      title={`${tenant.id_client} · ${tenant.id_bail}`}
      entityKey={tenant.id_bail}
      url={url}
      userLogin={userLogin}
      highlightActivityId={p.highlightActivityId}
      activities={tl.openActionEvents}
      entries={mergedEntries}
      loading={showLoader}
      agentBusy={tl.agentBusy}
      caseLabel="Ce dossier"
      activeLeaseId={lease.activeLeaseId}
      relatedLeases={lease.timeline?.autres_baux}
      onSelectLease={lease.selectLease}
      actions={caseActions}
      alerts={lease.timeline?.alertes}
      allowReplyToPlan
      allowDeleteTodo
      onReplyNote={(seed) =>
        setCompose((c) => ({
          mode: 'note',
          seed,
          editId: null,
          epoch: c.epoch
        }))
      }
      onEditNote={(row) => {
        if (row.type !== 'note') return
        outbound.clearRcsReview()
        outbound.clearEmailReview()
        setCompose((c) => ({
          mode: 'edit_note',
          seed: row.content,
          editId: row.id,
          epoch: c.epoch + 1
        }))
      }}
      onEditCaseFile={p.onEditCaseFile ? editCaseFileRow : undefined}
      snapshot={
        <TenantSnapshotCard
          tenant={tenant}
          debtTrend={
            tl.loadingMovements || tl.movementsError ? 'flat' : debtEpisodeTrend(tl.episode)
          }
          bucket={advancement.bucket}
          lastAction={advancement.action}
          tags={currentTags}
          gestionnaire={gestionnaire}
          leaseLotId={lease.timeline?.lot?.id_lot ?? lease.timeline?.bail?.id_lot_principal}
          columnValues={p.columnValues}
        />
      }
      compose={
        showLoader ? (
          <InspectorTimelineSkeleton variant="repayment" pane="present" />
        ) : (
          <RepaymentComposeBlock
            tenant={tenant}
            userLogin={userLogin}
            todayIso={nowIso}
            url={url}
            columnValues={p.columnValues}
            composeMode={compose.mode}
            composeEpoch={compose.epoch}
            currentBucket={advancement.bucket}
            currentTags={currentTags}
            currentGestionnaire={gestionnaire}
            initialComment={compose.seed}
            gestionnaireAssignable={p.gestionnaireAssignable}
            submitting={busy || caseActions.submitting !== null}
            caseFileActivity={latestCaseFileActivity(tl.notifications)}
            rcsCompose={outbound.rcsCompose}
            onRcsComposeChange={outbound.setRcsCompose}
            emailDraft={{
              subject: outbound.emailSubject,
              body: outbound.emailBody
            }}
            onModeChange={(next) => {
              if (next == null) {
                outbound.clearRcsReview()
                outbound.clearEmailReview()
                return closeCompose()
              }
              if (next === 'todo' || next === 'action') outbound.clearRcsReview()
              setCompose((c) => ({
                mode: next,
                seed: '',
                editId: null,
                epoch: c.epoch
              }))
            }}
            onSelectOutbound={(pick) => {
              if (pick.kind === 'mailto') return outbound.selectMailtoTemplate(pick.data)
              const mode = pick.kind
              setCompose((c) => ({ ...c, mode }))
              if (pick.kind === 'rcs')
                outbound.selectRcsTemplate(pick.data, repaymentFallbackDestinataire(tenant, 'rcs'))
              else outbound.selectEmailTemplate(pick.data)
            }}
            onCreateCaseFile={() =>
              p.onCreateCaseFile(tenant, chronologyFromActivities(null, tl.notifications))
            }
            onEditCaseFile={p.onEditCaseFile ? editCaseFileRow : undefined}
            onSubmitNote={(raw) => {
              const text = raw.trim()
              if (!text) return
              const ed = compose.editId != null
              void (
                ed ? caseActions.editNote(compose.editId!, text) : caseActions.createNote(text)
              ).then((ok) => {
                if (!ok) {
                  if (ed)
                    toast.add({
                      title: "La note n'a pas pu être modifiée",
                      type: 'error'
                    })
                  return
                }
                toast.add({
                  title: ed ? 'Note modifiée' : 'Note enregistrée dans l’historique',
                  type: 'success'
                })
                closeCompose()
              })
            }}
            onSubmitAdvancement={(bucket, comment) => {
              const next = isDepartedTenantRow(tenant) ? null : bucket
              if (next) p.onBucketOptimistic?.(tenant.id_bail, next)
              void (
                next
                  ? caseActions.saveBucket(next, advancement.bucket, comment)
                  : caseActions.createNote(comment)
              ).then((ok) =>
                ok ? finish(true, true) : next && p.onBucketOptimistic?.(tenant.id_bail, next, true)
              )
            }}
            onSubmitTags={(t, c) =>
              void caseActions
                .saveTags(t, currentTags, c, repaymentTagOptions())
                .then((ok) => finish(ok))
            }
            onSubmitAction={async (d) => {
              const ok = await caseActions.createAction(d)
              finish(ok)
              return ok
            }}
            onImportEml={(f) => void caseActions.importEml(f)}
            onAssignGestionnaire={(u, c) =>
              void caseActions.assignReferent(u, c).then((ok) => finish(ok, true))
            }
            onSubmitRcs={() => {
              const payload = rcsComposePayload(outbound.rcsCompose)
              const action = outbound.pendingRcsAction
              if (!payload || !action) {
                if (!action)
                  toast.add({
                    title: 'Modèle de message invalide',
                    type: 'error'
                  })
                return
              }
              runSend(
                () =>
                  sendRepaymentRcs({
                    url,
                    tenantId: tenant.id_bail,
                    recipient: payload.destinataire,
                    content: { ...payload.contenu, action }
                  }),
                'Message envoyé',
                () => {
                  outbound.clearRcsReview()
                  closeCompose()
                },
                'Impossible d’envoyer le message'
              )
            }}
            onSubmitEmail={() =>
              toast.add({
                title: 'L’envoi d’e-mails depuis Pierre n’est pas encore configuré',
                type: 'info'
              })
            }
          />
        )
      }
      renderCustomEntry={renderMovement}
      extraDialogs={
        <ConfirmDialog
          open={outbound.emailConfirmOpen}
          title="Avez-vous envoyé cet e-mail ?"
          description={
            outbound.pendingMailto?.subject
              ? `Objet : ${outbound.pendingMailto.subject}`
              : 'Confirmez l’envoi pour l’enregistrer dans l’historique du dossier.'
          }
          confirmLabel="Oui, enregistrer"
          cancelLabel="Non"
          onCancel={() => !busy && outbound.clearPendingMailto()}
          onConfirm={() => {
            const e = outbound.pendingMailto
            if (!e?.action) return
            runSend(
              () =>
                recordRepaymentEmail({
                  url,
                  tenantId: tenant.id_bail,
                  recipient: e.toAddress,
                  subject: e.subject,
                  body: e.body,
                  action: e.action
                }),
              'Message enregistré dans l’historique',
              outbound.clearPendingMailto
            )
          }}
        />
      }
    />
  )
}
