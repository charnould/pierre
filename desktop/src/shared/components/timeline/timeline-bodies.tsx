import { ArrowRight } from 'lucide-react'

import { Badge } from '@/shared/components/ui/badge'

export type DisplayableValue = null | undefined | string | string[] | number | boolean

export function formatActivityValue(value: DisplayableValue): string {
  if (value == null) return '—'
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return value || '—'
  if (value.length === 0) return 'Aucun'
  return value.join(', ')
}

export function TimelineDeltaInline({
  before,
  after
}: {
  before: DisplayableValue
  after: DisplayableValue
}) {
  return (
    <span data-timeline-voice="data" className="inline-flex flex-wrap items-center gap-1.5">
      <span data-timeline-ink="whisper">{formatActivityValue(before)}</span>
      <ArrowRight className="size-3 shrink-0" data-timeline-ink="whisper" aria-hidden />
      <span data-timeline-ink="primary" className="font-medium">
        {formatActivityValue(after)}
      </span>
    </span>
  )
}

export function TimelineChips({ values }: { values: string[] }) {
  if (values.length === 0) {
    return (
      <span data-timeline-ink="whisper" className="text-xs leading-4">
        Aucun tag
      </span>
    )
  }
  return (
    <span className="inline-flex flex-wrap gap-1">
      {values.map((value) => (
        <Badge key={value} variant="secondary">
          {value}
        </Badge>
      ))}
    </span>
  )
}
