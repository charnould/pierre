import type { Activity, InboundMessageActivity } from '@pierre/shared/activities'
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  type LucideIcon,
  ShieldAlert,
  TriangleAlert
} from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/shared/components/ui/button'
import { formatFrenchDate } from '@/shared/lib/format-fr'

import {
  stopProp,
  TimelineAttachmentTile,
  TimelineEnvelope,
  TimelineEnvelopeHead,
  TimelineInk,
  TimelineProse,
  TimelineSection,
  type TimelineTone,
  TimelineVerdictBanner
} from './timeline-envelope'

type AttestationRow = Extract<Activity, { type: 'attestation_assurance' }>
type ControlItem = AttestationRow['details']['controles'][number]
type Status = 'pass' | 'warn' | 'fail'

const STATUS: Record<Status, readonly [LucideIcon, TimelineTone, ('amber' | 'crimson')?]> = {
  pass: [CircleCheck, 'emerald'],
  warn: [TriangleAlert, 'amber', 'amber'],
  fail: [CircleAlert, 'crimson', 'crimson']
}

const FIXED_VERDICT: Partial<Record<AttestationRow['status'], readonly [TimelineTone, string]>> = {
  valide: ['emerald', 'Attestation validée'],
  rejete: ['crimson', 'Attestation rejetée'],
  rouvert: ['cobalt', 'Arbitrage rouvert']
}

const DIFF_SPECS = [
  ['titulaire', 'Titulaire', /titulaire|assure|nom/i, 'Absent'],
  ['adresse', 'Logement', /adresse|logement|risque_adresse/i, 'Absente'],
  ['periode', 'Couverture', /periode|couverture|validite|expire|echeance/i, 'Absente']
] as const

function frDate(iso: string | null | undefined) {
  return formatFrenchDate(iso) || '—'
}
function norm(s: string | null | undefined) {
  return s
    ? s
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
    : ''
}

function resolveVerdict(status: AttestationRow['status'], controles: readonly ControlItem[]) {
  const segments: TimelineTone[] = controles.map((c) => STATUS[c.statut][1])
  const fails = controles.filter((c) => c.statut === 'fail').length
  const warns = controles.filter((c) => c.statut === 'warn').length
  const [tone, label]: readonly [TimelineTone, string] =
    FIXED_VERDICT[status] ??
    (fails > 0
      ? ['crimson', `Non conforme · ${fails} ${fails === 1 ? 'anomalie' : 'anomalies'}`]
      : warns > 0
        ? ['amber', `À vérifier · ${warns} ${warns === 1 ? 'point' : 'points'}`]
        : [
            'emerald',
            controles.length > 0
              ? `Conforme · ${controles.length}/${controles.length} contrôles`
              : 'Conforme'
          ])
  return { tone, label, segments }
}

function ControlList(p: {
  items: ReadonlyArray<readonly [string, LucideIcon, TimelineTone, string]>
  voice?: 'data' | 'code'
  ink?: 'primary' | 'meta'
  className?: string
}) {
  return (
    <ul className={p.className ?? 'm-0 flex list-none flex-col gap-1 p-0'}>
      {p.items.map(([key, Icon, tone, text]) => (
        <li key={key} className="flex min-w-0 items-start gap-2">
          <Icon data-timeline-accent={tone} className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <TimelineInk
            voice={p.voice ?? 'data'}
            ink={p.ink ?? 'meta'}
            className={
              p.voice === 'code' ? 'min-w-0 flex-1 break-words' : 'min-w-0 flex-1 text-pretty'
            }
          >
            {text}
          </TimelineInk>
        </li>
      ))}
    </ul>
  )
}

