import { ArrowRight } from 'lucide-react'

import { Badge } from '@/shared/components/ui/badge'

export type DisplayableValue = null | undefined | string | string[] | number | boolean

export function formatActivityValue(value: DisplayableValue): string {
  if (value == null) return '—'
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return value || '—'
  return value.length === 0 ? 'Aucun' : value.join(', ')
}

export function TimelineDeltaInline(p: { before: DisplayableValue; after: DisplayableValue }) {
  return (
    <span data-timeline-voice="data" className="inline-flex flex-wrap items-center gap-1.5">
      <span data-timeline-ink="whisper">{formatActivityValue(p.before)}</span>
      <ArrowRight className="size-3 shrink-0" data-timeline-ink="whisper" aria-hidden />
      <span data-timeline-ink="primary" className="font-medium">
        {formatActivityValue(p.after)}
      </span>
    </span>
  )
}

export function TimelineChips({ values }: { values: string[] }) {
  return values.length === 0 ? (
    <span data-timeline-ink="whisper" className="text-xs leading-4">
      Aucun tag
    </span>
  ) : (
    <span className="inline-flex flex-wrap gap-1">
      {values.map((v) => (
        <Badge key={v} variant="secondary">
          {v}
        </Badge>
      ))}
    </span>
  )
}
