import type { OrgUser } from '@pierre/shared/users'
import { useState } from 'react'

import { CollaboratorPopoverPicker } from '@/shared/components/collaborator-popover-picker'
import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import { InspectorNoteSubmitBlock } from '@/shared/components/inspector/inspector-note-form'
import { useOrgUsers } from '@/shared/hooks/use-org-users'

export function ReferentAssignmentForm(p: {
  url?: string
  comment: string
  onCommentChange: (comment: string) => void
  onCancel: () => void
  onSave: (user: OrgUser) => void
  saving?: boolean
}) {
  const { users, loading } = useOrgUsers(p.url)
  const [selected, setSelected] = useState<OrgUser | null>(null)
  return (
    <>
      <InspectorComposeField label="Référent">
        <CollaboratorPopoverPicker
          value={selected}
          users={users}
          loading={loading}
          disabled={p.saving}
          aria-label="Référent"
          onChange={setSelected}
        />
      </InspectorComposeField>
      <InspectorNoteSubmitBlock
        value={p.comment}
        onChange={p.onCommentChange}
        placeholder="Contexte sur cette affectation… Tapez @ pour mentionner un collègue"
        onCancel={p.onCancel}
        onSave={() => selected && p.onSave(selected)}
        canSave={Boolean(selected)}
        saveLabel="Affecter"
        saving={p.saving}
      />
    </>
  )
}
