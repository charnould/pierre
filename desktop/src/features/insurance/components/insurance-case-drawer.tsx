import { firstListLine } from '@pierre/shared/core-data'
import {
  type InsuranceCaseDetail,
  type InsuranceCaseRow,
  isInsuranceRenewedStatus
} from '@pierre/shared/insurance'
import { type InsuranceMessage, moduleMessageKey } from '@pierre/shared/module-messages'
import { rcsComposePayload } from '@pierre/shared/rcs-message'
import {
  Check,
  CheckCircle2,
  ListTodo,
  type LucideIcon,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Send,
  ShieldCheck,
  Tag,
  Upload,
  UserPlus,
  XCircle
} from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { useResolvedUiSettings } from '@/contexts/ui-settings-context'
import { useNotificationTimeline } from '@/features/activity/hooks/use-notification-timeline'
import { serverApi } from '@/shared/api'
import { ActionPicker } from '@/shared/components/inspector/action-picker'
import { CaseInspectorDrawer } from '@/shared/components/inspector/case-inspector-drawer'
import { CaseTagsForm } from '@/shared/components/inspector/case-tags-form'
import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import {
  ContactDraftForm,
  type ContactDraftPayload
} from '@/shared/components/inspector/contact-draft-form'
import { CopyableId } from '@/shared/components/inspector/copy-id-button'
import { EmlFileInput } from '@/shared/components/inspector/eml-file-input'
import { InspectorComposeField as Field } from '@/shared/components/inspector/inspector-compose-field'
import {
  InspectorComposeFooter as Footer,
  InspectorComposeShell
} from '@/shared/components/inspector/inspector-compose-shell'
import {
  InspectorNoteForm,
  InspectorNoteSubmitBlock
} from '@/shared/components/inspector/inspector-note-form'
import {
  InspectorSnapshotCard,
  InspectorSnapshotFact as Fact,
  InspectorSnapshotPills
} from '@/shared/components/inspector/inspector-snapshot-card'
import { OutboundTemplateMenuItems } from '@/shared/components/inspector/outbound-template-menu'
import { ReferentAssignmentForm } from '@/shared/components/inspector/referent-assignment-form'
import {
  formatSignedDaysParts,
  SignedMetricPill
} from '@/shared/components/table/signed-metric-pill'
import {
  TimelineActionMenuRow,
  TimelineActionRow as Row
} from '@/shared/components/timeline/timeline-action-row'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import { DatePicker, toLocalIsoDate } from '@/shared/components/ui/date-picker'
import { Input } from '@/shared/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/components/ui/toast'
import { useCaseActivityActions } from '@/shared/hooks/use-case-activity-actions'
import { useInspectorComposeFocus } from '@/shared/hooks/use-inspector-compose-focus'
import { useInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import { insuranceSetup } from '@/shared/lib/instance-customization'
import { resolveInsuranceEmail, resolveInsuranceRcs } from '@/shared/lib/module-messages'
import { mergeInspectorTimeline } from '@/shared/lib/timeline/inspector-timeline'
import { resolveInsuranceSettings } from '@/shared/lib/ui-settings/insurance'

import {
  formatInsuranceDate,
  InsuranceStatusPill,
  InsuranceWorkflowFlow
} from './insurance-columns'
import { InsuranceDocumentViewer } from './insurance-document-viewer'

type SimpleMode = 'validate' | 'reject' | 'todo' | 'action' | 'pause' | 'tags' | 'assignment'
type ComposeState =
  | null
  | { mode: SimpleMode }
  | { mode: 'note'; editId?: number }
  | { mode: 'contact'; template: InsuranceMessage }

const META: Record<string, [LucideIcon, string]> = {
  validate: [CheckCircle2, 'Valider l’attestation'],
  reject: [XCircle, 'Rejeter et relancer'],
  contact: [Send, 'Contacter le locataire'],
  note: [MessageSquare, 'Ajouter une note'],
  edit_note: [MessageSquare, 'Modifier la note'],
  todo: [ListTodo, 'Créer une tâche'],
  action: [Check, 'Consigner une action réalisée'],
  tags: [Tag, 'Changer les tags']
}
const BASIC_VERBS = ['note', 'todo', 'action'] as const
const DATE_FIELDS = [
  ['d', 'Début de couverture', 'debut'],
  ['f', 'Fin de couverture', 'fin']
] as const

function defaultMotif(d: InsuranceCaseDetail) {
  return (
    d.attestation?.technique?.motif?.trim() ||
    (d.attestation?.details.controles ?? [])
      .filter((c) => c.statut === 'fail' || c.statut === 'warn')
      .map((c) => c.libelle)
      .join(' ; ')
  )
}

function buildContactBody(t: InsuranceMessage, p: ContactDraftPayload) {
  if (p.kind === 'email') return { channel: 'email' as const, action: t.action, ...p }
  const b = rcsComposePayload(p.rcs)
  if (!b) return null
  const { body, sms_fallback: smsFallback, choices } = b.contenu
  return {
    channel: 'rcs' as const,
    action: t.action,
    recipient: b.destinataire,
    body,
    sms_fallback: smsFallback ?? body,
    choices: choices ?? []
  }
}

function resolveDraft(tpl: InsuranceMessage, d: InsuranceCaseDetail) {
  const motif = d.attestation?.technique?.motif ?? undefined
  if (tpl.kind === 'email') {
    const e = resolveInsuranceEmail(tpl, d, { motif })
    return {
      kind: tpl.kind,
      initialRecipient: e.toAddress,
      initialSubject: e.subject,
      initialBody: e.body
    }
  }
  const r = resolveInsuranceRcs(tpl, d, { motif })
  return {
    kind: tpl.kind,
    initialRecipient: r.phone,
    initialBody: r.body,
    initialRcs: {
      destinataire: r.phone,
      body: r.body,
      sms_fallback: r.sms_fallback,
      choices: r.choices
    }
  }
}

function useCaseKeyNav(enabled: boolean, onNavigate?: (dir: 'next' | 'prev') => void) {
  useEffect(() => {
    if (!enabled || !onNavigate) return
    function onKey(e: KeyboardEvent) {
      const t = e.target
      const ed =
        t instanceof HTMLElement &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) ||
          t.isContentEditable ||
          t.closest('[contenteditable="true"]') !== null)
      const k = e.key.toLowerCase()
      if (e.metaKey || e.ctrlKey || e.altKey || ed || (k !== 'j' && k !== 'k')) return
      e.preventDefault()
      onNavigate?.(k === 'j' ? 'next' : 'prev')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled, onNavigate])
}

