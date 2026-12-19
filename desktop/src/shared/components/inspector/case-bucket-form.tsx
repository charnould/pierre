import { useId, useMemo } from 'react'

import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import { InspectorComposeFooter } from '@/shared/components/inspector/inspector-compose-shell'
import { MentionTextarea } from '@/shared/components/inspector/mention-textarea'
import { SelectItems } from '@/shared/components/select-items'
import { Button } from '@/shared/components/ui/button'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import type { CaseBucketOption } from '@/shared/lib/activities/case-workflow-config'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'

import { CaseBucketBadge } from './case-bucket-badge'

export function CaseBucketSelect({
  id,
  value,
  onValueChange,
  options,
  columnValues,
  disabled = false,
  size = 'default',
  className = 'w-full min-w-0',
  placeholder = 'Sélectionner',
  ariaLabel
}: {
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
  const items = useMemo(
    () => [
      { label: <span className="text-muted-foreground">{placeholder}</span>, value: null },
      ...options.map((option) => ({
        label: <CaseBucketBadge bucket={option} columnValues={columnValues} />,
        value: option.id
      }))
    ],
    [columnValues, options, placeholder]
  )
  return (
    <Select items={items} value={value} disabled={disabled} onValueChange={onValueChange}>
      <SelectTrigger id={id} size={size} className={className} aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start">
        <SelectItems items={items} />
      </SelectContent>
    </Select>
  )
}

export function CaseBucketForm({
  bucket,
  options,
  onBucketChange,
  comment,
  onCommentChange,
  columnValues,
  onCancel,
  onSave,
  canSave,
  saving = false,
  label = 'Panier'
}: {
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
  const commentId = useId()

  return (
    <>
      <InspectorComposeField htmlFor={bucketId} label={label}>
        <CaseBucketSelect
          id={bucketId}
          value={bucket}
          options={options}
          columnValues={columnValues}
          disabled={saving}
          size="sm"
          onValueChange={onBucketChange}
        />
      </InspectorComposeField>
      <InspectorComposeField htmlFor={commentId} label="Note (optionnel)">
        <MentionTextarea
          id={commentId}
          value={comment}
          onChange={onCommentChange}
          placeholder={`Contexte sur ce changement de ${label.toLowerCase()}… Tapez @ pour mentionner un collègue`}
          disabled={saving}
        />
      </InspectorComposeField>
      <InspectorComposeFooter onCancel={onCancel} pending={saving}>
        <Button type="button" size="sm" disabled={!canSave || saving} onClick={onSave}>
          Enregistrer
        </Button>
      </InspectorComposeFooter>
    </>
  )
}
