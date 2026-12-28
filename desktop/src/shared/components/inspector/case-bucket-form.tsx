import { useId } from 'react'

import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import { InspectorNoteSubmitBlock } from '@/shared/components/inspector/inspector-note-form'
import { SelectItems } from '@/shared/components/select-items'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import type { CaseBucketOption } from '@/shared/lib/activities/case-workflow-config'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'

import { CaseBucketBadge } from './case-bucket-badge'

export function CaseBucketSelect(p: {
  id?: string
  value: string | null
  onValueChange: (value: string | null) => void
  options: readonly CaseBucketOption[]
  columnValues?: ColumnValuesConfig
  disabled?: boolean
  size?: 'sm' | 'default'
  className?: string
  placeholder?: string
  ariaLabel?: string
}) {
  const items = [
    {
      label: <span className="text-muted-foreground">{p.placeholder ?? 'Sélectionner'}</span>,
      value: null
    },
    ...p.options.map((option) => ({
      label: <CaseBucketBadge bucket={option} columnValues={p.columnValues} />,
      value: option.id
    }))
  ]
  return (
    <Select items={items} value={p.value} disabled={p.disabled} onValueChange={p.onValueChange}>
      <SelectTrigger
        id={p.id}
        size={p.size ?? 'default'}
        className={p.className ?? 'w-full min-w-0'}
        aria-label={p.ariaLabel}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start">
        <SelectItems items={items} />
      </SelectContent>
    </Select>
  )
}

export function CaseBucketForm(p: {
  bucket: string | null
  options: readonly CaseBucketOption[]
  onBucketChange: (bucket: string | null) => void
  comment: string
  onCommentChange: (comment: string) => void
  columnValues?: ColumnValuesConfig
  onCancel: () => void
  onSave: () => void
  canSave: boolean
  saving?: boolean
  label?: string
}) {
  const bucketId = useId()
  const label = p.label ?? 'Panier'
  return (
    <>
      <InspectorComposeField htmlFor={bucketId} label={label}>
        <CaseBucketSelect
          id={bucketId}
          value={p.bucket}
          options={p.options}
          columnValues={p.columnValues}
          disabled={p.saving}
          size="sm"
          onValueChange={p.onBucketChange}
        />
      </InspectorComposeField>
      <InspectorNoteSubmitBlock
        value={p.comment}
        onChange={p.onCommentChange}
        placeholder={`Contexte sur ce changement de ${label.toLowerCase()}… Tapez @ pour mentionner un collègue`}
        onCancel={p.onCancel}
        onSave={p.onSave}
        canSave={p.canSave}
        saving={p.saving}
      />
    </>
  )
}
