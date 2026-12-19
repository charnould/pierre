import type { ExternalRole } from '@pierre/shared/activities'
import { firstListLine } from '@pierre/shared/core-data'
import type { RelocationMessage } from '@pierre/shared/module-messages'
import {
  emptyRcsCompose,
  rcsComposePayload,
  type RcsComposeValue
} from '@pierre/shared/rcs-message'
import type { RelocationApplication, RelocationRotation } from '@pierre/shared/relocation'
import { useId, useMemo, useState } from 'react'

import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import { InspectorComposeFooter } from '@/shared/components/inspector/inspector-compose-shell'
import { InspectorRcsComposeFields } from '@/shared/components/inspector/inspector-rcs-compose-fields'
import { SelectItems } from '@/shared/components/select-items'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { Textarea } from '@/shared/components/ui/textarea'
import { resolveRelocationEmail, resolveRelocationRcs } from '@/shared/lib/module-messages'

export type RelocationSendRequest =
  | {
      channel: 'email'
      recipient: string
      subject: string
      body: string
      action: string
      destinataire: ExternalRole
      id_bail?: string
    }
  | {
      channel: 'rcs'
      recipient: string
      body: string
      sms_fallback: string
      choices: RcsComposeValue['choices']
      action: string
      destinataire: ExternalRole
      id_bail?: string
    }

function externalRoleFor(to: RelocationMessage['to']): ExternalRole {
  if (to === 'candidat') return 'candidat'
  if (to === 'tiers') return 'tiers'
  return 'locataire'
}

type RelocationContactDraftProps = {
  template: RelocationMessage
  rotation: RelocationRotation
  sending: boolean
  onCancel: () => void
  onSend: (request: RelocationSendRequest) => void
}

export function RelocationContactDraft({
  template,
  rotation,
  sending,
  onCancel,
  onSend
}: RelocationContactDraftProps) {
  const candidateFieldId = useId()
  const recipientFieldId = useId()
  const subjectFieldId = useId()
  const messageFieldId = useId()

  const candidates = rotation.candidatures
  const initialCandidate: RelocationApplication | null =
    template.to === 'candidat' ? (candidates[0] ?? null) : null

  const [selectedCandId, setSelectedCandId] = useState<string>(
    initialCandidate?.id_candidature ?? ''
  )

  const activeCandidate = useMemo(
    () =>
      template.to === 'candidat'
        ? (candidates.find((c) => c.id_candidature === selectedCandId) ?? candidates[0] ?? null)
        : null,
    [candidates, selectedCandId, template.to]
  )

  const initialEmail =
    template.kind === 'email' ? resolveRelocationEmail(template, rotation, initialCandidate) : null
  const initialRcs =
    template.kind === 'rcs' ? resolveRelocationRcs(template, rotation, initialCandidate) : null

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

  const handleCandidateChange = (nextId: string) => {
    setSelectedCandId(nextId)
    const cand = candidates.find((c) => c.id_candidature === nextId) ?? null
    if (template.kind === 'email') {
      const resolved = resolveRelocationEmail(template, rotation, cand)
      setEmailTo(resolved.toAddress)
      setEmailSubject(resolved.subject)
      setEmailBody(resolved.body)
    } else {
      const resolved = resolveRelocationRcs(template, rotation, cand)
      setRcsCompose({
        destinataire: resolved.phone,
        body: resolved.body,
        sms_fallback: resolved.sms_fallback,
        choices: resolved.choices
      })
    }
  }

  const candidateItems = useMemo(
    () =>
      candidates.map((cand) => ({
        value: cand.id_candidature,
        label: firstListLine(cand.noms_candidats) ?? cand.id_candidature
      })),
    [candidates]
  )

  const leaseId =
    template.to === 'sortant'
      ? (rotation.bail_sortant?.id_bail ?? undefined)
      : template.to === 'entrant'
        ? (rotation.bail_entrant?.id_bail ?? undefined)
        : undefined

  const destinataire = externalRoleFor(template.to)

  return (
    <>
      {template.to === 'candidat' && candidates.length > 1 ? (
        <InspectorComposeField htmlFor={candidateFieldId} label="Candidat">
          <Select
            items={candidateItems}
            value={activeCandidate?.id_candidature ?? ''}
            disabled={sending}
            onValueChange={(next) => {
              if (next) handleCandidateChange(next)
            }}
          >
            <SelectTrigger id={candidateFieldId} size="sm" className="w-full">
              <SelectValue placeholder="Choisir un candidat" />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItems items={candidateItems} />
            </SelectContent>
          </Select>
        </InspectorComposeField>
      ) : null}

      {template.kind === 'rcs' ? (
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
              recipient: payload.destinataire,
              body: payload.contenu.body,
              sms_fallback: payload.contenu.sms_fallback ?? payload.contenu.body,
              choices: payload.contenu.choices ?? [],
              action: template.action,
              destinataire,
              ...(leaseId ? { id_bail: leaseId } : {})
            })
          }}
        />
      ) : (
        <>
          <InspectorComposeField htmlFor={recipientFieldId} label="Destinataire">
            <Input
              id={recipientFieldId}
              type="email"
              value={emailTo}
              disabled={sending}
              placeholder="adresse@exemple.fr"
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
                  recipient: emailTo.trim(),
                  subject: emailSubject.trim(),
                  body: emailBody.trim(),
                  action: template.action,
                  destinataire,
                  ...(leaseId ? { id_bail: leaseId } : {})
                })
              }
            >
              Envoyer
            </Button>
          </InspectorComposeFooter>
        </>
      )}
    </>
  )
}
