import { emptyRcsCompose, type RcsComposeValue } from '@pierre/shared/rcs-message'
import { useCallback, useState } from 'react'

import type { TicketRow } from '@/shared/types/tickets'

function ticketField(ticket: TicketRow | null, key: string): string {
  if (!ticket) return ''
  const value = ticket[key]
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function seedRcsCompose(ticket: TicketRow | null, current?: RcsComposeValue): RcsComposeValue {
  const phone = ticketField(ticket, 'pierre_telephone')
  if (!current) return emptyRcsCompose(phone)
  return {
    ...current,
    destinataire: current.destinataire.trim() ? current.destinataire : phone
  }
}

export function useTicketOutboundState(ticket: TicketRow | null) {
  const [rcsCompose, setRcsCompose] = useState<RcsComposeValue>(() => seedRcsCompose(ticket))
  const [emailSubject, setEmailSubject] = useState('')
  const [emailBody, setEmailBody] = useState('')
  const [letterSubject, setLetterSubject] = useState('')
  const [letterBody, setLetterBody] = useState('')
  const [externalSubject, setExternalSubject] = useState('')
  const [externalBody, setExternalBody] = useState('')
  const [externalConfirmation, setExternalConfirmation] = useState<{
    applicationName: string
    subject: string
    message: string
    recipient?: string
  } | null>(null)

  const reset = useCallback(() => {
    setRcsCompose(seedRcsCompose(ticket))
    setEmailSubject('')
    setEmailBody('')
    setLetterSubject('')
    setLetterBody('')
    setExternalSubject('')
    setExternalBody('')
    setExternalConfirmation(null)
  }, [ticket])

  const seedRcsFromTicket = useCallback(() => {
    setRcsCompose((current) => seedRcsCompose(ticket, current))
  }, [ticket])

  return {
    recipientAddress: ticketField(ticket, 'pierre_adresse'),
    recipientEmail: ticketField(ticket, 'pierre_email'),
    emailBody,
    emailSubject,
    externalBody,
    externalConfirmation,
    externalSubject,
    letterBody,
    letterSubject,
    rcsCompose,
    reset,
    seedRcsFromTicket,
    setEmailBody,
    setEmailSubject,
    setExternalBody,
    setExternalConfirmation,
    setExternalSubject,
    setLetterBody,
    setLetterSubject,
    setRcsCompose
  }
}
