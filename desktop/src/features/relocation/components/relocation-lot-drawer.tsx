import type { ExternalRole } from '@pierre/shared/activities'
import { firstListLine } from '@pierre/shared/core-data'
import { moduleMessageKey, type RelocationMessage } from '@pierre/shared/module-messages'
import { rcsComposePayload } from '@pierre/shared/rcs-message'
import {
  effectiveRelocationBuckets,
  type RelocationApplication,
  type RelocationRotation,
  resolveRelocationBucket
} from '@pierre/shared/relocation'
import { useCallback, useId, useState } from 'react'

import { useResolvedUiSettings } from '@/contexts/ui-settings-context'
import { useNotificationTimeline } from '@/features/activity/hooks/use-notification-timeline'
import { serverApi } from '@/shared/api'
import { CaseInspectorDrawer } from '@/shared/components/inspector/case-inspector-drawer'
import {
  ContactDraftForm,
  type ContactDraftPayload
} from '@/shared/components/inspector/contact-draft-form'
import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import { InspectorTimelineSkeleton } from '@/shared/components/inspector/inspector-timeline-skeleton'
import { OutboundTemplateMenuItems } from '@/shared/components/inspector/outbound-template-menu'
import { SelectItems } from '@/shared/components/select-items'
import { toLocalIsoDate } from '@/shared/components/ui/date-picker'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { toast } from '@/shared/components/ui/toast'
import { useCaseActivityActions } from '@/shared/hooks/use-case-activity-actions'
import { useInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import { relocationSetup } from '@/shared/lib/instance-customization'
import { resolveRelocationEmail, resolveRelocationRcs } from '@/shared/lib/module-messages'
import { mergeInspectorTimeline } from '@/shared/lib/timeline/inspector-timeline'
import { resolveRelocationSettings } from '@/shared/lib/ui-settings/relocation'

import { RelocationComposeBlock, type RelocationComposeMode } from './relocation-compose-block'
import { RelocationSnapshotCard } from './relocation-snapshot-card'

function roleFor(to: RelocationMessage['to']): ExternalRole {
  return to === 'candidat' ? 'candidat' : to === 'tiers' ? 'tiers' : 'locataire'
}

function sendRelocationContact(
  url: string,
  r: RelocationRotation,
  tpl: RelocationMessage,
  payload: ContactDraftPayload
) {
  const leaseId =
    tpl.to === 'sortant'
      ? r.bail_sortant?.id_bail
      : tpl.to === 'entrant'
        ? r.bail_entrant?.id_bail
        : undefined
  const base = {
    url,
    idempotencyKey: crypto.randomUUID(),
    module: 'relocation' as const,
    targetRef: r.id_dossier,
    ...(leaseId ? { id_bail: leaseId } : {})
  }
  const meta = { action: tpl.action, destinataire: roleFor(tpl.to) }
  if (payload.kind === 'email') {
    return serverApi.sendCommunication({
      ...base,
      channel: 'email',
      recipient: payload.recipient,
      content: { subject: payload.subject, body: payload.body, ...meta }
    })
  }
  const b = rcsComposePayload(payload.rcs)
  if (!b) return null
  const { body, sms_fallback: smsFallback, choices } = b.contenu
  return serverApi.sendCommunication({
    ...base,
    channel: 'rcs',
    recipient: b.destinataire,
    content: {
      body,
      sms_fallback: smsFallback ?? body,
      choices: choices ?? [],
      ...meta
    }
  })
}

function resolveDraft(
  tpl: RelocationMessage,
  r: RelocationRotation,
  cand: RelocationApplication | null
) {
  if (tpl.kind === 'email') {
    const e = resolveRelocationEmail(tpl, r, cand)
    return {
      kind: tpl.kind,
      initialRecipient: e.toAddress,
      initialSubject: e.subject,
      initialBody: e.body
    }
  }
  const x = resolveRelocationRcs(tpl, r, cand)
  return {
    kind: tpl.kind,
    initialRecipient: x.phone,
    initialBody: x.body,
    initialRcs: {
      destinataire: x.phone,
      body: x.body,
      sms_fallback: x.sms_fallback,
      choices: x.choices
    }
  }
}

function RelocationContactPanel(p: {
  template: RelocationMessage
  rotation: RelocationRotation
  sending: boolean
  onCancel: () => void
  onSend: (payload: ContactDraftPayload) => void
}) {
  const id = useId()
  const cands = p.rotation.candidatures
  const [candId, setCandId] = useState(
    p.template.to === 'candidat' ? (cands[0]?.id_candidature ?? '') : ''
  )
  const active =
    p.template.to === 'candidat'
      ? (cands.find((c) => c.id_candidature === candId) ?? cands[0] ?? null)
      : null
  const items = cands.map((c) => ({
    value: c.id_candidature,
    label: firstListLine(c.noms_candidats) ?? c.id_candidature
  }))

  return (
    <ContactDraftForm
      key={`${moduleMessageKey(p.template)}:${active?.id_candidature ?? ''}`}
      {...resolveDraft(p.template, p.rotation, active)}
      recipientPlaceholder="adresse@exemple.fr"
      sending={p.sending}
      headerSlot={
        p.template.to === 'candidat' && cands.length > 1 ? (
          <InspectorComposeField htmlFor={id} label="Candidat">
            <Select
              items={items}
              value={active?.id_candidature ?? ''}
              disabled={p.sending}
              onValueChange={(v) => v && setCandId(v)}
            >
              <SelectTrigger id={id} size="sm" className="w-full">
                <SelectValue placeholder="Choisir un candidat" />
              </SelectTrigger>
              <SelectContent align="start">
                <SelectItems items={items} />
              </SelectContent>
            </Select>
          </InspectorComposeField>
        ) : undefined
      }
      onCancel={p.onCancel}
      onSend={p.onSend}
    />
  )
}

export function RelocationLotDrawer(p: {
  url: string | undefined
  userLogin: string
  today: string
  open: boolean
  onOpenChange: (open: boolean) => void
  sheetOpenToken: number
  embedded?: boolean
  rotation: RelocationRotation | null
  highlightActivityId?: number
  onMutated?: () => void
}) {
  return p.rotation ? (
    <RelocationLotDrawerInner key={p.rotation.id_dossier} {...p} rotation={p.rotation} />
  ) : null
}

function RelocationLotDrawerInner(
  p: Omit<Parameters<typeof RelocationLotDrawer>[0], 'rotation'> & {
    rotation: RelocationRotation
  }
) {
  const { url, userLogin, today, open, rotation, embedded = false, onMutated } = p
  const ui = resolveRelocationSettings(useResolvedUiSettings().relocation)
  const { config, messages, senderEmail } = relocationSetup()
  const [composeMode, setComposeMode] = useState<RelocationComposeMode>(null)
  const [template, setTemplate] = useState<RelocationMessage | null>(null)
  const [comment, setComment] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [editId, setEditId] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const [todayIso] = useState(() => toLocalIsoDate(new Date()))

  const { timeline, refresh: refreshTimeline } = useInspectorTimeline({
    url,
    unitId: rotation.id_lot,
    enabled: open
  })
  const {
    rows,
    agentBusy,
    initialLoading,
    refresh: refreshActivities
  } = useNotificationTimeline(url, 'relocation', rotation.id_dossier, open, refreshTimeline)

  const refreshAll = useCallback(async () => {
    await refreshActivities()
    refreshTimeline()
    onMutated?.()
  }, [onMutated, refreshActivities, refreshTimeline])

  const caseActions = useCaseActivityActions({
    url,
    module: 'relocation',
    ref: rotation.id_dossier,
    userLogin,
    refresh: refreshAll
  })

  const currentRotationRefs = new Set<string>([
    ...[rotation.bail_sortant?.id_bail, rotation.bail_entrant?.id_bail].filter((x): x is string =>
      Boolean(x)
    ),
    ...rotation.candidatures.map((c) => c.id_candidature),
    ...rotation.travaux.map((t) => t.id_commande)
  ])

  const entries = mergeInspectorTimeline({
    currentRef: rotation.id_dossier,
    currentModule: 'relocation',
    currentRotationRefs,
    caseActivities: rows.map((row) => ({
      id: `activity:${row.id}`,
      date: row.occurredAt,
      row
    })),
    timelineEvents: timeline?.evenements
  })

  function reset() {
    setComposeMode(null)
    setTemplate(null)
    setComment('')
    setEditId(null)
  }
  async function after(op: Promise<boolean>) {
    if (await op) reset()
  }

  async function handleSend(payload: ContactDraftPayload) {
    if (!url || !template) return
    setSending(true)
    try {
      const res = await sendRelocationContact(url, rotation, template, payload)
      if (!res || 'error' in res) {
        toast.add({
          title: res && 'error' in res ? res.error.message : 'Impossible d’envoyer le message',
          type: 'error'
        })
        return
      }
      toast.add({ title: 'Message envoyé', type: 'success' })
      await refreshAll()
      reset()
    } finally {
      setSending(false)
    }
  }

  const dis = caseActions.submitting != null || sending

  return (
    <CaseInspectorDrawer
      open={open}
      onOpenChange={p.onOpenChange}
      embedded={embedded}
      title={rotation.id_lot}
      entityKey={`${rotation.id_dossier}:${p.sheetOpenToken}`}
      url={url}
      userLogin={userLogin}
      highlightActivityId={p.highlightActivityId}
      activities={rows}
      entries={entries}
      loading={initialLoading}
      agentBusy={agentBusy}
      caseLabel="Cette rotation"
      actions={caseActions}
      allowDeleteTodo
      alerts={timeline?.alertes}
      onReplyNote={(seed) => {
        setEditId(null)
        setComment(seed)
        setComposeMode('note')
      }}
      onEditNote={(row) => {
        if (row.type !== 'note') return
        setEditId(row.id)
        setComment(row.content)
        setComposeMode('edit_note')
      }}
      snapshot={
        <RelocationSnapshotCard
          rotation={rotation}
          today={today}
          uiSettings={ui}
          buckets={config.buckets}
        />
      }
      compose={
        initialLoading ? (
          <InspectorTimelineSkeleton variant="ticket" pane="present" />
        ) : (
          <RelocationComposeBlock
            rotation={rotation}
            config={config}
            userLogin={userLogin}
            todayIso={todayIso}
            url={url}
            composeMode={composeMode}
            submitting={dis}
            draftComment={comment}
            onDraftCommentChange={setComment}
            draftTags={tags}
            onDraftTagsChange={setTags}
            onStartMode={(m) => {
              setEditId(null)
              setComment('')
              if (m === 'tags') setTags([...rotation.etiquettes])
              setComposeMode(m)
            }}
            onCancelCompose={reset}
            onSubmitNote={() =>
              void after(
                editId != null
                  ? caseActions.editNote(editId, comment)
                  : caseActions.createNote(comment)
              )
            }
            onSubmitAction={async (d) => {
              const ok = await caseActions.createAction(d)
              if (ok) reset()
              return ok
            }}
            onSubmitDate={(f, v, n) =>
              void after(caseActions.changeField(f, v, 'Date enregistrée', n))
            }
            onSubmitTags={() =>
              void after(caseActions.saveTags(tags, rotation.etiquettes, comment, config.tags))
            }
            onAssignReferent={(u) => void after(caseActions.assignReferent(u, comment))}
            onSubmitBucket={(b, n) =>
              void after(
                caseActions.saveBucket(
                  b,
                  resolveRelocationBucket(
                    rotation.etape,
                    effectiveRelocationBuckets(config.buckets)
                  ),
                  n
                )
              )
            }
            onImportEml={(f) => void caseActions.importEml(f)}
            contactMenuItems={
              messages.length > 0 ? (
                <OutboundTemplateMenuItems
                  messages={messages}
                  isDisabled={(m) => m.kind === 'email' && !senderEmail}
                  onSelect={(m) => {
                    const found = messages.find((x) => x === m)
                    if (!found) return
                    setTemplate(found)
                    setComposeMode('contact')
                  }}
                />
              ) : undefined
            }
            contactDraft={
              template ? (
                <RelocationContactPanel
                  key={moduleMessageKey(template)}
                  template={template}
                  rotation={rotation}
                  sending={dis}
                  onCancel={reset}
                  onSend={(pl) => void handleSend(pl)}
                />
              ) : null
            }
          />
        )
      }
    />
  )
}
