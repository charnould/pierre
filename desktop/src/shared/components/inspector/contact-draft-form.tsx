import type { ModuleMessage } from '@pierre/shared/module-messages'
import { type RcsComposeValue } from '@pierre/shared/rcs-message'
import { type ReactNode, useId, useState } from 'react'

import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import { InspectorComposeFooter } from '@/shared/components/inspector/inspector-compose-shell'
import { InspectorRcsComposeFields } from '@/shared/components/inspector/inspector-rcs-compose-fields'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'

export type ContactDraftPayload =
  | { kind: 'email'; recipient: string; subject: string; body: string }
  | { kind: 'rcs'; rcs: RcsComposeValue }

export function ContactDraftForm({
  kind,
  initialRecipient,
  initialSubject = '',
  initialBody,
  initialRcs,
  showRecipient = true,
  recipientLabel = 'Destinataire',
  recipientPlaceholder = 'nom@exemple.fr',
  submitLabel = 'Envoyer',
  sending = false,
  headerSlot,
  onCancel,
  onSend
}: {
  kind: ModuleMessage['kind']
  initialRecipient: string
  initialSubject?: string
  initialBody: string
  initialRcs?: RcsComposeValue
  showRecipient?: boolean
  recipientLabel?: string
  recipientPlaceholder?: string
  submitLabel?: string
  sending?: boolean
  headerSlot?: ReactNode
  onCancel: () => void
  onSend: (payload: ContactDraftPayload) => void | Promise<void>
}) {
  const toId = useId()
  const subjectId = useId()
  const bodyId = useId()
  const [recipient, setRecipient] = useState(initialRecipient)
  const [subject, setSubject] = useState(initialSubject)
  const [body, setBody] = useState(initialBody)
  const [rcs, setRcs] = useState<RcsComposeValue>(
    initialRcs ?? {
      destinataire: initialRecipient,
      body: initialBody,
      sms_fallback: '',
      choices: []
    }
  )

  if (kind === 'rcs') {
    return (
      <div className="flex flex-col gap-3">
        {headerSlot}
        <InspectorRcsComposeFields
          value={rcs}
          onChange={setRcs}
          sending={sending}
          onCancel={onCancel}
          onSend={() => void onSend({ kind: 'rcs', rcs })}
        />
      </div>
    )
  }

  const canSend =
    (!showRecipient || recipient.trim().length > 0) &&
    subject.trim().length > 0 &&
    body.trim().length > 0

  return (
    <div className="flex flex-col gap-3">
      {headerSlot}
      {showRecipient ? (
        <InspectorComposeField htmlFor={toId} label={recipientLabel}>
          <Input
            id={toId}
            type="email"
            value={recipient}
            disabled={sending}
            placeholder={recipientPlaceholder}
            onChange={(e) => setRecipient(e.target.value)}
          />
        </InspectorComposeField>
      ) : null}
      <InspectorComposeField htmlFor={subjectId} label="Objet">
        <Input
          id={subjectId}
          value={subject}
          disabled={sending}
          onChange={(e) => setSubject(e.target.value)}
        />
      </InspectorComposeField>
      <InspectorComposeField htmlFor={bodyId} label="Message">
        <Textarea
          id={bodyId}
          value={body}
          disabled={sending}
          rows={6}
          className="min-h-32 resize-y"
          onChange={(e) => setBody(e.target.value)}
        />
      </InspectorComposeField>
      <InspectorComposeFooter onCancel={onCancel} pending={sending}>
        <Button
          type="button"
          size="sm"
          disabled={!canSend || sending}
          onClick={() =>
            void onSend({
              kind: 'email',
              recipient: recipient.trim(),
              subject: subject.trim(),
              body: body.trim()
            })
          }
        >
          {submitLabel}
        </Button>
      </InspectorComposeFooter>
    </div>
  )
}
