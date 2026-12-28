import { useId } from 'react'

import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import { InspectorNoteSubmitBlock } from '@/shared/components/inspector/inspector-note-form'
import { Checkbox } from '@/shared/components/ui/checkbox'
import { canonicalizeCaseTags } from '@/shared/lib/activities/case-workflow-config'

export function CaseTagsForm(p: {
  tags: string[]
  options: readonly string[]
  onTagsChange: (tags: string[]) => void
  comment: string
  onCommentChange: (comment: string) => void
  onCancel: () => void
  onSave: () => void
  canSave: boolean
  saving?: boolean
}) {
  const tagsId = useId()
  const selected = new Set(canonicalizeCaseTags(p.tags, p.options))
  return (
    <>
      <InspectorComposeField label="Tags">
        <div id={tagsId} className="flex flex-col gap-2">
          {p.options.map((label, i) => (
            <div key={label} className="flex items-center gap-2">
              <Checkbox
                id={`${tagsId}-${i}`}
                checked={selected.has(label)}
                disabled={p.saving}
                onCheckedChange={(checked) =>
                  p.onTagsChange(
                    canonicalizeCaseTags(
                      checked ? [...p.tags, label] : p.tags.filter((t) => t !== label),
                      p.options
                    )
                  )
                }
              />
              <label htmlFor={`${tagsId}-${i}`} className="min-w-0 text-sm leading-5 font-normal">
                {label}
              </label>
            </div>
          ))}
        </div>
      </InspectorComposeField>
      <InspectorNoteSubmitBlock
        value={p.comment}
        onChange={p.onCommentChange}
        placeholder="Contexte sur ces tags… Tapez @ pour mentionner un collègue"
        onCancel={p.onCancel}
        onSave={p.onSave}
        canSave={p.canSave}
        saving={p.saving}
      />
    </>
  )
}
