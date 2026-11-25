import type { IntakePublicBoot } from '@pierre/shared/intakes'
import { type FormEvent, useCallback, useEffect, useEffectEvent, useState } from 'react'

import { IntakeLogo } from '@/shared/components/IntakeFormFields'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import { FieldDescription } from '@/shared/components/ui/field'
import { Spinner } from '@/shared/components/ui/spinner'
import { scrollBehavior } from '@/shared/lib/prefers-reduced-motion'

import { newSubmissionId, requestIntakeUnlock, type UnlockedSession } from './intake-unlock'
import { IntakeForm } from './IntakeForm'
import { IntakePasswordField } from './IntakePasswordField'

const AUTO_RETURN_SECONDS = 5

type Screen =
  | { phase: 'locked' }
  | { phase: 'form'; session: UnlockedSession; submissionId: string }
  | { phase: 'confirmed'; session: UnlockedSession; reference: string }

function IntakeUnlockGate({
  logoUrl,
  unlockUrl,
  onUnlocked
}: {
  logoUrl: string | null
  unlockUrl: string
  onUnlocked: (session: UnlockedSession, initialSubmissionId: string) => void
}) {
  const [unlocking, setUnlocking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (unlocking) return
    const password = String(new FormData(event.currentTarget).get('_password') ?? '')
    setUnlocking(true)
    setError(null)
    const result = await requestIntakeUnlock(unlockUrl, password)
    setUnlocking(false)
    if (result.ok) {
      onUnlocked(result.session, result.initialSubmissionId)
      return
    }
    setError(result.message)
  }

  return (
    <>
      <IntakeLogo src={logoUrl} />
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <Card>
          <CardContent>
            <IntakePasswordField error={error ?? undefined} onClearError={() => setError(null)} />
          </CardContent>
        </Card>
        <div className="flex justify-end">
          <Button type="submit" disabled={unlocking} aria-busy={unlocking}>
            {unlocking ? <Spinner data-icon="inline-start" aria-hidden /> : null}
            Accéder
          </Button>
        </div>
      </form>
    </>
  )
}

function IntakeConfirmation({
  logoUrl,
  reference,
  onReturn
}: {
  logoUrl: string | null
  reference: string
  onReturn: () => void
}) {
  const [secondsLeft, setSecondsLeft] = useState(AUTO_RETURN_SECONDS)
  const handleAutoReturn = useEffectEvent(onReturn)

  useEffect(() => {
    let remaining = AUTO_RETURN_SECONDS
    let intervalId: number | null = null

    const stop = () => {
      if (intervalId === null) return
      window.clearInterval(intervalId)
      intervalId = null
    }

    const start = () => {
      if (intervalId !== null || document.visibilityState === 'hidden') return
      intervalId = window.setInterval(() => {
        remaining -= 1
        if (remaining <= 0) {
          stop()
          handleAutoReturn()
          return
        }
        setSecondsLeft(remaining)
      }, 1000)
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') stop()
      else start()
    }

    start()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  return (
    <>
      <IntakeLogo src={logoUrl} />
      <Card>
        <CardHeader aria-live="polite">
          <CardTitle>Réponse enregistrée</CardTitle>
          <FieldDescription>
            Merci, votre formulaire a bien été transmis. Vous pouvez fermer cette page ou revenir au
            formulaire.
          </FieldDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4">
            <p className="text-muted-foreground text-xs leading-4">
              Référence de dépôt :{' '}
              <code className="text-foreground font-mono text-sm font-medium tabular-nums">
                {reference}
              </code>
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button type="button" variant="outline" onClick={onReturn}>
                Retour
              </Button>
              <span className="text-muted-foreground text-xs tabular-nums">
                Retour automatique dans {secondsLeft} s
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    </>
  )
}

export function IntakeWebApp({ boot }: { boot: IntakePublicBoot }) {
  const [screen, setScreen] = useState<Screen>(() =>
    boot.locked
      ? { phase: 'locked' }
      : {
          phase: 'form',
          session: { form: boot.form, speechUrl: boot.speechUrl },
          submissionId: boot.initialSubmissionId
        }
  )

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      setScreen((prev) =>
        prev.phase === 'form' ? { ...prev, submissionId: newSubmissionId() } : prev
      )
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  const handleUnlocked = useCallback((session: UnlockedSession, submissionId: string) => {
    setScreen({ phase: 'form', session, submissionId })
  }, [])

  const handleSessionRefreshed = useCallback((session: UnlockedSession) => {
    setScreen((prev) => (prev.phase === 'form' ? { ...prev, session } : prev))
  }, [])

  const handleSubmitted = useCallback((reference: string) => {
    setScreen((prev) =>
      prev.phase === 'form' ? { phase: 'confirmed', session: prev.session, reference } : prev
    )
  }, [])

  const handleReturn = useCallback(() => {
    setScreen((prev) =>
      prev.phase === 'confirmed'
        ? { phase: 'form', session: prev.session, submissionId: newSubmissionId() }
        : prev
    )
    window.scrollTo({ top: 0, behavior: scrollBehavior() })
  }, [])

  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 py-8">
      <h1 className="sr-only">{boot.title}</h1>

      {screen.phase === 'locked' ? (
        <IntakeUnlockGate
          logoUrl={boot.logoUrl}
          unlockUrl={boot.unlockUrl}
          onUnlocked={handleUnlocked}
        />
      ) : screen.phase === 'confirmed' ? (
        <IntakeConfirmation
          logoUrl={boot.logoUrl}
          reference={screen.reference}
          onReturn={handleReturn}
        />
      ) : (
        <IntakeForm
          key={screen.submissionId}
          logoUrl={boot.logoUrl}
          actionUrl={boot.actionUrl}
          unlockUrl={boot.unlockUrl}
          session={screen.session}
          submissionId={screen.submissionId}
          onSessionRefreshed={handleSessionRefreshed}
          onSubmitted={handleSubmitted}
        />
      )}
    </main>
  )
}
