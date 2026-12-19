import type { IntakeSubmitResponse } from '@pierre/shared/intakes'
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  groupIntakeFieldsBySection,
  IntakeFormHeader,
  IntakeNoticeCard,
  IntakeSectionCards
} from '@/shared/components/intake-form-fields'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent } from '@/shared/components/ui/card'
import { FieldError, FieldLabel } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Separator } from '@/shared/components/ui/separator'
import { Spinner } from '@/shared/components/ui/spinner'
import { scrollBehavior } from '@/shared/lib/prefers-reduced-motion'

import { IntakePasswordField } from './intake-password-field'
import { IntakeSpeechProvider } from './intake-speech-provider'
import { requestIntakeUnlock, type UnlockedSession } from './intake-unlock'

export function IntakeForm({
  logoUrl,
  actionUrl,
  unlockUrl,
  session,
  submissionId,
  onSessionRefreshed,
  onSubmitted
}: {
  logoUrl: string | null
  actionUrl: string
  unlockUrl: string
  session: UnlockedSession
  submissionId: string
  onSessionRefreshed: (session: UnlockedSession) => void
  onSubmitted: (reference: string) => void
}) {
  const [submitting, setSubmitting] = useState(false)
  const [reauthenticating, setReauthenticating] = useState(false)
  const [globalError, setGlobalError] = useState<string | null>(null)
  const [speechError, setSpeechError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [reauthCount, setReauthCount] = useState(0)
  const formRef = useRef<HTMLFormElement>(null)
  const passwordInputRef = useRef<HTMLInputElement>(null)

  const sections = useMemo(
    () => groupIntakeFieldsBySection(session.form.fields),
    [session.form.fields]
  )

  const reauthRequired = reauthCount > 0
  const busy = submitting || reauthenticating

  const scrollToField = useCallback((key: string) => {
    const escapedKey =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(key) : key
    formRef.current
      ?.querySelector<HTMLElement>(`[data-field-key="${escapedKey}"]`)
      ?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' })
  }, [])

  useEffect(() => {
    if (reauthCount === 0) return
    scrollToField('_password')
    passwordInputRef.current?.focus({ preventScroll: true })
  }, [reauthCount, scrollToField])

  const triggerReauth = useCallback((message: string) => {
    setReauthCount((count) => count + 1)
    setGlobalError(message)
    setFieldErrors((prev) => ({
      ...prev,
      _password: 'Saisissez le mot de passe pour continuer.'
    }))
  }, [])

  const clearFieldError = useCallback((key: string) => {
    setFieldErrors((prev) => {
      if (!(key in prev)) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }, [])

  const handleInlineUnlock = useCallback(async () => {
    if (busy) return
    const password = passwordInputRef.current?.value ?? ''
    setReauthenticating(true)
    setGlobalError(null)
    setSpeechError(null)
    clearFieldError('_password')

    const result = await requestIntakeUnlock(unlockUrl, password)
    setReauthenticating(false)
    if (result.ok) {
      setReauthCount(0)
      onSessionRefreshed(result.session)
      return
    }
    setFieldErrors((prev) => ({ ...prev, _password: result.message }))
  }, [busy, clearFieldError, onSessionRefreshed, unlockUrl])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || !formRef.current) return
    setSubmitting(true)
    setGlobalError(null)
    setSpeechError(null)
    setFieldErrors({})

    try {
      const formData = new FormData(formRef.current)
      formData.set('_id', submissionId)
      const response = await fetch(actionUrl, {
        method: 'POST',
        body: formData
      })
      const payload = (await response.json().catch(() => null)) as IntakeSubmitResponse | null

      if (response.ok && payload && 'data' in payload) {
        onSubmitted(payload.data.id)
        window.scrollTo({ top: 0, behavior: scrollBehavior() })
        return
      }

      const err = payload && 'error' in payload ? payload.error : undefined

      if (response.status === 401) {
        triggerReauth(
          err?.message || 'Votre session a expiré. Saisissez le mot de passe pour envoyer.'
        )
        return
      }

      if (response.status === 422 && err) {
        const nextErrors = err.fields ?? {}
        if (!('_password' in nextErrors)) {
          setReauthCount(0)
        }
        setFieldErrors(nextErrors)
        if (err.message) setGlobalError(err.message)
        const firstKey = Object.keys(nextErrors)[0]
        if (firstKey) scrollToField(firstKey)
        return
      }

      setGlobalError(err?.message || 'L’envoi a échoué. Veuillez réessayer dans un instant.')
    } catch {
      setGlobalError('Erreur réseau. Vos réponses sont conservées, veuillez réessayer.')
    } finally {
      setSubmitting(false)
    }
  }

  const bannerError = globalError ?? speechError
  const hasHeader = Boolean(logoUrl || session.form.description?.trim())

  return (
    <>
      <IntakeFormHeader logoSrc={logoUrl} description={session.form.description} />
      {hasHeader ? <Separator /> : null}

      <IntakeSpeechProvider
        speechUrl={session.speechUrl}
        onError={setSpeechError}
        onSessionExpired={triggerReauth}
      >
        <form
          ref={formRef}
          action={actionUrl}
          method="post"
          encType="multipart/form-data"
          onSubmit={handleSubmit}
          noValidate
          className="flex flex-col gap-6"
        >
          <div aria-hidden="true" className="sr-only">
            <FieldLabel htmlFor="intake-website">Site web</FieldLabel>
            <Input
              id="intake-website"
              name="_website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
            />
          </div>

          {bannerError ? (
            <Card size="sm" data-invalid="">
              <CardContent>
                <FieldError>{bannerError}</FieldError>
              </CardContent>
            </Card>
          ) : null}

          <div className="flex flex-col gap-4">
            {reauthRequired ? (
              <IntakePasswordField
                inputRef={passwordInputRef}
                error={fieldErrors._password}
                onClearError={() => clearFieldError('_password')}
                onUnlock={() => void handleInlineUnlock()}
                disabled={busy}
                unlocking={reauthenticating}
              />
            ) : null}

            <IntakeSectionCards
              sections={sections}
              layout="stacked"
              fieldErrors={fieldErrors}
              onClearError={clearFieldError}
            />

            {session.form.notice ? <IntakeNoticeCard notice={session.form.notice} /> : null}
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={busy} aria-busy={submitting}>
              {submitting ? <Spinner data-icon="inline-start" aria-hidden /> : null}
              Envoyer
            </Button>
          </div>
        </form>
      </IntakeSpeechProvider>
    </>
  )
}