function TextFact(p: { k: string; v?: string | null; title?: string; num?: boolean }) {
  return p.v ? (
    <Fact label={p.k}>
      <span
        className={p.num ? 'text-foreground truncate tabular-nums' : 'text-foreground truncate'}
        title={p.title ?? p.v}
      >
        {p.v}
      </span>
    </Fact>
  ) : null
}

function InsuranceSnapshot({ d }: { d: InsuranceCaseDetail }) {
  const ui = resolveInsuranceSettings(useResolvedUiSettings().insurance)
  const w = d.workflow
  return (
    <InspectorSnapshotCard icon={ShieldCheck} title={d.id_bail} copyValue={d.id_bail}>
      {d.jours_expiration !== null && (
        <Fact label="exp/j">
          <SignedMetricPill
            value={d.jours_expiration}
            parts={formatSignedDaysParts(d.jours_expiration)}
            thresholds={ui.expiryThresholds}
          />
        </Fact>
      )}
      <TextFact
        k="Titulaire"
        v={firstListLine(d.noms_titulaires)}
        title={d.noms_titulaires ?? undefined}
      />
      {d.id_lot_principal && (
        <Fact label="Lot">
          <CopyableId value={d.id_lot_principal} />
        </Fact>
      )}
      <TextFact k="Adresse" v={[d.adresse_voie, d.nom_commune].filter(Boolean).join(', ')} />
      <TextFact k="Échéance" v={formatInsuranceDate(d.echeance_assurance_habitation_le)} num />
      {(w.derniere || w.prochaine || w.en_pause) && (
        <Fact label="Workflow">
          <InsuranceWorkflowFlow
            workflow={w}
            statut={d.statut}
            timelineDateFormat={ui.timelineDateFormat}
          />
        </Fact>
      )}
      {d.referents[0] && (
        <Fact label="Référent">
          <CollaboratorChip identity={d.referents[0]} compact />
        </Fact>
      )}
      <InspectorSnapshotPills title="Classement">
        <InsuranceStatusPill status={d.statut} />
        {d.etiquettes.map((tag) => (
          <Badge key={tag} variant="secondary" className="max-w-full" title={`Tag : ${tag}`}>
            <Tag data-icon="inline-start" aria-hidden />
            <span className="truncate">{tag}</span>
          </Badge>
        ))}
      </InspectorSnapshotPills>
    </InspectorSnapshotCard>
  )
}

