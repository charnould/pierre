import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ShieldAlert,
  TriangleAlert
} from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/shared/components/ui/button'
import type { Activity, InboundMessageActivity } from '@/shared/types/activities'

import {
  TimelineAttachmentTile,
  TimelineEnvelope,
  TimelineEnvelopeHead,
  TimelineProse,
  TimelineSection,
  type TimelineTone,
  TimelineVerdictBanner
} from './timeline-envelope'

function formatFrenchDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso
}

function normalizeCompare(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function isSameText(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeCompare(a)
  const nb = normalizeCompare(b)
  return Boolean(na && nb && na === nb)
}

type DiffRow = {
  key: string
  label: string
  read: string
  expected: string
  status: 'pass' | 'warn' | 'fail'
}

type ControlItem = Extract<
  Activity,
  { type: 'attestation_assurance' }
>['details']['controles'][number]

function findControl(
  controles: readonly ControlItem[],
  patterns: readonly string[]
): ControlItem | undefined {
  return controles.find((ctrl) => {
    const key = ctrl.cle.toLowerCase()
    const label = ctrl.libelle.toLowerCase()
    return patterns.some((p) => key.includes(p) || label.includes(p))
  })
}

function resolveVerdict(
  status: Extract<Activity, { type: 'attestation_assurance' }>['status'],
  controles: readonly ControlItem[]
): { tone: TimelineTone; label: string; segments: TimelineTone[] } {
  const fails = controles.filter((c) => c.statut === 'fail').length
  const warns = controles.filter((c) => c.statut === 'warn').length
  const segments: TimelineTone[] = controles.map((c) =>
    c.statut === 'fail' ? 'crimson' : c.statut === 'warn' ? 'amber' : 'emerald'
  )

  if (status === 'valide') {
    return { tone: 'emerald', label: 'Attestation validée', segments }
  }
  if (status === 'rejete') {
    return { tone: 'crimson', label: 'Attestation rejetée', segments }
  }
  if (status === 'rouvert') {
    return { tone: 'cobalt', label: 'Arbitrage rouvert', segments }
  }
  if (fails > 0) {
    return {
      tone: 'crimson',
      label: `Non conforme · ${fails} ${fails === 1 ? 'anomalie' : 'anomalies'}`,
      segments
    }
  }
  if (warns > 0) {
    return {
      tone: 'amber',
      label: `À vérifier · ${warns} ${warns === 1 ? 'point' : 'points'}`,
      segments
    }
  }
  return {
    tone: 'emerald',
    label:
      controles.length > 0
        ? `Conforme · ${controles.length}/${controles.length} contrôles`
        : 'Conforme',
    segments
  }
}

export function TimelineAttestationEnvelope({
  row,
  onOpenDocument,
  weldedInbound,
  preview = false
}: {
  row: Extract<Activity, { type: 'attestation_assurance' }>
  onOpenDocument?: (pieceId: string) => void
  weldedInbound?: InboundMessageActivity | null
  preview?: boolean
}) {
  const [showPassed, setShowPassed] = useState(false)

  const { piece_id, assureur, couverture_debut_le, couverture_fin_le, confiance, controles } =
    row.details
  const analysis = row.attestation ?? null
  const attendu = analysis?.attendu
  const lu = analysis?.lu
  const signaux = analysis?.signaux ?? []
  const motif = row.content?.trim() || analysis?.motif?.trim() || null

  const verdict = resolveVerdict(row.status, controles)
  const insurerName = assureur ?? lu?.assureur ?? row.subject ?? 'Attestation d’assurance'
  const policeLabel = lu?.police ? `Police ${lu.police}` : null

  const periodFromDetails =
    couverture_debut_le || couverture_fin_le
      ? [
          couverture_debut_le ? formatFrenchDate(couverture_debut_le) : null,
          couverture_fin_le ? formatFrenchDate(couverture_fin_le) : null
        ]
          .filter(Boolean)
          .join(' → ')
      : null
  const readPeriod = periodFromDetails ?? lu?.periode ?? null

  // Map diff rows directly to matching controls to eliminate redundant repetition
  const matchedControlKeys = new Set<string>()
  const diffRows: DiffRow[] = []

  if (attendu || lu) {
    const titulaireCtrl = findControl(controles, ['titulaire', 'assure', 'nom'])
    if (attendu?.titulaire || lu?.titulaire) {
      if (titulaireCtrl) matchedControlKeys.add(titulaireCtrl.cle)
      const status: DiffRow['status'] =
        titulaireCtrl?.statut ?? (isSameText(attendu?.titulaire, lu?.titulaire) ? 'pass' : 'fail')
      diffRows.push({
        key: 'titulaire',
        label: 'Titulaire',
        read: lu?.titulaire ?? 'Absent',
        expected: attendu?.titulaire ?? '—',
        status
      })
    }

    const adresseCtrl = findControl(controles, ['adresse', 'logement', 'risque_adresse'])
    if (attendu?.adresse || lu?.adresse) {
      if (adresseCtrl) matchedControlKeys.add(adresseCtrl.cle)
      const status: DiffRow['status'] =
        adresseCtrl?.statut ?? (isSameText(attendu?.adresse, lu?.adresse) ? 'pass' : 'fail')
      diffRows.push({
        key: 'adresse',
        label: 'Logement',
        read: lu?.adresse ?? 'Absente',
        expected: attendu?.adresse ?? '—',
        status
      })
    }

    const periodeCtrl = findControl(controles, [
      'periode',
      'couverture',
      'validite',
      'expire',
      'echeance'
    ])
    if (attendu?.echeance || readPeriod) {
      if (periodeCtrl) matchedControlKeys.add(periodeCtrl.cle)
      const status: DiffRow['status'] = periodeCtrl?.statut ?? 'pass'
      diffRows.push({
        key: 'periode',
        label: 'Couverture',
        read: readPeriod ?? 'Absente',
        expected: attendu?.echeance ? `Échéance ${formatFrenchDate(attendu.echeance)}` : '—',
        status
      })
    }
  }

  // Remaining controls not already absorbed into the 3 diff rows
  const extraControls = controles.filter((c) => !matchedControlKeys.has(c.cle))
  const failingOrWarningExtras = extraControls.filter((c) => c.statut !== 'pass')
  const passingControls = controles.filter((c) => c.statut === 'pass')
  const hasAnomalies = controles.some((c) => c.statut !== 'pass')

  // Deduplicate alert signals that merely paraphrase an already-displayed control label
  const normalizedControlLabels = controles.map((c) => normalizeCompare(c.libelle))
  const uniqueSignals = signaux.filter((signal) => {
    const norm = normalizeCompare(signal)
    if (!norm) return false
    return !normalizedControlLabels.some((ctrl) => ctrl.includes(norm) || norm.includes(ctrl))
  })

  const confidenceLabel =
    confiance !== undefined ? `Confiance PÉPIN · ${Math.round(confiance * 100)} %` : null

  if (preview) {
    const summaryParts = [
      readPeriod,
      !readPeriod && attendu?.echeance ? `Échéance ${formatFrenchDate(attendu.echeance)}` : null,
      motif
    ].filter(Boolean)

    return (
      <TimelineEnvelope surface="paper" dataSlot="timeline-attestation">
        <TimelineVerdictBanner
          tone={verdict.tone}
          label={verdict.label}
          segments={verdict.segments}
        />
        <TimelineEnvelopeHead
          title={insurerName}
          code={policeLabel}
          subtitle={summaryParts.length > 0 ? summaryParts.join(' · ') : undefined}
        />
      </TimelineEnvelope>
    )
  }

  return (
    <TimelineEnvelope surface="paper" dataSlot="timeline-attestation">
      {weldedInbound ? (
        <TimelineSection className="flex flex-col gap-2 py-2.5">
          {weldedInbound.subject ? (
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span data-timeline-voice="title" className="truncate">
                {weldedInbound.subject}
              </span>
              <span data-timeline-ink="whisper" className="shrink-0 text-xs leading-4">
                Courriel locataire
              </span>
            </div>
          ) : null}
          {weldedInbound.content ? <TimelineProse text={weldedInbound.content} expandable /> : null}
          {piece_id && onOpenDocument ? (
            <TimelineAttachmentTile
              label={`${piece_id}.pdf`}
              meta="Pièce jointe transmise"
              actionLabel="Ouvrir le PDF"
              onOpen={() => onOpenDocument(piece_id)}
            />
          ) : null}
        </TimelineSection>
      ) : null}

      <div data-timeline-divider={weldedInbound ? 'dashed' : undefined}>
        <TimelineVerdictBanner
          tone={verdict.tone}
          label={verdict.label}
          segments={verdict.segments}
          meta={confidenceLabel}
        />
      </div>

      <TimelineEnvelopeHead
        title={insurerName}
        code={policeLabel}
        subtitle={!diffRows.some((r) => r.key === 'periode') && readPeriod ? readPeriod : undefined}
      />

      {diffRows.length > 0 ? (
        <TimelineSection divider className="flex flex-col gap-2">
          <div data-timeline-diff="">
            <span data-timeline-voice="kicker">Critère</span>
            <span data-timeline-voice="kicker">Lu (PÉPIN)</span>
            <span data-timeline-voice="kicker">Attendu (ERP)</span>

            {diffRows.map((item) => {
              const Icon =
                item.status === 'pass'
                  ? CircleCheck
                  : item.status === 'warn'
                    ? TriangleAlert
                    : CircleAlert
              const accent: TimelineTone =
                item.status === 'pass' ? 'emerald' : item.status === 'warn' ? 'amber' : 'crimson'
              return (
                <div key={item.key} className="contents">
                  <span
                    data-timeline-voice="data"
                    data-timeline-ink="meta"
                    className="flex items-center gap-1.5"
                  >
                    <Icon data-timeline-accent={accent} className="size-3.5 shrink-0" aria-hidden />
                    <span>{item.label}</span>
                  </span>
                  <span className="min-w-0">
                    <span
                      data-timeline-voice="data"
                      data-timeline-ink={item.status === 'pass' ? 'primary' : undefined}
                      data-timeline-diff-chip={
                        item.status === 'fail'
                          ? 'crimson'
                          : item.status === 'warn'
                            ? 'amber'
                            : undefined
                      }
                      className="inline-block max-w-full font-medium break-words"
                    >
                      {item.read}
                    </span>
                  </span>
                  <span
                    data-timeline-voice="data"
                    data-timeline-ink="meta"
                    className="min-w-0 break-words"
                  >
                    {item.expected}
                  </span>
                </div>
              )
            })}
          </div>
        </TimelineSection>
      ) : null}

      {failingOrWarningExtras.length > 0 || uniqueSignals.length > 0 || motif ? (
        <TimelineSection divider className="flex flex-col gap-2.5">
          {failingOrWarningExtras.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <span data-timeline-voice="kicker">Points bloquants</span>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {failingOrWarningExtras.map((ctrl) => {
                  const Icon = ctrl.statut === 'warn' ? TriangleAlert : CircleAlert
                  const accent: TimelineTone = ctrl.statut === 'warn' ? 'amber' : 'crimson'
                  return (
                    <li key={ctrl.cle} className="flex min-w-0 items-start gap-2">
                      <Icon
                        data-timeline-accent={accent}
                        className="mt-0.5 size-3.5 shrink-0"
                        aria-hidden
                      />
                      <span
                        data-timeline-voice="data"
                        data-timeline-ink="primary"
                        className="min-w-0 flex-1 text-pretty"
                      >
                        {ctrl.libelle}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : null}

          {uniqueSignals.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {uniqueSignals.map((signal) => (
                <li key={signal} className="flex min-w-0 items-start gap-2">
                  <ShieldAlert
                    data-timeline-accent="crimson"
                    className="mt-0.5 size-3.5 shrink-0"
                    aria-hidden
                  />
                  <span
                    data-timeline-voice="code"
                    data-timeline-ink="meta"
                    className="min-w-0 flex-1 break-words"
                  >
                    {signal}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          {motif ? (
            row.details.source === 'humain' ? (
              <TimelineProse text={motif} expandable />
            ) : (
              <p data-timeline-voice="data" data-timeline-ink="meta" className="m-0 text-pretty">
                {motif}
              </p>
            )
          ) : null}
        </TimelineSection>
      ) : null}

      {hasAnomalies && passingControls.length > 0 ? (
        <div data-timeline-divider="" className="px-4 py-2">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="w-fit"
            aria-expanded={showPassed}
            onClick={(event) => {
              event.stopPropagation()
              setShowPassed((open) => !open)
            }}
          >
            {showPassed ? (
              <ChevronDown data-icon="inline-start" aria-hidden />
            ) : (
              <ChevronRight data-icon="inline-start" aria-hidden />
            )}
            {`${passingControls.length} ${passingControls.length === 1 ? 'contrôle conforme' : 'contrôles conformes'}`}
          </Button>
          {showPassed ? (
            <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0">
              {passingControls.map((ctrl) => (
                <li key={ctrl.cle} className="flex min-w-0 items-start gap-2">
                  <CircleCheck
                    data-timeline-accent="emerald"
                    className="mt-0.5 size-3.5 shrink-0"
                    aria-hidden
                  />
                  <span
                    data-timeline-voice="data"
                    data-timeline-ink="meta"
                    className="min-w-0 flex-1 text-pretty"
                  >
                    {ctrl.libelle}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {!weldedInbound && piece_id && onOpenDocument ? (
        <div data-timeline-footer="" className="px-4 py-2.5">
          <TimelineAttachmentTile
            label={`${piece_id}.pdf`}
            meta="Document analysé"
            actionLabel="Ouvrir le PDF"
            onOpen={() => onOpenDocument(piece_id)}
          />
        </div>
      ) : null}
    </TimelineEnvelope>
  )
}
