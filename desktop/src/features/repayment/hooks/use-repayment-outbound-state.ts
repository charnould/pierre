import { emptyRcsCompose, type RcsComposeValue } from '@pierre/shared/rcs-message'
import { useEffect, useRef, useState } from 'react'

import type { ResolvedRepaymentEmail, ResolvedRepaymentRcs } from '@/shared/lib/module-messages'

const EMPTY_RCS = emptyRcsCompose()
type OutboundState = {
  rcsCompose: RcsComposeValue
  pendingRcsAction: string | null
  pendingMailto: ResolvedRepaymentEmail | null
  emailConfirmOpen: boolean
  emailSubject: string
  emailBody: string
}
const INIT: OutboundState = {
  rcsCompose: EMPTY_RCS,
  pendingRcsAction: null,
  pendingMailto: null,
  emailConfirmOpen: false,
  emailSubject: '',
  emailBody: ''
}

export function useRepaymentOutboundState(onEmailOpenError: () => void, resetKey?: string) {
  const [st, setSt] = useState<OutboundState>(INIT)
  const [seenKey, setSeenKey] = useState(resetKey)
  const blurRef = useRef(false)
  const reqIdRef = useRef(0)

  if (seenKey !== resetKey) {
    setSeenKey(resetKey)
    setSt(INIT)
  }

  useEffect(() => {
    reqIdRef.current += 1
    blurRef.current = false
  }, [resetKey])

  useEffect(() => {
    if (!st.pendingMailto || st.emailConfirmOpen) return
    function openConfirm() {
      return setSt((s) => ({ ...s, emailConfirmOpen: true }))
    }
    function onBlur() {
      return (blurRef.current = true)
    }
    function onFocus() {
      return blurRef.current && openConfirm()
    }
    const timer = window.setTimeout(
      () => !blurRef.current && document.hasFocus() && openConfirm(),
      2000
    )
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
    }
  }, [st.emailConfirmOpen, st.pendingMailto])

  function clearPendingMailto() {
    reqIdRef.current += 1
    blurRef.current = false
    setSt((s) => ({ ...s, pendingMailto: null, emailConfirmOpen: false }))
  }

  return {
    ...st,
    clearPendingMailto,
    clearRcsReview: () => setSt((s) => ({ ...s, rcsCompose: EMPTY_RCS, pendingRcsAction: null })),
    clearEmailReview: () => setSt((s) => ({ ...s, emailSubject: '', emailBody: '' })),
    setRcsCompose: (rcsCompose: RcsComposeValue) => setSt((s) => ({ ...s, rcsCompose })),
    selectEmailTemplate: (r: ResolvedRepaymentEmail) =>
      setSt((s) => ({ ...s, emailSubject: r.subject, emailBody: r.body })),
    selectMailtoTemplate: (resolved: ResolvedRepaymentEmail) => {
      const id = ++reqIdRef.current
      blurRef.current = false
      setSt((s) => ({
        ...s,
        emailConfirmOpen: false,
        pendingMailto: resolved
      }))
      function fail() {
        if (id !== reqIdRef.current) return
        onEmailOpenError()
        clearPendingMailto()
      }
      void window.api.openExternal(resolved.mailtoUrl).then((ok) => !ok && fail(), fail)
    },
    selectRcsTemplate: (r: ResolvedRepaymentRcs, phone: string) =>
      setSt((s) => ({
        ...s,
        pendingRcsAction: r.action,
        rcsCompose: {
          destinataire: s.rcsCompose.destinataire.trim() || phone,
          body: r.body,
          sms_fallback: r.sms_fallback,
          choices: r.choices
        }
      }))
  }
}