export function TimelineAttestationEnvelope(p: {
  row: AttestationRow
  onOpenDocument?: (documentId: string) => void
  weldedInbound?: InboundMessageActivity | null
  preview?: boolean
}) {
  const { row, onOpenDocument, weldedInbound, preview = false } = p
  const [showPassed, setShowPassed] = useState(false)
  const {
    id_document: documentId,
    assureur,
    couverture_debut_le: coverageStart,
    couverture_fin_le: coverageEnd,
    confiance,
    controles
  } = row.details
  const { attendu, lu, signaux = [], motif: analysisMotif } = row.attestation ?? {}
  const motif = row.content?.trim() || analysisMotif?.trim() || null
  const verdict = resolveVerdict(row.status, controles)
  const readPeriod =
    [coverageStart, coverageEnd].filter(Boolean).map(frDate).join(' → ') || lu?.periode || null

  const matched = new Set<string>()
  const vals = {
    titulaire: [lu?.titulaire, attendu?.titulaire, true] as const,
    adresse: [lu?.adresse, attendu?.adresse, true] as const,
    periode: [readPeriod, attendu?.echeance, false] as const
  }
  const diffRows =
    attendu || lu
      ? DIFF_SPECS.flatMap(([key, label, re, absent]) => {
          const [read, exp, cmp] = vals[key]
          if (!exp && !read) return []
          const ctrl = controles.find((c) => re.test(`${c.cle} ${c.libelle}`))
          if (ctrl) matched.add(ctrl.cle)
          const same = Boolean(norm(exp) && norm(exp) === norm(read))
          const status: Status = ctrl?.statut ?? (cmp ? (same ? 'pass' : 'fail') : 'pass')
          const expected = exp ? (key === 'periode' ? `Échéance ${frDate(exp)}` : exp) : '—'
          return [{ key, label, read: read ?? absent, expected, status }]
        })
      : []

  const failingExtras = controles.filter((c) => !matched.has(c.cle) && c.statut !== 'pass')
  const passing = controles.filter((c) => c.statut === 'pass')
  const normLabels = controles.map((c) => norm(c.libelle))
  const uniqueSignals = signaux.filter((s) => {
    const n = norm(s)
    return Boolean(n) && !normLabels.some((l) => l.includes(n) || n.includes(l))
  })
  const previewSub = [
    readPeriod,
    !readPeriod && attendu?.echeance ? `Échéance ${frDate(attendu.echeance)}` : null,
    motif
  ]
    .filter(Boolean)
    .join(' · ')
  const Chevron = showPassed ? ChevronDown : ChevronRight
  function pdfTile(meta: string) {
    return documentId && onOpenDocument ? (
      <TimelineAttachmentTile
        label={assureur ? `Attestation ${assureur}.pdf` : 'Attestation d’assurance.pdf'}
        meta={meta}
        onOpen={() => onOpenDocument(documentId)}
      />
    ) : null
  }

  return (
    <TimelineEnvelope surface="paper" dataSlot="timeline-attestation">
      {!preview && weldedInbound && (
        <TimelineSection className="flex flex-col gap-2 py-2.5">
          {weldedInbound.subject && (
            <div className="flex min-w-0 items-center justify-between gap-2">
              <TimelineInk voice="title" className="truncate">
                {weldedInbound.subject}
              </TimelineInk>
              <TimelineInk ink="whisper" className="shrink-0 text-xs leading-4">
                Courriel locataire
              </TimelineInk>
            </div>
          )}
          {weldedInbound.content && <TimelineProse text={weldedInbound.content} expandable />}
          {pdfTile('Pièce jointe transmise')}
        </TimelineSection>
      )}

      <div data-timeline-divider={!preview && weldedInbound ? 'dashed' : undefined}>
        <TimelineVerdictBanner
          tone={verdict.tone}
          label={verdict.label}
          segments={verdict.segments}
          meta={
            !preview && confiance !== undefined
              ? `Confiance PÉPIN · ${Math.round(confiance * 100)} %`
              : undefined
          }
        />
      </div>

      <TimelineEnvelopeHead
        title={assureur ?? lu?.assureur ?? row.subject ?? 'Attestation d’assurance'}
        code={lu?.police ? `Police ${lu.police}` : null}
        subtitle={
          preview
            ? previewSub || undefined
            : !diffRows.some((r) => r.key === 'periode') && readPeriod
              ? readPeriod
              : undefined
        }
      />

      {!preview && (
        <>
          {diffRows.length > 0 && (
            <TimelineSection divider className="flex flex-col gap-2">
              <div data-timeline-diff="">
                <TimelineInk voice="kicker">Critère</TimelineInk>
                <TimelineInk voice="kicker">Lu (PÉPIN)</TimelineInk>
                <TimelineInk voice="kicker">Attendu (ERP)</TimelineInk>
                {diffRows.map((item) => {
                  const [Icon, tone, chip] = STATUS[item.status]
                  return (
                    <div key={item.key} className="contents">
                      <TimelineInk voice="data" ink="meta" className="flex items-center gap-1.5">
                        <Icon
                          data-timeline-accent={tone}
                          className="size-3.5 shrink-0"
                          aria-hidden
                        />
                        <span>{item.label}</span>
                      </TimelineInk>
                      <span className="min-w-0">
                        <span
                          data-timeline-voice="data"
                          data-timeline-ink={item.status === 'pass' ? 'primary' : undefined}
                          data-timeline-diff-chip={chip}
                          className="inline-block max-w-full font-medium break-words"
                        >
                          {item.read}
                        </span>
                      </span>
                      <TimelineInk voice="data" ink="meta" className="min-w-0 break-words">
                        {item.expected}
                      </TimelineInk>
                    </div>
                  )
                })}
              </div>
            </TimelineSection>
          )}

          {(failingExtras.length > 0 || uniqueSignals.length > 0 || motif) && (
            <TimelineSection divider className="flex flex-col gap-2.5">
              {failingExtras.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <TimelineInk voice="kicker">Points bloquants</TimelineInk>
                  <ControlList
                    ink="primary"
                    className="m-0 flex list-none flex-col gap-1.5 p-0"
                    items={failingExtras.map((c) => [
                      c.cle,
                      STATUS[c.statut][0],
                      STATUS[c.statut][1],
                      c.libelle
                    ])}
                  />
                </div>
              )}
              {uniqueSignals.length > 0 && (
                <ControlList
                  voice="code"
                  items={uniqueSignals.map((s) => [s, ShieldAlert, 'crimson', s])}
                />
              )}
              {motif &&
                (row.details.source === 'humain' ? (
                  <TimelineProse text={motif} expandable />
                ) : (
                  <p
                    data-timeline-voice="data"
                    data-timeline-ink="meta"
                    className="m-0 text-pretty"
                  >
                    {motif}
                  </p>
                ))}
            </TimelineSection>
          )}

          {controles.some((c) => c.statut !== 'pass') && passing.length > 0 && (
            <div data-timeline-divider="" className="px-4 py-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="w-fit"
                aria-expanded={showPassed}
                onClick={stopProp(() => setShowPassed((o) => !o))}
              >
                <Chevron data-icon="inline-start" aria-hidden />
                {`${passing.length} ${passing.length === 1 ? 'contrôle conforme' : 'contrôles conformes'}`}
              </Button>
              {showPassed && (
                <ControlList
                  className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0"
                  items={passing.map((c) => [c.cle, CircleCheck, 'emerald', c.libelle])}
                />
              )}
            </div>
          )}

          {!weldedInbound && documentId && onOpenDocument && (
            <div data-timeline-footer="" className="px-4 py-2.5">
              {pdfTile('Document analysé')}
            </div>
          )}
        </>
      )}
    </TimelineEnvelope>
  )
}
