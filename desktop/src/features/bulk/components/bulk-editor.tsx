import type * as Bulk from '@pierre/shared/bulk-operations'
import {
  BULK_MEDIA,
  bulkDeliveryError,
  collectBulkPlaceholders
} from '@pierre/shared/bulk-operations'
import {
  ArrowLeft,
  Building2,
  Database,
  Eye,
  FileText,
  FileUp,
  MessageSquare,
  Plus,
  Users
} from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react'

import { BulkMessagePreview } from '@/features/bulk/components/bulk-message-preview'
import { BulkTemplateField } from '@/features/bulk/components/bulk-template-field'
import { inspectBulkDocx } from '@/features/bulk/lib/bulk-docx'
import * as draftLib from '@/features/bulk/lib/bulk-draft'
import { bindMatchingPlaceholders } from '@/features/bulk/lib/bulk-template-command'
import { contactColumnKind } from '@/features/bulk/lib/channel-feasibility'
import * as labels from '@/features/bulk/lib/labels'
import { resolveContactStatusBadge } from '@/features/repayment/lib/contact-status'
import {
  repaymentActionOptions,
  repaymentBulkActionOptions
} from '@/features/repayment/lib/repayment-action'
import { repaymentBucketOptions } from '@/features/repayment/lib/repayment-bucket'
import { repaymentTagOptions } from '@/features/repayment/lib/repayment-tags'
import { serverApi } from '@/shared/api'
import { ChoiceTile } from '@/shared/components/choice-tile'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { FileDrop } from '@/shared/components/file-drop'
import { CheckboxGroupField, ReorderButtons, SelectField } from '@/shared/components/form-fields'
import { VirtualizedTableBody } from '@/shared/components/table/virtualized-table-body'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/shared/components/ui/dialog'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet
} from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/shared/components/ui/radio-group'
import { Slider } from '@/shared/components/ui/slider'
import { TableCell, TableRow } from '@/shared/components/ui/table'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/components/ui/toast'
import { formatEuro } from '@/shared/lib/format-fr'

type ConfirmKind = 'send' | 'apply_without_send' | 'delete'
type Option = { value: string; label: string }
type ColState = { items: Option[]; loading: boolean; error: string | null }
type AudienceKey = 'requiredBuckets' | 'requiredActions' | 'requiredTags' | 'excludedTags'
type StepUpdater = (
  fn: (s: Bulk.SimpleDeliveryStep[]) => Bulk.SimpleDeliveryStep[],
  msg?: string,
  focusIdx?: number
) => void

const SOURCES: ReadonlyArray<[Bulk.BulkSource, string, typeof Database]> = [
  ['ecritures_locataires', 'Écritures locataires', Database],
  ['patrimoine', 'Patrimoine', Building2],
  ['baux', 'Baux', FileText],
  ['candidatures', 'Candidatures', Users],
  ['reclamations', 'Réclamations', MessageSquare]
]
const DELIVERY_KINDS = [
  ['fallback', 'Canaux successifs', 'Si un canal échoue, le suivant est tenté'],
  ['rich_rcs', 'Parcours RCS', 'Messages enchaînés selon les réponses du locataire']
] as const
const AUDIENCE_GROUPS: ReadonlyArray<
  [AudienceKey, string, string, ('requiredTags' | 'excludedTags')?]
> = [
  ['requiredBuckets', 'Phases', 'Le dossier doit appartenir à l’une des phases sélectionnées.'],
  [
    'requiredActions',
    'Actions',
    'Le dossier doit déjà avoir reçu toutes les actions sélectionnées.'
  ],
  [
    'requiredTags',
    'Tags requis',
    'Le dossier doit posséder tous les tags sélectionnés.',
    'excludedTags'
  ],
  [
    'excludedTags',
    'Tags exclus',
    'Le dossier ne doit posséder aucun des tags sélectionnés.',
    'requiredTags'
  ]
]
const AUDIENCE_RANGES = [
  [
    'amountRange',
    'Dette',
    'Montant de la dette, de 0 à 25 000 €, bornes comprises.',
    0,
    25000,
    50,
    '€'
  ],
  [
    'unpaidMonthsRange',
    'Mois d’impayés',
    'Nombre de mois d’impayés, de 0 à 24, bornes comprises.',
    0,
    24,
    0.25,
    'mois'
  ]
] as const

function toOpts(items: ReadonlyArray<{ id: string; label: string }>): Option[] {
  return items.map((i) => ({ value: i.id, label: i.label }))
}

function createStep(medium: Bulk.BulkMedium, action: string): Bulk.SimpleDeliveryStep {
  return medium === 'email' || medium === 'lre'
    ? { medium, action, subject: '', body: '', placeholderBindings: {} }
    : medium === 'courrier' || medium === 'lrar'
      ? {
          medium,
          action,
          filename: '',
          fileBase64: '',
          placeholders: [],
          placeholderBindings: {},
          summary: ''
        }
      : { medium, action, body: '', placeholderBindings: {} }
}