function DecisionForm(p: {
  kind: 'validate' | 'reject'
  detail: InsuranceCaseDetail
  todayIso: string
  dis: boolean
  onCancel: () => void
  onSubmit: (
    d: 'valide' | 'rejete',
    body: Record<string, string | boolean | null | undefined>
  ) => void
}) {
  const id = useId()
  const { config } = insuranceSetup()
  const { detail: d, dis } = p
  const isVal = p.kind === 'validate'
  const rule = isVal ? config.decisions.on_validate : config.decisions.on_reject
  const [f, setF] = useState(() => ({
    assureur: d.attestation?.details.assureur ?? d.assureur ?? '',
    debut: d.attestation?.details.couverture_debut_le ?? p.todayIso,
    fin: d.attestation?.details.couverture_fin_le ?? d.couverture_fin_le ?? '',
    motif: defaultMotif(d),
    notify: rule.message_action !== null
  }))
  function set(next: Partial<typeof f>) {
    return setF((cur) => ({ ...cur, ...next }))
  }
  const hints = [
    !isVal &&
      config.decisions.on_reject.resume_workflow &&
      d.en_pause &&
      'Le workflow automatique reprendra après le rejet.',
    rule.create_task && `Tâche créée : ${rule.create_task}`
  ].filter((x): x is string => Boolean(x))

  function submit() {
    return isVal
      ? p.onSubmit('valide', {
          assureur: f.assureur.trim() || null,
          couverture_debut_le: f.debut || null,
          couverture_fin_le: f.fin || null,
          notifyTenant: f.notify
        })
      : p.onSubmit('rejete', { motif: f.motif.trim(), notifyTenant: f.notify })
  }

  return (
    <>
      {isVal ? (
        <>
          <Field htmlFor={`${id}-a`} label="Assureur">
            <Input
              id={`${id}-a`}
              value={f.assureur}
              disabled={dis}
              placeholder="Ex. MAIF, Allianz…"
              onChange={(e) => set({ assureur: e.target.value })}
            />
          </Field>
          {DATE_FIELDS.map(([sfx, label, key]) => (
            <Field key={key} htmlFor={`${id}-${sfx}`} label={label}>
              <DatePicker
                id={`${id}-${sfx}`}
                size="sm"
                value={f[key]}
                disabled={dis}
                onChange={(v) => set({ [key]: v })}
              />
            </Field>
          ))}
        </>
      ) : (
        <Field htmlFor={`${id}-m`} label="Motif du rejet">
          <Textarea
            id={`${id}-m`}
            value={f.motif}
            disabled={dis}
            rows={4}
            placeholder="Indiquer le motif communiqué au locataire…"
            onChange={(e) => set({ motif: e.target.value })}
          />
        </Field>
      )}
      <label
        htmlFor={`${id}-n`}
        className="flex cursor-pointer items-center gap-2 text-xs leading-4"
      >
        <Checkbox
          id={`${id}-n`}
          checked={f.notify}
          disabled={dis}
          onCheckedChange={(v) => set({ notify: v })}
        />
        <span>
          {isVal ? 'Notifier le locataire' : 'Notifier le locataire et relancer'}
          {rule.message_action && ` (${rule.message_action})`}
        </span>
      </label>
      {hints.map((h) => (
        <p key={h} className="text-muted-foreground m-0 text-xs leading-4">
          {h}
        </p>
      ))}
      <Footer onCancel={p.onCancel} pending={dis}>
        <Button
          type="button"
          size="sm"
          disabled={dis || (!isVal && !f.motif.trim())}
          onClick={submit}
        >
          {isVal ? 'Valider' : 'Rejeter'}
        </Button>
      </Footer>
    </>
  )
}

export function InsuranceCaseDrawer(p: {
  url: string | undefined
  userLogin: string
  open: boolean
  onOpenChange: (open: boolean) => void
  sheetOpenToken: number
  embedded?: boolean
  caseRow: InsuranceCaseRow | null
  initialDetail?: InsuranceCaseDetail | null
  highlightActivityId?: number
  onMutated?: () => void
  onAdvanceAfterDecision?: (decidedBailId: string) => void
  onNavigateCase?: (direction: 'next' | 'prev') => void
}) {
  const id = p.initialDetail?.id_bail ?? p.caseRow?.id_bail ?? null
  return id ? <InsuranceCaseDrawerInner key={id} {...p} bailId={id} /> : null
}

