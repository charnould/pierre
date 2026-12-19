import type { InsuranceCaseDetail } from '@pierre/shared/insurance'
import type { InsuranceMessage } from '@pierre/shared/module-messages'
import {
  emptyRcsCompose,
  rcsComposePayload,
  type RcsComposeValue
} from '@pierre/shared/rcs-message'
import { useId, useState } from 'react'

import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import { InspectorComposeFooter } from '@/shared/components/inspector/inspector-compose-shell'
import { InspectorRcsComposeFields } from '@/shared/components/inspector/inspector-rcs-compose-fields'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'
import { resolveInsuranceEmail, resolveInsuranceRcs } from '@/shared/lib/module-messages'

export type InsuranceContactSendRequest =
  | {
      channel: 'email'
      action: string
      recipient: string
      subject: string
      body: string
    }
  | {
      channel: 'rcs'
      action: string
      recipient: string
      body: string
      sms_fallback: string
      choices: RcsComposeValue['choices']
    }

type InsuranceContactDraftProps = {
  template: InsuranceMessage
  caseDetail: InsuranceCaseDetail
  orgName?: string
  sending: boolean
  onCancel: () => void
  onSend: (request: InsuranceContactSendRequest) => void
}

export function InsuranceContactDraft({
  template,
  caseDetail,
  orgName,
  sending,
  onCancel,
  onSend
}: InsuranceContactDraftProps) {
  const recipientFieldId = useId()
  const subjectFieldId = useId()
  const messageFieldId = useId()
  const motif = caseDetail.attestation?.technique?.motif ?? undefined

  const initialEmail =
    template.kind === 'email'
      ? resolveInsuranceEmail(template, caseDetail, { orgName, motif })
      : null
  const initialRcs =
    template.kind === 'rcs' ? resolveInsuranceRcs(template, caseDetail, { orgName, motif }) : null

  const [emailTo, setEmailTo] = useState(initialEmail?.toAddress ?? '')
  const [emailSubject, setEmailSubject] = useState(initialEmail?.subject ?? '')
  const [emailBody, setEmailBody] = useState(initialEmail?.body ?? '')
  const [rcsCompose, setRcsCompose] = useState<RcsComposeValue>(() =>
    initialRcs
      ? {
          destinataire: initialRcs.phone,
          body: initialRcs.body,
          sms_fallback: initialRcs.sms_fallback,
          choices: initialRcs.choices
        }
      : emptyRcsCompose()
  )

  if (template.kind === 'rcs') {
    return (
      <InspectorRcsComposeFields
        value={rcsCompose}
        onChange={setRcsCompose}
        onCancel={onCancel}
        sending={sending}
        onSend={() => {
          const payload = rcsComposePayload(rcsCompose)
          if (!payload) return
          onSend({
            channel: 'rcs',
            action: template.action,
            recipient: payload.destinataire,
            body: payload.contenu.body,
            sms_fallback: payload.contenu.sms_fallback ?? payload.contenu.body,
            choices: payload.contenu.choices ?? []
          })
        }}
      />
    )
  }

  return (
    <>
      <InspectorComposeField htmlFor={recipientFieldId} label="Destinataire">
        <Input
          id={recipientFieldId}
          type="email"
          value={emailTo}
          disabled={sending}
          placeholder="locataire@exemple.fr"
          onChange={(event) => setEmailTo(event.target.value)}
        />
      </InspectorComposeField>
      <InspectorComposeField htmlFor={subjectFieldId} label="Objet">
        <Input
          id={subjectFieldId}
          value={emailSubject}
          disabled={sending}
          placeholder="Objet du courriel"
          onChange={(event) => setEmailSubject(event.target.value)}
        />
      </InspectorComposeField>
      <InspectorComposeField htmlFor={messageFieldId} label="Message">
        <Textarea
          id={messageFieldId}
          value={emailBody}
          disabled={sending}
          rows={6}
          className="min-h-32 resize-none"
          onChange={(event) => setEmailBody(event.target.value)}
        />
      </InspectorComposeField>
      <InspectorComposeFooter onCancel={onCancel} pending={sending}>
        <Button
          type="button"
          size="sm"
          disabled={sending || !emailTo.trim() || !emailSubject.trim() || !emailBody.trim()}
          onClick={() =>
            onSend({
              channel: 'email',
              action: template.action,
              recipient: emailTo.trim(),
              subject: emailSubject.trim(),
              body: emailBody.trim()
            })
          }
        >
          Envoyer
        </Button>
      </InspectorComposeFooter>
    </>
  )
}
