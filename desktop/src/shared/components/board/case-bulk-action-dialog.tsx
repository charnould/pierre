import { useId, useState } from 'react'

import { SelectItems } from '@/shared/components/select-items'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/shared/components/ui/dialog'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/components/ui/field'
import { RadioGroup, RadioGroupItem } from '@/shared/components/ui/radio-group'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { Spinner } from '@/shared/components/ui/spinner'
import { Textarea } from '@/shared/components/ui/textarea'

export type CaseBulkAction =
  | { kind: 'phase'; phase: string }
  | { kind: 'tag'; operation: 'add' | 'remove'; tag: string }
  | {
      kind: 'pierre'
      mission: 'reponse' | 'synthese' | 'autre'
      instruction: string
    }

export type CaseBulkProgress = { index: number; total: number }
type Kind = CaseBulkAction['kind']
type PierreMission = Extract<CaseBulkAction, { kind: 'pierre' }>['mission']

const TAG_OPS = [
  ['add', 'Ajouter'],
  ['remove', 'Retirer']
] as const
const MISSIONS = [
  ['reponse', 'Réponse possible'],
  ['synthese', 'Synthèse'],
  ['autre', 'Autre']
] as const

export function CaseBulkActionDialog(p: {
  open: boolean
  initialKind?: Kind
  countLabel: string
  description: string
  phaseChoiceLabel: string
  phaseFieldLabel: string
  phasePlaceholder: string
  phases: readonly { id: string; label: string }[]
  tags: readonly string[]
  progress: CaseBulkProgress | null
  progressLabel: (progress: CaseBulkProgress) => string
  pierreHint: string
  onClose: () => void
  onStop: () => void
  onSubmit: (action: CaseBulkAction) => Promise<void>
}) {
  const formId = useId()
  const hasPhases = p.phases.length > 0
  function resolveKind(req: Kind): Kind {
    return req === 'phase' && !hasPhases ? 'tag' : req
  }
  const [form, setForm] = useState({
    kind: resolveKind(p.initialKind ?? 'phase'),
    phase: '',
    tagOp: 'add' as 'add' | 'remove',
    tag: '',
    mission: 'reponse' as PierreMission,
    instruction: ''
  })
  const [seenOpen, setSeenOpen] = useState(p.open)
  if (p.open !== seenOpen) {
    setSeenOpen(p.open)
    if (p.open) setForm((f) => ({ ...f, kind: resolveKind(p.initialKind ?? 'phase') }))
  }
  const kind = resolveKind(form.kind)
  const running = p.progress != null
  function set<K extends keyof typeof form>(key: K, val: (typeof form)[K]) {
    return setForm((f) => ({ ...f, [key]: val }))
  }

  const action: CaseBulkAction | null =
    kind === 'phase'
      ? form.phase
        ? { kind: 'phase', phase: form.phase }
        : null
      : kind === 'tag'
        ? form.tag
          ? { kind: 'tag', operation: form.tagOp, tag: form.tag }
          : null
        : form.mission === 'autre' && !form.instruction.trim()
          ? null
          : {
              kind: 'pierre',
              mission: form.mission,
              instruction: form.instruction
            }

  function radio<K extends 'kind' | 'tagOp' | 'mission'>(
    suffix: string,
    label: string,
    key: K,
    value: (typeof form)[K],
    options: readonly (readonly [(typeof form)[K], string])[],
    description?: string
  ) {
    return (
      <Field>
        <FieldLabel id={`${formId}-${suffix}`}>{label}</FieldLabel>
        {description && <FieldDescription>{description}</FieldDescription>}
        <RadioGroup
          value={value}
          aria-labelledby={`${formId}-${suffix}`}
          disabled={running}
          onValueChange={(next: unknown) => {
            const hit = options.find(([v]) => v === next)
            if (hit) set(key, hit[0])
          }}
        >
          {options.map(([v, text]) => (
            <div key={v} className="flex items-center gap-2">
              <RadioGroupItem id={`${formId}-${suffix}-${v}`} value={v} />
              <FieldLabel htmlFor={`${formId}-${suffix}-${v}`}>{text}</FieldLabel>
            </div>
          ))}
        </RadioGroup>
      </Field>
    )
  }

  function select(
    suffix: string,
    label: string,
    placeholder: string,
    key: 'phase' | 'tag',
    items: readonly { value: string; label: string }[]
  ) {
    return (
      <Field>
        <FieldLabel htmlFor={`${formId}-${suffix}`}>{label}</FieldLabel>
        <Select
          items={items}
          value={form[key]}
          disabled={running}
          onValueChange={(v) => set(key, v ?? '')}
        >
          <SelectTrigger id={`${formId}-${suffix}`} className="w-full">
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            <SelectItems items={items} />
          </SelectContent>
        </Select>
      </Field>
    )
  }

  const kindOptions: readonly (readonly [Kind, string])[] = [
    ...(hasPhases ? ([['phase', p.phaseChoiceLabel]] as const) : []),
    ['tag', 'Changer un tag'],
    ['pierre', 'Demander pour chaque dossier']
  ]

  return (
    <Dialog open={p.open} onOpenChange={(next) => !next && !running && p.onClose()}>
      <DialogContent
        viewport="form"
        className="overflow-y-auto sm:max-w-2xl"
        showCloseButton={!running}
        aria-busy={running}
      >
        <DialogHeader>
          <DialogTitle>Agir sur {p.countLabel}</DialogTitle>
          <DialogDescription>{p.description}</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          {radio('kind', 'Action', 'kind', kind, kindOptions)}
          {kind === 'phase' &&
            select(
              'phase-value',
              p.phaseFieldLabel,
              p.phasePlaceholder,
              'phase',
              p.phases.map((e) => ({ value: e.id, label: e.label }))
            )}
          {kind === 'tag' && (
            <>
              {radio('tag-operation', 'Opération', 'tagOp', form.tagOp, TAG_OPS)}
              {select(
                'tag-value',
                'Tag',
                'Choisir un tag',
                'tag',
                p.tags.map((e) => ({ value: e, label: e }))
              )}
            </>
          )}
          {kind === 'pierre' && (
            <>
              {radio('mission', 'Mission', 'mission', form.mission, MISSIONS, p.pierreHint)}
              {form.mission === 'autre' && (
                <Field>
                  <FieldLabel htmlFor={`${formId}-instruction`}>Prompt système</FieldLabel>
                  <Textarea
                    id={`${formId}-instruction`}
                    value={form.instruction}
                    disabled={running}
                    placeholder="Décrivez ce que Pierre doit produire pour chaque élément"
                    onChange={(e) => set('instruction', e.target.value)}
                  />
                </Field>
              )}
            </>
          )}
          {p.progress && (
            <p className="text-muted-foreground text-sm tabular-nums" aria-live="polite">
              {p.progressLabel(p.progress)}
            </p>
          )}
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={running ? p.onStop : p.onClose}>
            {running ? 'Arrêter' : 'Annuler'}
          </Button>
          <Button
            type="button"
            disabled={running || !action}
            onClick={() => action && !running && void p.onSubmit(action)}
          >
            {running && <Spinner data-icon="inline-start" />}
            {kind === 'pierre' ? 'Demander' : 'Appliquer'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