function InsuranceCaseDrawerInner(
  p: Parameters<typeof InsuranceCaseDrawer>[0] & { bailId: string }
) {
  const {
    url,
    userLogin,
    open,
    bailId,
    embedded = false,
    onNavigateCase,
    onMutated,
    onAdvanceAfterDecision
  } = p
  const { config, messages } = insuranceSetup()
  const emlRef = useRef<HTMLInputElement | null>(null)
  const [todayIso] = useState(() => toLocalIsoDate(new Date()))
  const [fetched, setFetched] = useState<InsuranceCaseDetail | null>(p.initialDetail ?? null)
  const [compose, setCompose] = useState<ComposeState>(null)
  const [comment, setComment] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<'history' | 'document'>('history')
  const [documentId, setDocumentId] = useState<string | null>(null)
  const [pageCount, setPageCount] = useState(0)
  const draftRef = useInspectorComposeFocus(compose != null)

  const loadDetail = useCallback(async () => {
    if (!url || !serverApi.getInsuranceCase) return
    const res = await serverApi.getInsuranceCase({ url, id_bail: bailId })
    if (res?.data) setFetched(res.data)
  }, [bailId, url])

  useEffect(() => {
    if (!open || !url || !serverApi.getInsuranceCase) return
    let cancelled = false
    void serverApi
      .getInsuranceCase({ url, id_bail: bailId })
      .then((r) => !cancelled && r?.data && setFetched(r.data))
    return () => {
      cancelled = true
    }
  }, [bailId, open, p.sheetOpenToken, url])

  useCaseKeyNav(open && !embedded, onNavigateCase)

  const { timeline, refresh: refreshTimeline } = useInspectorTimeline({
    url,
    leaseId: bailId,
    enabled: open
  })
  const {
    rows,
    agentBusy,
    initialLoading,
    refresh: refreshActivities
  } = useNotificationTimeline(url, 'assurances', bailId, open, refreshTimeline)

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshActivities(), loadDetail()])
    refreshTimeline()
    onMutated?.()
  }, [loadDetail, onMutated, refreshActivities, refreshTimeline])

  const caseActions = useCaseActivityActions({
    url,
    module: 'assurances',
    ref: bailId,
    userLogin,
    refresh: refreshAll
  })

  const detail: InsuranceCaseDetail | null =
    fetched ??
    p.initialDetail ??
    (p.caseRow && {
      ...p.caseRow,
      en_pause: p.caseRow.workflow.en_pause,
      emails_titulaires: null,
      telephones_titulaires: null,
      id_document: null,
      attestation: null
    })
  if (!detail) return null

  const entries = mergeInspectorTimeline({
    currentRef: bailId,
    currentModule: 'assurances',
    caseActivities: rows.map((row) => ({
      id: `activity:${row.id}`,
      date: row.occurredAt,
      row
    })),
    timelineEvents: timeline?.evenements
  })

  const dis = caseActions.submitting != null || busy
  const refLabel = detail.referents.length ? 'Réaffecter à un référent' : 'Affecter à un référent'
  function reset() {
    setCompose(null)
    setComment('')
  }
  async function after(op: Promise<boolean>) {
    if (await op) reset()
  }
  function start(mode: SimpleMode | 'note') {
    if (!detail) return
    if (mode === 'tags') setTags([...detail.etiquettes])
    else if (mode === 'pause' || mode === 'note') setComment('')
    setCompose({ mode })
  }

  async function runCustom<T>(
    task: () => Promise<{ data?: T; error?: { message: string } } | null | undefined>,
    err: string,
    onData: (data: T) => void,
    title: string
  ) {
    setBusy(true)
    try {
      const res = await task()
      if (!res?.data)
        return void toast.add({
          title: res?.error?.message ?? err,
          type: 'error'
        })
      onData(res.data)
      toast.add({ title, type: 'success' })
      reset()
      await refreshAll()
    } finally {
      setBusy(false)
    }
  }

  function handleDecision(
    decision: 'valide' | 'rejete' | 'rouvert',
    body: Record<string, string | boolean | null | undefined> = {}
  ) {
    const api = serverApi.postInsuranceDecision
    if (!url || !api || !detail) return
    const wasPending = detail.statut === 'a_valider'
    const title =
      decision === 'valide'
        ? 'Attestation validée'
        : decision === 'rejete'
          ? 'Attestation rejetée'
          : 'Arbitrage rouvert'
    void runCustom(
      () => api({ url, id_bail: bailId, body: { decision, ...body } }),
      'Impossible d’enregistrer la décision',
      (data) => {
        setFetched(data)
        if (wasPending && decision !== 'rouvert') onAdvanceAfterDecision?.(bailId)
      },
      title
    )
  }

  function handleContact(tpl: InsuranceMessage, payload: ContactDraftPayload) {
    const api = serverApi.postInsuranceContact
    const body = buildContactBody(tpl, payload)
    if (!url || !api || !body) return
    void runCustom(
      () => api({ url, id_bail: bailId, body }),
      'Impossible d’enregistrer le contact',
      (d) => setFetched(d.caseDetail),
      'Message enregistré dans la chronologie (mode démo)'
    )
  }

  const meta: [LucideIcon, string] | null = !compose
    ? null
    : compose.mode === 'pause'
      ? detail.en_pause
        ? [PlayCircle, 'Reprendre les relances']
        : [PauseCircle, 'Mettre en pause les relances']
      : compose.mode === 'assignment'
        ? [UserPlus, refLabel]
        : (META[compose.mode === 'note' && compose.editId != null ? 'edit_note' : compose.mode] ??
          null)

  const shared = {
    comment,
    onCommentChange: setComment,
    onCancel: reset,
    saving: dis
  }

  const composeContent = !compose ? null : compose.mode === 'validate' ||
    compose.mode === 'reject' ? (
    <DecisionForm
      kind={compose.mode}
      detail={detail}
      todayIso={todayIso}
      dis={dis}
      onCancel={reset}
      onSubmit={handleDecision}
    />
  ) : compose.mode === 'contact' ? (
    <ContactDraftForm
      key={moduleMessageKey(compose.template)}
      {...resolveDraft(compose.template, detail)}
      recipientPlaceholder="locataire@exemple.fr"
      sending={dis}
      onCancel={reset}
      onSend={(pl) => handleContact(compose.template, pl)}
    />
  ) : compose.mode === 'note' ? (
    <InspectorNoteForm
      value={comment}
      onChange={setComment}
      saving={dis}
      saveLabel={compose.editId != null ? 'Enregistrer' : 'Ajouter'}
      onCancel={reset}
      onSave={(t) =>
        void after(
          compose.editId != null
            ? caseActions.editNote(compose.editId, t ?? comment)
            : caseActions.createNote(t ?? comment)
        )
      }
    />
  ) : compose.mode === 'todo' || compose.mode === 'action' ? (
    <ActionPicker
      intent={compose.mode === 'todo' ? 'todo' : 'done'}
      actionLabels={[...config.actions.dossier]}
      url={url}
      defaultAssignee={userLogin}
      todayIso={todayIso}
      saving={dis}
      onCancel={reset}
      onSave={async (d) => {
        const ok = await caseActions.createAction(d)
        if (ok) reset()
        return ok
      }}
    />
  ) : compose.mode === 'pause' ? (
    <InspectorNoteSubmitBlock
      label="Commentaire (facultatif)"
      value={comment}
      onChange={setComment}
      placeholder="Motif de la mise en pause ou de la reprise…"
      rows={3}
      onCancel={reset}
      onSave={() => {
        const next = detail.en_pause ? 'non' : 'oui'
        const msg = next === 'oui' ? 'Relances mises en pause' : 'Relances reprises'
        void after(caseActions.changeField('pause', next, msg, comment))
      }}
      canSave
      saveLabel={detail.en_pause ? 'Reprendre' : 'Mettre en pause'}
      saving={dis}
    />
  ) : compose.mode === 'tags' ? (
    <CaseTagsForm
      {...shared}
      tags={tags}
      options={config.tags}
      onTagsChange={setTags}
      canSave={tags.join('\0') !== detail.etiquettes.join('\0') || Boolean(comment.trim())}
      onSave={() => void after(caseActions.saveTags(tags, detail.etiquettes, comment, config.tags))}
    />
  ) : (
    <ReferentAssignmentForm
      {...shared}
      url={url}
      onSave={(u) => void after(caseActions.assignReferent(u, comment))}
    />
  )

  return (
    <CaseInspectorDrawer
      open={open}
      onOpenChange={p.onOpenChange}
      embedded={embedded}
      title={`Assurance ${bailId}`}
      entityKey={`${bailId}:${p.sheetOpenToken}`}
      url={url}
      userLogin={userLogin}
      highlightActivityId={p.highlightActivityId}
      activities={rows}
      entries={entries}
      loading={initialLoading && entries.length === 0}
      agentBusy={agentBusy}
      actions={caseActions}
      allowDeleteTodo
      alerts={timeline?.alertes}
      onOpenDocument={(id) => {
        setDocumentId(id)
        setTab('document')
      }}
      onReplyNote={(seed) => {
        setComment(seed)
        setCompose({ mode: 'note' })
      }}
      onEditNote={(row) => {
        if (row.type !== 'note') return
        setComment(row.content)
        setCompose({ mode: 'note', editId: row.id })
      }}
      snapshot={<InsuranceSnapshot d={detail} />}
      compose={
        <div className="w-full">
          {compose && meta ? (
            <div ref={draftRef} data-inspector-compose-presence="">
              <InspectorComposeShell icon={meta[0]} title={meta[1]} pending={dis}>
                {composeContent}
              </InspectorComposeShell>
            </div>
          ) : (
            <ul className="flex w-full flex-col gap-1">
              {detail.statut === 'a_valider' && (
                <>
                  <Row
                    icon={CheckCircle2}
                    label="Valider l’attestation"
                    emphasis="primary"
                    onClick={() => start('validate')}
                  />
                  <Row icon={XCircle} label="Rejeter et relancer" onClick={() => start('reject')} />
                </>
              )}
              {isInsuranceRenewedStatus(detail.statut) && (
                <Row
                  icon={RotateCcw}
                  label="Rouvrir l’arbitrage"
                  onClick={() => handleDecision('rouvert')}
                />
              )}
              {messages.length > 0 && (
                <TimelineActionMenuRow icon={Send} label="Contacter le locataire">
                  <OutboundTemplateMenuItems
                    messages={messages}
                    onSelect={(m) => {
                      const found = messages.find((x) => x === m)
                      if (found) setCompose({ mode: 'contact', template: found })
                    }}
                  />
                </TimelineActionMenuRow>
              )}
              {BASIC_VERBS.map((m) => {
                const verbMeta = META[m]
                return verbMeta ? (
                  <Row key={m} icon={verbMeta[0]} label={verbMeta[1]} onClick={() => start(m)} />
                ) : null
              })}
              <Row
                icon={detail.en_pause ? PlayCircle : PauseCircle}
                label={detail.en_pause ? 'Reprendre les relances' : 'Mettre en pause'}
                onClick={() => start('pause')}
              />
              <Row
                icon={Upload}
                label="Importer un email"
                onClick={() => emlRef.current?.click()}
              />
              <Row icon={Tag} label="Changer les tags" onClick={() => start('tags')} />
              <Row icon={UserPlus} label={refLabel} onClick={() => start('assignment')} />
            </ul>
          )}
          <EmlFileInput inputRef={emlRef} onFile={(f) => void caseActions.importEml(f)} />
        </div>
      }
      rightHeader={
        <div className="flex min-w-0 items-center justify-between gap-2">
          <Tabs
            value={tab}
            onValueChange={(v: unknown) => (v === 'history' || v === 'document') && setTab(v)}
          >
            <TabsList variant="pill">
              <TabsTrigger value="history">Historique</TabsTrigger>
              <TabsTrigger value="document">Document</TabsTrigger>
            </TabsList>
          </Tabs>
          {tab === 'document' && pageCount > 0 && (
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
              {pageCount} {pageCount === 1 ? 'page' : 'pages'}
            </span>
          )}
        </div>
      }
      rightPane={
        tab === 'document' ? (
          <InsuranceDocumentViewer
            url={url}
            documentId={documentId ?? detail.id_document}
            onPageCount={setPageCount}
          />
        ) : undefined
      }
      rightCanvas={tab === 'history'}
      rightClassName={tab === 'document' ? 'bg-muted/30 p-4' : 'px-5 py-4'}
    />
  )
}
