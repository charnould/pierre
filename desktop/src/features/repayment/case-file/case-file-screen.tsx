import {
  type CommonData,
  readRepaymentCaseFile,
  refreshCaseFile,
  type RepaymentCaseFile,
  type Schedule,
  type SocialFinancialDiagnosis
} from '@pierre/shared/repayment-case-file'
import {
  type MissingDocumentField,
  missingRepaymentDocumentFields
} from '@pierre/shared/repayment-document-fields'
import { defaultPhase } from '@pierre/shared/repayment-phases'
import { ArrowLeft, ArrowUpRight, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { serverApi } from '@/shared/api'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/shared/components/ui/dropdown-menu'
import { FieldGroup } from '@/shared/components/ui/field'
import { toast } from '@/shared/components/ui/toast'
import { repaymentSetup } from '@/shared/lib/instance-customization'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'

import {
  type ChronologyEntry,
  prepareChronologyForSave,
  toDocumentChronologyRows
} from '../lib/case-file-chronology'
import type { TenantRepaymentRow } from '../lib/classify-tenants'
import { isDepartedTenantRow } from '../lib/repayment-bucket'
import { invalidateRepaymentTimelineCache } from '../lib/repayment-timeline-cache'
import { BudgetSection } from './budget-section'
import { ChronologySection } from './chronology-section'
import { DiagnosisSection } from './diagnosis-section'
import { FormSection } from './form-controls'
import { HouseholdSection } from './household-section'
import { IdentificationSection } from './identification-section'
import { LeaseAccountSection } from './lease-account-section'
import { normalizeCaseFile } from './normalize-case-file'
import {
  applyScheduleChange,
  createInitialSchedule,
  rebalanceScheduleIfDebtChanged
} from './schedule-edits'
import { ScheduleSection } from './schedule-section'
import { caseFileFromTenant, tenantFromCaseFile } from './tenant-case-file'

import './case-file.css'

const EXPORT_DOCUMENTS = [
  { id: 'diagnostic', label: 'Diagnostic' },
  { id: 'plan', label: 'Plan d’apurement' },
  { id: 'protocole', label: 'Protocole de cohésion sociale' }
] as const
const EXPORT_FORMATS = [
  ['docx', 'Word'],
  ['pdf', 'PDF']
] as const
const SAVE_STATUS = {
  pristine: 'Aucune modification',
  dirty: 'Modifications à enregistrer',
  saved: 'Version enregistrée'
} as const

type ExportDocumentId = (typeof EXPORT_DOCUMENTS)[number]['id']
export type CaseFileSavedPayload = {
  tenant: TenantRepaymentRow
  activityId: number
  composeMode?: 'note'
}

function errorToast(title: string) {
  return toast.add({ title, type: 'error' })
}

export function CaseFileScreen(p: {
  url?: string
  tenant: TenantRepaymentRow
  initialCaseFile?: RepaymentCaseFile
  initialChronology?: ChronologyEntry[]
  columnValues?: ColumnValuesConfig
  existingActivityId?: number
  onClose: () => void
  onSaved?: (payload: CaseFileSavedPayload) => void
}) {
  const { url, tenant, existingActivityId, onSaved } = p
  const [caseFile, setCaseFile] = useState<RepaymentCaseFile>(() =>
    refreshCaseFile(p.initialCaseFile ?? caseFileFromTenant(tenant))
  )
  const [scheduleDraft, setScheduleDraft] = useState<Schedule | null>(null)
  const [saveState, setSaveState] = useState<keyof typeof SAVE_STATUS>('pristine')
  const [saving, setSaving] = useState(false)
  const [chronology, setChronology] = useState(p.initialChronology ?? [])
  const [openAdultDetail, setOpenAdultDetail] = useState<number | null>(null)
  const [inspectedDocument, setInspectedDocument] = useState<ExportDocumentId | null>(null)
  const [focusTarget, setFocusTarget] = useState<string | null>(null)

  const common = caseFile.donnees_communes
  const { documentTags, phases, schedule: scheduleConfig } = repaymentSetup()
  const stage = defaultPhase(phases)
  const defaultScheduleDay = Math.min(...scheduleConfig.allowedDays)
  const chronologyRows = toDocumentChronologyRows(chronology)
  function missingFor(kind: ExportDocumentId) {
    return documentTags[kind]
      ? missingRepaymentDocumentFields(documentTags[kind], caseFile, chronologyRows, stage)
      : []
  }
  const inspectedMissing = inspectedDocument ? missingFor(inspectedDocument) : []
  const missingSignature = inspectedDocument
    ? inspectedMissing.map((f) => `${f.targetId}\t${f.adultPopoverIndex ?? ''}`).join('|')
    : ''

  useEffect(() => {
    if (inspectedDocument && inspectedMissing.length > 0) {
      document.getElementById('champs-manquants')?.scrollIntoView({ block: 'nearest' })
    }
  }, [inspectedDocument, inspectedMissing.length])

  useEffect(() => {
    if (!missingSignature) return
    const targets = missingSignature.split('|').map((entry) => {
      const [targetId = '', pop = ''] = entry.split('\t')
      return {
        targetId,
        adultPopoverIndex: pop === '' ? undefined : Number(pop)
      }
    })
    let cleanup = syncInvalidControls(document, targets)
    const frame =
      openAdultDetail == null
        ? 0
        : requestAnimationFrame(() => {
            cleanup()
            cleanup = syncInvalidControls(document, targets)
          })
    return () => {
      if (frame) cancelAnimationFrame(frame)
      cleanup()
    }
  }, [missingSignature, openAdultDetail])

  useEffect(() => {
    if (!focusTarget) return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const node = document.getElementById(focusTarget) ?? document.getElementById('chronologie')
        node?.scrollIntoView({ block: 'center' })
        if (node instanceof HTMLElement) node.focus({ preventScroll: true })
        setFocusTarget(null)
      })
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [focusTarget, openAdultDetail])

  function patchCommon(patch: Partial<CommonData>) {
    setSaveState('dirty')
    setScheduleDraft((d) => rebalanceScheduleIfDebtChanged(common, { ...common, ...patch }, d))
    setCaseFile((cur) => {
      const nextCommon = { ...cur.donnees_communes, ...patch }
      return refreshCaseFile({
        ...cur,
        donnees_communes: nextCommon,
        echeancier: rebalanceScheduleIfDebtChanged(cur.donnees_communes, nextCommon, cur.echeancier)
      })
    })
  }

  function patchDiagnosis(diagnostic: SocialFinancialDiagnosis) {
    setSaveState('dirty')
    setCaseFile((cur) => ({ ...cur, diagnostic }))
  }

  function handleScheduleChange(next: Schedule) {
    setSaveState('dirty')
    setScheduleDraft(next)
    setCaseFile((cur) =>
      refreshCaseFile({
        ...cur,
        echeancier: applyScheduleChange(
          cur.donnees_communes,
          cur.echeancier ?? next,
          next,
          new Date(),
          defaultScheduleDay
        )
      })
    )
  }

  function handleScheduleIncludedChange(included: boolean) {
    setSaveState('dirty')
    if (!included) {
      setScheduleDraft(caseFile.echeancier)
      return setCaseFile((cur) => ({ ...cur, echeancier: null }))
    }
    const restored =
      scheduleDraft ??
      caseFile.echeancier ??
      createInitialSchedule(
        common,
        scheduleConfig.defaultInstallments,
        new Date(),
        defaultScheduleDay
      )
    setCaseFile(refreshCaseFile({ ...caseFile, echeancier: restored }))
  }

  function markSaved(title: string) {
    toast.add({ title, type: 'success' })
    setChronology((cur) =>
      cur.map((e) => (e.editable && e.item.kind === 'phase' ? { ...e, editable: false } : e))
    )
    setSaveState('saved')
  }

  function validateCaseFile(draft = caseFile): RepaymentCaseFile | null {
    const readable = readRepaymentCaseFile(normalizeCaseFile(draft))
    if (!readable.ok) {
      errorToast(readable.error)
      return null
    }
    return readable.value
  }

  async function save(options?: { discuss?: boolean }, prepared?: RepaymentCaseFile) {
    const chron = prepareChronologyForSave(chronology)
    if (!chron.ok) return errorToast('Complétez chaque événement de la chronologie')
    const validated = prepared
      ? { ...prepared, chronologie: chron.actions }
      : validateCaseFile({ ...caseFile, chronologie: chron.actions })
    if (!validated) return
    const { id_client: clientId, id_bail: tenantId } = validated.donnees_communes.identification
    if (!clientId || !tenantId)
      return errorToast(clientId ? 'Indiquez l’identifiant bail' : 'Indiquez l’identifiant client')
    if (!url) return markSaved('Plan prêt (aperçu local)')
    setSaving(true)
    try {
      const payload = {
        caseFile: validated,
        historicalStages: chron.historicalStages
      }
      const response = existingActivityId
        ? await serverApi.patchActivity({
            url,
            id: existingActivityId,
            patch: { operation: 'saveRepaymentCaseFile', ...payload }
          })
        : await serverApi.createActivity({
            url,
            module: 'impayes',
            targetRef: tenantId,
            type: 'dossier_impayes',
            ...payload
          })
      const activityId = response?.data?.id
      if (!activityId) return errorToast("Le plan n'a pas pu être enregistré")
      invalidateRepaymentTimelineCache(url, clientId ?? tenant.id_client, tenantId)
      markSaved('Plan enregistré')
      onSaved?.({
        tenant: tenantFromCaseFile(validated),
        activityId,
        ...(options?.discuss ? { composeMode: 'note' as const } : {})
      })
    } finally {
      setSaving(false)
    }
  }

  async function discuss() {
    const validated = validateCaseFile()
    if (!validated) return
    if (
      existingActivityId &&
      saveState !== 'dirty' &&
      validated.donnees_communes.identification.id_bail
    ) {
      return onSaved?.({
        tenant: tenantFromCaseFile(validated),
        activityId: existingActivityId,
        composeMode: 'note'
      })
    }
    await save({ discuss: true }, validated)
  }

  async function exportDocument(kind: ExportDocumentId, format: 'docx' | 'pdf') {
    if (!url || !serverApi.exportRepaymentDocument) return errorToast('Export impossible')
    const validated = validateCaseFile()
    if (!validated) return
    if (missingFor(kind).length > 0) return setInspectedDocument(kind)
    const result = await serverApi.exportRepaymentDocument({
      url,
      document: kind,
      format,
      dossier: validated,
      chronologie: chronologyRows
    })
    if (result && 'canceled' in result) return
    if (!result || !('saved' in result))
      errorToast((result && 'error' in result && result.error?.message) || 'Export impossible')
  }

  return (
    <main className="bg-background min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-8">
      <div className="max-w-document mx-auto flex w-full flex-col gap-4">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Retour"
          onClick={p.onClose}
        >
          <ArrowLeft />
        </Button>
        <IdentificationSection
          common={common}
          identifiersLocked={Boolean(existingActivityId)}
          tenantIdLocked={Boolean(existingActivityId || tenant.id_bail)}
          onCommonChange={patchCommon}
        />
        <HouseholdSection
          household={common.foyer}
          openDetailIndex={openAdultDetail}
          onOpenDetailIndexChange={setOpenAdultDetail}
          onChange={(foyer) => patchCommon({ foyer })}
        />
        <LeaseAccountSection common={common} onCommonChange={patchCommon} />
        <BudgetSection
          household={common.foyer}
          budget={common.budget}
          onChange={(patch) => patchCommon({ budget: { ...common.budget, ...patch } })}
        />
        <DiagnosisSection
          common={common}
          onCommonChange={patchCommon}
          diagnosis={caseFile.diagnostic}
          onDiagnosisChange={patchDiagnosis}
        />
        <ChronologySection
          entries={chronology}
          columnValues={p.columnValues}
          phaseDisabled={isDepartedTenantRow(tenant)}
          onChange={(entries) => {
            setSaveState('dirty')
            setChronology(entries)
          }}
        />
        <ScheduleSection
          schedule={caseFile.echeancier}
          onScheduleChange={handleScheduleChange}
          onIncludedChange={handleScheduleIncludedChange}
          assessment={caseFile.diagnostic}
          onAssessmentChange={(a) => patchDiagnosis({ ...caseFile.diagnostic, ...a })}
        />
        {inspectedDocument && inspectedMissing.length > 0 ? (
          <MissingFieldsSection
            documentLabel={EXPORT_DOCUMENTS.find((d) => d.id === inspectedDocument)?.label ?? ''}
            fields={inspectedMissing}
            onClose={() => setInspectedDocument(null)}
            onJump={(field) => {
              setOpenAdultDetail(field.adultPopoverIndex ?? null)
              setFocusTarget(field.targetId)
            }}
          />
        ) : null}
        <footer className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => void save()}>
              Enregistrer
            </Button>
            <p className="text-muted-foreground text-xs leading-4" aria-live="polite">
              {SAVE_STATUS[saveState]}
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => void discuss()}
            >
              Discuter
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button type="button" variant="outline" />}>
                Exporter
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-max">
                <DropdownMenuGroup>
                  {EXPORT_DOCUMENTS.map((doc) => {
                    const missing = missingFor(doc.id)
                    return documentTags[doc.id] && missing.length > 0 ? (
                      <DropdownMenuItem
                        key={doc.id}
                        className="justify-between"
                        onClick={() => setInspectedDocument(doc.id)}
                      >
                        {doc.label}
                        <span className="text-destructive tabular-nums">
                          {missing.length} à compléter
                        </span>
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuSub key={doc.id}>
                        <DropdownMenuSubTrigger>{doc.label}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          <DropdownMenuGroup>
                            {EXPORT_FORMATS.map(([fmt, label]) => (
                              <DropdownMenuItem
                                key={fmt}
                                onClick={() => void exportDocument(doc.id, fmt)}
                              >
                                {label}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuGroup>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    )
                  })}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button type="button" />}>
                Faire signer
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-max">
                <DropdownMenuGroup>
                  {EXPORT_DOCUMENTS.map((doc) => (
                    <DropdownMenuItem key={doc.id}>{doc.label}</DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </footer>
      </div>
    </main>
  )
}

export function MissingFieldsSection(p: {
  documentLabel: string
  fields: readonly MissingDocumentField[]
  onClose: () => void
  onJump: (field: MissingDocumentField) => void
}) {
  const groups = new Map<string, MissingDocumentField[]>()
  for (const f of p.fields) groups.set(f.section, [...(groups.get(f.section) ?? []), f])
  return (
    <FormSection
      invalid
      id="champs-manquants"
      title={`À compléter — ${p.documentLabel}`}
      action={
        <div className="flex items-center gap-2">
          <Badge variant="destructive">{p.fields.length} à compléter</Badge>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Masquer les champs à compléter"
            onClick={p.onClose}
          >
            <X />
          </Button>
        </div>
      }
    >
      <FieldGroup>
        {[...groups.entries()].map(([section, items], index) => {
          const headingId = `champs-manquants-section-${index}`
          return (
            <div
              key={section}
              role="group"
              aria-labelledby={headingId}
              className="flex flex-col gap-2"
            >
              <span id={headingId} className="text-muted-foreground text-xs leading-4 font-medium">
                {section}
              </span>
              <div className="flex flex-wrap gap-2">
                {items.map((field) => (
                  <Button
                    key={field.targetId}
                    variant="outline"
                    nativeButton={false}
                    className="w-fit"
                    render={
                      <a
                        href={`#${field.targetId}`}
                        onClick={(e) => {
                          e.preventDefault()
                          p.onJump(field)
                        }}
                      />
                    }
                  >
                    {field.label}
                    <ArrowUpRight data-icon="inline-end" className="text-muted-foreground" />
                  </Button>
                ))}
              </div>
            </div>
          )
        })}
      </FieldGroup>
    </FormSection>
  )
}

export function syncInvalidControls(
  doc: Pick<Document, 'getElementById'>,
  fields: readonly Pick<MissingDocumentField, 'targetId' | 'adultPopoverIndex'>[]
): () => void {
  const marked: HTMLElement[] = []
  for (const { targetId, adultPopoverIndex } of fields) {
    const el =
      doc.getElementById(targetId) ??
      (adultPopoverIndex != null ? doc.getElementById(`adult_${adultPopoverIndex}_details`) : null)
    if (
      !el ||
      el.tagName === 'H2' ||
      el.tagName === 'SECTION' ||
      el.getAttribute('aria-invalid') === 'true'
    )
      continue
    el.setAttribute('aria-invalid', 'true')
    marked.push(el)
  }
  return () => {
    for (const el of marked) el.removeAttribute('aria-invalid')
  }
}