function defaultDelivery(kind: unknown, action: string): Bulk.BulkDelivery {
  return kind === 'fallback'
    ? { kind: 'fallback', steps: [createStep('rcs', action)] }
    : {
        kind: 'rich_rcs',
        action,
        nodes: [{ id: 'message_1', body: '', richContent: {}, transitions: {} }],
        placeholderBindings: {},
        replyTimeoutHours: 72
      }
}

function stepPlaceholders(s: Bulk.SimpleDeliveryStep) {
  return 'placeholders' in s
    ? s.placeholders
    : collectBulkPlaceholders('subject' in s ? [s.subject, s.body] : [s.body])
}

function errToast(title: string) {
  toast.add({ title, type: 'error' })
  return null
}

function LabeledField(p: {
  id?: string
  label: string
  desc?: string
  error?: string | null
  children: ReactNode
}) {
  return (
    <Field data-invalid={p.error ? '' : undefined}>
      <FieldLabel htmlFor={p.id}>{p.label}</FieldLabel>
      {p.desc ? <FieldDescription>{p.desc}</FieldDescription> : null}
      {p.children}
      {p.error ? <FieldError>{p.error}</FieldError> : null}
    </Field>
  )
}

function UnavailableEmpty(p: { icon: ReactNode; title: string; desc: string }) {
  return (
    <Empty className="min-h-60">
      <EmptyHeader>
        <EmptyMedia variant="icon">{p.icon}</EmptyMedia>
        <EmptyTitle>{p.title}</EmptyTitle>
        <EmptyDescription>{p.desc}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

function PreviewCell(p: { col: string; row: Bulk.PreviewRow }) {
  const val =
    p.col === 'emails_titulaires'
      ? p.row.email
      : p.col === 'telephones_titulaires'
        ? p.row.telephone
        : p.row.values[p.col]
  const raw =
    typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean'
      ? String(val)
      : ''
  const n = typeof val === 'number' ? val : Number(val)
  const isAmount = p.col === 'solde_locataire' || p.col === 'variation_dette_ttc_en_euros'
  const text =
    isAmount && val != null && val !== '' && Number.isFinite(n) ? formatEuro(n, true) : raw || '—'
  const kind = contactColumnKind(p.col)
  if (kind !== 'email' && kind !== 'telephone') return text
  const badge = resolveContactStatusBadge(
    val,
    p.row.values[kind === 'email' ? 'email_status' : 'telephone_status'],
    kind
  )
  return (
    <span className="inline-flex items-center gap-1.5">
      <span>{text}</span>
      {badge ? <Badge variant={badge.variant}>{badge.label}</Badge> : null}
    </span>
  )
}

function RangeField(p: {
  cfg: (typeof AUDIENCE_RANGES)[number]
  range?: { from?: string; to?: string }
  onCommit: (range: { from: string; to: string } | undefined) => void
}) {
  const id = useId()
  const [, label, desc, min, max, step, unit] = p.cfg
  const enabled = p.range !== undefined
  const [dragging, setDragging] = useState<[number, number] | null>(null)
  const val: [number, number] = dragging ?? [
    Number(p.range?.from ?? min),
    Number(p.range?.to ?? max)
  ]
  function toPair(next: number | readonly number[]): [number, number] {
    return typeof next === 'number' ? [next, next] : [next[0] ?? min, next[1] ?? max]
  }
  function commit(next: number | readonly number[]) {
    const pair = toPair(next)
    setDragging(null)
    p.onCommit({ from: String(pair[0]), to: String(pair[1]) })
  }
  return (
    <Field>
      <div className="flex items-start gap-2">
        <Checkbox
          id={id}
          checked={enabled}
          onCheckedChange={(c) => (c ? commit(val) : (setDragging(null), p.onCommit(undefined)))}
        />
        <div className="min-w-0">
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <FieldDescription>{desc}</FieldDescription>
        </div>
      </div>
      <div className="flex items-center gap-4">
        <span className="w-24 text-start tabular-nums">
          {val[0].toLocaleString('fr-FR')} {unit}
        </span>
        <Slider
          value={val}
          min={min}
          max={max}
          step={step}
          disabled={!enabled}
          getAriaLabel={(i) => `${label}, ${i === 0 ? 'minimum' : 'maximum'}`}
          getAriaValueText={(_, c) => `${c.toLocaleString('fr-FR')} ${unit}`}
          onValueChange={(next) => setDragging(toPair(next))}
          onValueCommitted={commit}
        />
        <span className="w-24 text-start tabular-nums">
          {val[1].toLocaleString('fr-FR')} {unit}
        </span>
      </div>
    </Field>
  )
}

function FallbackStepCard({
  step,
  index,
  steps,
  actions,
  cols,
  rowRef,
  updateSteps
}: {
  step: Bulk.SimpleDeliveryStep
  index: number
  steps: readonly Bulk.SimpleDeliveryStep[]
  actions: Option[]
  cols: ColState
  rowRef: (node: HTMLDivElement | null) => void
  updateSteps: StepUpdater
}) {
  function onPatch(next: Bulk.SimpleDeliveryStep) {
    return updateSteps((s) => s.map((c, i) => (i === index ? next : c)))
  }
  function move(dir: -1 | 1) {
    const target = index + dir
    if (target < 0 || target >= steps.length) return
    updateSteps(
      (s) => {
        const a = s[index]
        const b = s[target]
        if (a && b) [s[index], s[target]] = [b, a]
        return s
      },
      `Étape déplacée au rang ${target + 1}`,
      target
    )
  }
  function patchText(
    s: Extract<Bulk.SimpleDeliveryStep, { body: string }>,
    patch: { subject?: string; body?: string }
  ) {
    const next = { ...s, ...patch } as Extract<Bulk.SimpleDeliveryStep, { body: string }>
    const vals = 'subject' in next ? [next.subject, next.body] : [next.body]
    onPatch({
      ...next,
      placeholderBindings: bindMatchingPlaceholders(
        collectBulkPlaceholders(vals),
        s.placeholderBindings,
        cols.items
      )
    })
  }
  const mediumItems = BULK_MEDIA.map((m) => ({
    value: m,
    label: labels.MEDIUM_LABELS[m],
    disabled: steps.some((c, ci) => ci !== index && c.medium === m)
  }))
  const placeholders = stepPlaceholders(step)
  const tpl = {
    fields: cols.items,
    fieldsLoading: cols.loading,
    fieldsError: cols.error
  }

  return (
    <div
      ref={rowRef}
      tabIndex={-1}
      className="focus-visible:ring-ring/40 rounded-md border p-4 outline-none focus-visible:ring-1"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{index === 0 ? 'Canal initial' : `Fallback ${index}`}</p>
        <ReorderButtons
          index={index}
          total={steps.length}
          onMoveUp={() => move(-1)}
          onMoveDown={() => move(1)}
          onDelete={
            steps.length > 1
              ? () =>
                  updateSteps(
                    (s) => s.filter((_, i) => i !== index),
                    `Étape ${index + 1} supprimée`,
                    Math.min(index, steps.length - 2)
                  )
              : undefined
          }
          deleteLabel={`Supprimer ${index === 0 ? 'le canal initial' : `le fallback ${index}`}`}
        />
      </div>
      <FieldGroup>
        <div className="grid grid-cols-2 gap-2">
          <LabeledField id={`delivery-medium-${index}`} label="Canal">
            <SelectField
              id={`delivery-medium-${index}`}
              value={step.medium}
              items={mediumItems}
              onValueChange={(m) => onPatch(createStep(m, step.action))}
            />
          </LabeledField>
          <LabeledField id={`delivery-action-${index}`} label="Action">
            <SelectField
              id={`delivery-action-${index}`}
              value={step.action}
              items={actions}
              onValueChange={(action) => onPatch({ ...step, action })}
            />
          </LabeledField>
        </div>
        {'subject' in step ? (
          <LabeledField id={`delivery-subject-${index}`} label="Objet">
            <BulkTemplateField
              id={`delivery-subject-${index}`}
              value={step.subject}
              multiline={false}
              onChange={(subject) => patchText(step, { subject })}
              {...tpl}
            />
          </LabeledField>
        ) : null}
        {'body' in step ? (
          <LabeledField id={`delivery-body-${index}`} label="Message">
            <BulkTemplateField
              id={`delivery-body-${index}`}
              value={step.body}
              onChange={(body) => patchText(step, { body })}
              {...tpl}
            />
          </LabeledField>
        ) : (
          <>
            <LabeledField
              id={`delivery-docx-${index}`}
              label="Modèle Word"
              desc="Fichier .docx, 1 Mo maximum, sans boucle ni condition."
            >
              <FileDrop
                id={`delivery-docx-${index}`}
                accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                placeholder="Déposer le DOCX"
                onFiles={([file]) => {
                  if (!file) return
                  void file
                    .arrayBuffer()
                    .then((b) => inspectBulkDocx(file.name, b))
                    .then(
                      (up) =>
                        onPatch({
                          ...step,
                          ...up,
                          placeholderBindings: draftLib.reconcilePlaceholderBindings(
                            up.placeholders,
                            step.placeholderBindings
                          )
                        }),
                      (e: unknown) =>
                        errToast(
                          e instanceof Error ? e.message : 'Lecture du fichier Word impossible'
                        )
                    )
                }}
              />
              {step.filename ? (
                <p className="text-muted-foreground text-xs">
                  <FileUp className="me-1 inline size-4" />
                  {step.filename} · {step.placeholders.length} placeholder
                  {step.placeholders.length === 1 ? '' : 's'}
                </p>
              ) : null}
            </LabeledField>
            <LabeledField
              id={`delivery-summary-${index}`}
              label="Résumé du courrier"
              desc="Quelques phrases sur ce que dit le courrier. Enregistrées dans le dossier pour un usage ultérieur, sans s’afficher dans l’historique."
            >
              <Textarea
                id={`delivery-summary-${index}`}
                rows={3}
                maxLength={500}
                value={step.summary}
                onChange={(e) => onPatch({ ...step, summary: e.target.value })}
              />
            </LabeledField>
            {placeholders.length > 0 ? (
              <LabeledField
                label="Variables"
                desc="Indiquez quelle colonne alimente chaque variable du message."
                error={cols.error}
              >
                <div className="flex flex-col gap-2">
                  {placeholders.map((key) => (
                    <Field key={key} orientation="horizontal">
                      <FieldLabel
                        htmlFor={`delivery-${index}-b-${key}`}
                        className="shrink-0"
                      >{`{{${key}}}`}</FieldLabel>
                      <SelectField
                        id={`delivery-${index}-b-${key}`}
                        value={step.placeholderBindings[key] ?? ''}
                        items={cols.items}
                        disabled={cols.loading || cols.error !== null}
                        placeholder={cols.loading ? 'Chargement…' : 'Choisir une colonne'}
                        className="min-w-0 flex-1"
                        onValueChange={(col) =>
                          onPatch({
                            ...step,
                            placeholderBindings: {
                              ...step.placeholderBindings,
                              [key]: col
                            }
                          })
                        }
                      />
                    </Field>
                  ))}
                </div>
              </LabeledField>
            ) : null}
          </>
        )}
      </FieldGroup>
    </div>
  )
}

function BulkPreviewSection({
  preview,
  previewing,
  channelTotals,
  onPage,
  onOpenMessage
}: {
  preview: Bulk.PreviewQueryResult
  previewing: boolean
  channelTotals: string
  onPage: (offset: number) => void
  onOpenMessage: (row: Bulk.PreviewRow) => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const { offset, limit, rows, totals } = preview
  return (
    <>
      <p className="text-muted-foreground mt-8 text-xs">
        {totals.total} ligne{totals.total === 1 ? '' : 's'} · {totals.eligible} éligible
        {totals.eligible === 1 ? '' : 's'} · {totals.noUsableRoute} sans route exploitable
        {channelTotals ? ` · ${channelTotals}` : ''}
        {previewing ? ' · Mise à jour…' : ''}
      </p>
      {totals.total > rows.length ? (
        <div className="mt-2 flex gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={offset === 0 || previewing}
            onClick={() => onPage(Math.max(0, offset - limit))}
          >
            Précédent
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={offset + rows.length >= totals.total || previewing}
            onClick={() => onPage(offset + limit)}
          >
            Suivant
          </Button>
        </div>
      ) : null}
      <div ref={scrollRef} className="mt-4 max-h-128 overflow-auto">
        <table className="w-max min-w-full table-fixed font-sans text-xs tabular-nums">
          <thead className="bg-background text-muted-foreground sticky top-0 z-10 text-xs font-semibold">
            <tr className="border-border/60 border-b">
              <th className="w-28 p-2 text-start font-medium">Locataire</th>
              <th className="w-28 p-2 text-start font-medium">Dette</th>
              <th className="w-48 p-2 text-start font-medium">Courriel</th>
              <th className="w-40 p-2 text-start font-medium">Téléphone</th>
              <th className="w-36 p-2 text-start font-medium">Canal résolu</th>
              <th className="w-80 p-2 text-start font-medium">Acheminement</th>
              <th className="w-16 p-2 text-start font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <VirtualizedTableBody
            rows={rows}
            scrollRef={scrollRef}
            columnCount={7}
            estimateSize={40}
            renderRow={(row, { index, measureRef }) => (
              <TableRow key={row.id_bail} data-index={index} ref={measureRef}>
                {[
                  row.id_bail,
                  <PreviewCell key="s" col="solde_locataire" row={row} />,
                  <PreviewCell key="e" col="emails_titulaires" row={row} />,
                  <PreviewCell key="t" col="telephones_titulaires" row={row} />,
                  row.route
                    ? row.route.kind === 'rich_rcs'
                      ? 'RCS · parcours enrichi'
                      : `${labels.MEDIUM_LABELS[row.route.medium]} · rang ${row.route.stepIndex + 1}`
                    : labels.PREVIEW_STATUS_LABELS.no_usable_route,
                  row.skippedSteps.length > 0
                    ? row.skippedSteps
                        .map(
                          (s) =>
                            `${labels.MEDIUM_LABELS[s.medium]} : ${s.reasons.map(labels.previewStepReasonLabel).join(', ')}`
                        )
                        .join(' · ')
                    : labels.PREVIEW_STATUS_LABELS[row.status]
                ].map((cell, i) => (
                  <TableCell key={i} className="whitespace-normal">
                    {cell}
                  </TableCell>
                ))}
                <TableCell>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Aperçu du message"
                    disabled={row.status !== 'eligible'}
                    onClick={() => onOpenMessage(row)}
                  >
                    <Eye />
                  </Button>
                </TableCell>
              </TableRow>
            )}
          />
        </table>
      </div>
    </>
  )
}

async function fetchBulkPreview(
  url: string,
  definition: Bulk.BulkOperationDefinition,
  savedId: string | null,
  offset: number,
  genRef: RefObject<number>,
  setPreviewing: (v: boolean) => void,
  setPreview: (v: Bulk.PreviewQueryResult) => void
) {
  if (
    definition.source !== 'ecritures_locataires' ||
    !serverApi.previewBulkOperationQuery ||
    bulkDeliveryError(definition.delivery)
  )
    return
  const gen = ++genRef.current
  setPreviewing(true)
  try {
    const res = await serverApi.previewBulkOperationQuery({
      url,
      definition,
      bulkOperationId: savedId ?? undefined,
      offset
    })
    if (gen === genRef.current) {
      if (!res) errToast('Prévisualisation impossible')
      else setPreview(res.data)
    }
  } finally {
    if (gen === genRef.current) setPreviewing(false)
  }
}

export function BulkEditor(p: {
  url: string
  record: Bulk.BulkOperationRecord | null
  onBack: () => void
  onSaved: (record: Bulk.BulkOperationRecord) => void
  onArchived: () => void
}) {
  const uid = useId()
  const [draft, setDraft] = useState<draftLib.BulkDraft>(() => draftLib.draftFromRecord(p.record))
  const [savedId, setSavedId] = useState(p.record?.id ?? null)
  const [preview, setPreview] = useState<Bulk.PreviewQueryResult | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [busy, setBusy] = useState<'save' | 'send' | null>(null)
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null)
  const [messagePreview, setMessagePreview] = useState<Bulk.PreviewMessageResult | null>(null)
  const [planAnnouncement, setPlanAnnouncement] = useState('')
  const [colSnap, setColSnap] = useState<{
    url: string
    items: Option[]
    error: string | null
  }>({
    url: '',
    items: [],
    error: null
  })
  const previewGen = useRef(0)
  const commandId = useRef<string | null>(null)
  const planRowRefs = useRef<Array<HTMLDivElement | null>>([])

  const cols: ColState = {
    items: colSnap.url === p.url ? colSnap.items : [],
    error: colSnap.url === p.url ? colSnap.error : null,
    loading: colSnap.url !== p.url
  }
  const sourceSupported = draft.definition.source === 'ecritures_locataires'
  const fallbackDelivery =
    draft.definition.delivery.kind === 'fallback' ? draft.definition.delivery : null
  const retentionError = draftLib.reportsToKeepError(draft.reportsToKeep)
  const colsUnavailable =
    Boolean(fallbackDelivery?.steps.some((s) => stepPlaceholders(s).length > 0)) &&
    (cols.loading || cols.error !== null)
  const bulkActionItems = toOpts(repaymentBulkActionOptions())
  const bucketItems = toOpts(repaymentBucketOptions())
  const tagItems = repaymentTagOptions().map((t) => ({ value: t, label: t }))
  const audienceOpts: Record<AudienceKey, Option[]> = {
    requiredBuckets: bucketItems,
    requiredActions: toOpts(repaymentActionOptions()),
    requiredTags: tagItems,
    excludedTags: tagItems
  }
  const applyDisabled =
    busy === 'send' ||
    !sourceSupported ||
    colsUnavailable ||
    bulkDeliveryError(draft.definition.delivery) !== null
  function patchDraft(partial: Partial<draftLib.BulkDraft>) {
    return setDraft((c) => ({ ...c, ...partial }))
  }
  function patchDef(partial: Partial<Bulk.BulkOperationDefinition>) {
    return setDraft((c) => ({
      ...c,
      definition: { ...c.definition, ...partial }
    }))
  }

  useEffect(() => {
    let cancelled = false
    void draftLib.loadPlaceholderColumnItems(p.url).then(
      (items) => {
        if (cancelled) return
        setColSnap({ url: p.url, items, error: null })
        setDraft((c) => ({
          ...c,
          definition: draftLib.restrictBindingsToColumns(
            c.definition,
            new Set(items.map((i) => i.value))
          )
        }))
      },
      () =>
        !cancelled &&
        setColSnap({
          url: p.url,
          items: [],
          error: 'Impossible de charger les colonnes disponibles.'
        })
    )
    return () => {
      cancelled = true
    }
  }, [p.url])

  useEffect(() => {
    if (!sourceSupported || colsUnavailable || bulkDeliveryError(draft.definition.delivery)) return
    const t = window.setTimeout(
      () =>
        void fetchBulkPreview(
          p.url,
          draft.definition,
          savedId,
          0,
          previewGen,
          setPreviewing,
          setPreview
        ),
      250
    )
    return () => window.clearTimeout(t)
  }, [colsUnavailable, draft.definition, p.url, savedId, sourceSupported])

  function runPreview(offset = 0) {
    return fetchBulkPreview(
      p.url,
      draft.definition,
      savedId,
      offset,
      previewGen,
      setPreviewing,
      setPreview
    )
  }

  const updateSteps: StepUpdater = (fn, msg, focusIdx) => {
    if (!fallbackDelivery) return
    const steps = fn([...fallbackDelivery.steps]) as [
      Bulk.SimpleDeliveryStep,
      ...Bulk.SimpleDeliveryStep[]
    ]
    patchDef({ delivery: { kind: 'fallback', steps } })
    if (msg) setPlanAnnouncement(msg)
    if (focusIdx !== undefined)
      window.requestAnimationFrame(() => planRowRefs.current[focusIdx]?.focus())
  }

  async function persist(): Promise<Bulk.BulkOperationRecord | null> {
    if (!window.api || !draft.name.trim() || retentionError) return errToast('Le nom est requis')
    setBusy('save')
    try {
      const body = draftLib.bulkOperationWriteBody(draft)
      const res = savedId
        ? await serverApi.patchBulkOperation({
            url: p.url,
            id: savedId,
            patch: body
          })
        : await serverApi.createBulkOperation({ url: p.url, ...body })
      if (!res) return errToast('Enregistrement impossible')
      setSavedId(res.data.id)
      p.onSaved(res.data)
      return res.data
    } finally {
      setBusy(null)
    }
  }

  async function openMessage(row: Bulk.PreviewRow) {
    if (!serverApi.previewBulkOperationMessage || !row.route) return
    const res = await serverApi.previewBulkOperationMessage({
      url: p.url,
      definition: draft.definition,
      id_bail: row.id_bail,
      bulkOperationId: savedId ?? undefined
    })
    if (!res) errToast('Aperçu du message impossible')
    else setMessagePreview(res.data)
  }

  async function handleApply(send: boolean) {
    setConfirm(null)
    if (bulkDeliveryError(draft.definition.delivery)) return
    const saved = await persist()
    if (!saved || !serverApi.executeBulkOperation) return
    setBusy('send')
    try {
      commandId.current = draftLib.nextBulkOperationCommandId(commandId.current)
      const res = await serverApi.executeBulkOperation({
        url: p.url,
        id: saved.id,
        mode: send ? 'send' : 'apply_without_send',
        clientCommandId: commandId.current
      })
      if (!res) return void errToast(send ? 'Envoi impossible' : 'Application impossible')
      const n = send ? res.data.totals.queued : res.data.totals.applied
      toast.add({
        title: send
          ? `${n} envoi${n === 1 ? '' : 's'} accepté${n === 1 ? '' : 's'}`
          : `${n} dossier${n === 1 ? '' : 's'} avancé${n === 1 ? '' : 's'}`,
        type: 'success'
      })
      await runPreview()
      commandId.current = null
    } finally {
      setBusy(null)
    }
  }

  async function handleDelete() {
    setConfirm(null)
    if (!savedId || !serverApi.deleteBulkOperation) return
    if (!(await serverApi.deleteBulkOperation({ url: p.url, id: savedId })))
      return void errToast('Suppression impossible')
    toast.add({ title: 'Traitement supprimé', type: 'success' })
    p.onArchived()
  }

  function openApplyConfirm(kind: 'send' | 'apply_without_send') {
    if (!sourceSupported) return
    commandId.current = draftLib.nextBulkOperationCommandId(commandId.current)
    if (!preview) void runPreview().then(() => setConfirm(kind))
    else setConfirm(kind)
  }

  const channelTotals = preview ? labels.formatPreviewChannelTotals(preview.totals.channels) : ''
  const suffix = channelTotals ? ` ${channelTotals}.` : ''
  const el = preview?.totals.eligible ?? 0
  const tot = preview?.totals.total ?? 0
  const pendingDesc = 'Les destinataires seront prévisualisés avant confirmation.'
  const confirmSpec: Record<
    ConfirmKind,
    {
      title: string
      desc: string
      label: string
      variant?: 'destructive'
      run: () => void
    }
  > = {
    send: {
      title: 'Appliquer le traitement ?',
      desc: preview
        ? `${tot} dossier${tot === 1 ? '' : 's'} concerné${tot === 1 ? '' : 's'}. Seuls les ${el} éligible${el === 1 ? '' : 's'} recevront un message.${suffix}`
        : pendingDesc,
      label: 'Appliquer le traitement',
      run: () => void handleApply(true)
    },
    apply_without_send: {
      title: 'Traiter sans envoyer ?',
      desc: preview
        ? `${el} dossier${el === 1 ? '' : 's'} éligible${el === 1 ? '' : 's'}. Aucun message ne sera envoyé. Les activités seront les mêmes qu’après un envoi.${suffix}`
        : pendingDesc,
      label: 'Traiter sans envoyer',
      run: () => void handleApply(false)
    },
    delete: {
      title: 'Supprimer ce traitement ?',
      desc: 'Le traitement est retiré définitivement. Les activités déjà écrites sur les locataires restent.',
      label: 'Supprimer',
      variant: 'destructive',
      run: () => void handleDelete()
    }
  }
  const activeConfirm = confirm ? confirmSpec[confirm] : null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-border bg-background sticky top-0 z-20 flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b py-2 ps-2 pe-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Retour"
            onClick={p.onBack}
          >
            <ArrowLeft />
          </Button>
          <h2 className="m-0 truncate font-sans text-xl leading-6 font-semibold tracking-tight">
            {draft.name.trim() || 'Nouveau traitement'}
          </h2>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
          {savedId ? (
            <Button type="button" variant="destructive" onClick={() => setConfirm('delete')}>
              Supprimer
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={busy === 'save' || retentionError !== null}
            onClick={() => void persist()}
          >
            Enregistrer
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={applyDisabled}
            onClick={() => openApplyConfirm('apply_without_send')}
          >
            Traiter sans envoyer
          </Button>
          <Button type="button" disabled={applyDisabled} onClick={() => openApplyConfirm('send')}>
            Appliquer le traitement
          </Button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl px-6 py-6">
          <FieldGroup>
            <FieldSet>
              <FieldLegend>Traitement</FieldLegend>
              <FieldGroup>
                <LabeledField
                  id={`${uid}-name`}
                  label="Nom"
                  desc="Affiché dans la liste des traitements, pour le retrouver et le réutiliser."
                >
                  <Input
                    id={`${uid}-name`}
                    value={draft.name}
                    onChange={(e) => patchDraft({ name: e.target.value })}
                  />
                </LabeledField>
                <LabeledField
                  id={`${uid}-desc`}
                  label="Description"
                  desc="Rappel de ce que fait le traitement, avant de le relancer."
                >
                  <Textarea
                    id={`${uid}-desc`}
                    rows={3}
                    value={draft.description}
                    onChange={(e) => patchDraft({ description: e.target.value })}
                  />
                </LabeledField>
                <LabeledField label="Source" desc="Dossiers sur lesquels le traitement travaille.">
                  <RadioGroup
                    value={draft.definition.source}
                    onValueChange={(s) => patchDef({ source: s as Bulk.BulkSource })}
                    className="grid grid-cols-2"
                  >
                    {SOURCES.map(([value, title, Icon]) => {
                      const available = value === 'ecritures_locataires'
                      return (
                        <ChoiceTile
                          key={value}
                          as="label"
                          htmlFor={`bulk-source-${value}`}
                          icon={<Icon />}
                          title={title}
                          caption={available ? undefined : 'Bientôt disponible'}
                          signal={
                            <RadioGroupItem
                              id={`bulk-source-${value}`}
                              value={value}
                              disabled={!available}
                            />
                          }
                          selected={draft.definition.source === value}
                          interactive
                          disabled={!available}
                        />
                      )
                    })}
                  </RadioGroup>
                </LabeledField>
                <LabeledField
                  id={`${uid}-keep`}
                  label="Rapports conservés"
                  desc="Nombre d’exécutions terminées à garder dans l’historique."
                  error={retentionError}
                >
                  <Input
                    id={`${uid}-keep`}
                    type="number"
                    min={1}
                    step={1}
                    value={draft.reportsToKeep}
                    aria-invalid={retentionError ? true : undefined}
                    onChange={(e) => patchDraft({ reportsToKeep: e.target.value })}
                  />
                </LabeledField>
                <Field orientation="horizontal">
                  <Checkbox
                    id={`${uid}-notify`}
                    checked={draft.definition.notifyManager}
                    onCheckedChange={(c) => patchDef({ notifyManager: c })}
                  />
                  <div>
                    <FieldLabel htmlFor={`${uid}-notify`}>Notifier le référent</FieldLabel>
                    <FieldDescription>
                      Le référent du dossier est prévenu à chaque activité créée par cette
                      exécution.
                    </FieldDescription>
                  </div>
                </Field>
              </FieldGroup>
            </FieldSet>

            {sourceSupported ? (
              <>
                <FieldSet>
                  <FieldLegend>Acheminement</FieldLegend>
                  <FieldGroup>
                    <LabeledField
                      label="Type"
                      desc="Comment contacter : des canaux l’un après l’autre, ou un parcours RCS qui enchaîne les messages selon les réponses."
                    >
                      <RadioGroup
                        value={draft.definition.delivery.kind}
                        className="grid grid-cols-2"
                        onValueChange={(kind) =>
                          patchDef({
                            delivery: defaultDelivery(kind, bulkActionItems[0]?.value ?? '')
                          })
                        }
                      >
                        {DELIVERY_KINDS.map(([value, title, caption]) => (
                          <ChoiceTile
                            key={value}
                            as="label"
                            htmlFor={`delivery-kind-${value}`}
                            title={title}
                            caption={caption}
                            signal={<RadioGroupItem id={`delivery-kind-${value}`} value={value} />}
                            selected={draft.definition.delivery.kind === value}
                            interactive
                          />
                        ))}
                      </RadioGroup>
                    </LabeledField>
                    {fallbackDelivery ? (
                      <LabeledField
                        label="Canaux"
                        desc="Chaque canal n’apparaît qu’une fois. Le premier qui aboutit est utilisé. Le contenu est enregistré dans le traitement."
                      >
                        <div className="flex flex-col gap-2">
                          {fallbackDelivery.steps.map((step, index) => (
                            <FallbackStepCard
                              key={`${step.medium}-${index}`}
                              step={step}
                              index={index}
                              steps={fallbackDelivery.steps}
                              actions={bulkActionItems}
                              cols={cols}
                              rowRef={(node) => {
                                planRowRefs.current[index] = node
                              }}
                              updateSteps={updateSteps}
                            />
                          ))}
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          className="w-fit"
                          disabled={fallbackDelivery.steps.length >= BULK_MEDIA.length}
                          onClick={() => {
                            const m = BULK_MEDIA.find(
                              (c) => !fallbackDelivery.steps.some((s) => s.medium === c)
                            )
                            if (!m) return
                            const n = fallbackDelivery.steps.length
                            updateSteps(
                              (s) => [...s, createStep(m, bulkActionItems[0]?.value ?? '')],
                              `Fallback ${n} ajouté`,
                              n
                            )
                          }}
                        >
                          <Plus data-icon="inline-start" />
                          Ajouter un fallback
                        </Button>
                        <span className="sr-only" aria-live="polite">
                          {planAnnouncement}
                        </span>
                      </LabeledField>
                    ) : (
                      <UnavailableEmpty
                        icon={<MessageSquare />}
                        title="RCS enrichi bientôt disponible"
                        desc="La création de parcours conversationnels sera proposée prochainement."
                      />
                    )}
                    <LabeledField
                      label="Phase d’arrivée"
                      desc="Après le premier envoi réussi, ou si vous traitez sans envoyer, le dossier rejoint cette phase."
                    >
                      <SelectField
                        value={draft.definition.bucketId}
                        items={bucketItems}
                        onValueChange={(bucketId) => patchDef({ bucketId })}
                      />
                    </LabeledField>
                  </FieldGroup>
                </FieldSet>

                <FieldSet>
                  <FieldLegend>Audience</FieldLegend>
                  <FieldGroup>
                    {AUDIENCE_GROUPS.map(([key, label, desc, conflict]) => (
                      <LabeledField key={key} label={label} desc={desc}>
                        <CheckboxGroupField
                          options={audienceOpts[key]}
                          selected={draft.definition[key]}
                          onChange={(next) =>
                            patchDef(
                              conflict
                                ? {
                                    [key]: next,
                                    [conflict]: draft.definition[conflict].filter(
                                      (i) => !next.includes(i)
                                    )
                                  }
                                : { [key]: next }
                            )
                          }
                        />
                      </LabeledField>
                    ))}
                    {AUDIENCE_RANGES.map((cfg) => (
                      <RangeField
                        key={cfg[0]}
                        cfg={cfg}
                        range={draft.definition[cfg[0]]}
                        onCommit={(range) => patchDef({ [cfg[0]]: range })}
                      />
                    ))}
                  </FieldGroup>
                </FieldSet>
              </>
            ) : (
              <UnavailableEmpty
                icon={<Database />}
                title="Source bientôt disponible"
                desc="L’aperçu et l’exécution ne sont pas encore disponibles pour cette source."
              />
            )}
          </FieldGroup>

          {previewing && !preview ? (
            <p className="text-muted-foreground mt-8 text-xs">Chargement de l’aperçu…</p>
          ) : null}
          {preview ? (
            <BulkPreviewSection
              preview={preview}
              previewing={previewing}
              channelTotals={channelTotals}
              onPage={(offset) => void runPreview(offset)}
              onOpenMessage={(row) => void openMessage(row)}
            />
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={activeConfirm !== null}
        title={activeConfirm?.title ?? ''}
        description={activeConfirm?.desc ?? ''}
        confirmLabel={activeConfirm?.label ?? ''}
        confirmVariant={activeConfirm?.variant}
        onConfirm={() => activeConfirm?.run()}
        onCancel={() => {
          if (confirm !== 'delete') commandId.current = null
          setConfirm(null)
        }}
      />
      <Dialog
        open={messagePreview !== null}
        onOpenChange={(open) => !open && setMessagePreview(null)}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Aperçu du message</DialogTitle>
            <DialogDescription>
              {messagePreview
                ? messagePreview.kind === 'pdf'
                  ? messagePreview.filename
                  : `${labels.MEDIUM_LABELS[messagePreview.medium]}${messagePreview.kind === 'text' && messagePreview.subject ? ` · ${messagePreview.subject}` : ''}`
                : null}
            </DialogDescription>
          </DialogHeader>
          {messagePreview ? <BulkMessagePreview preview={messagePreview} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
