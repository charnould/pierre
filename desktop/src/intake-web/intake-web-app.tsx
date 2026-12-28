import type { IntakePublicBoot, IntakeSubmitResponse } from '@pierre/shared/intakes'
import {
  type Dispatch,
  type FormEvent,
  type RefObject,
  type SetStateAction,
  useEffect,
  useEffectEvent,
  useRef,
  useState
} from 'react'

import * as IntakeFields from '@/shared/components/intake-form-fields'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent } from '@/shared/components/ui/card'
import * as F from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Separator } from '@/shared/components/ui/separator'
import { Spinner } from '@/shared/components/ui/spinner'
import { useVoiceDictationController } from '@/shared/hooks/use-voice-dictation-controller'
import { scrollBehavior } from '@/shared/lib/dom-utils'
import { VoiceDictationContext } from '@/shared/lib/voice-dictation-context'

import * as Unlock from './intake-unlock'

const AUTO_RETURN_SECONDS = 5
const EXPIRED = 'Votre session a expiré. Saisissez le mot de passe pour '
type Session = Unlock.UnlockedSession
type SpeechRes = { data?: { text?: string }; error?: { message?: string } }
type Err = { global?: string; speech?: string; fields: Record<string, string> }
type Screen =
  | { phase: 'locked' }
  | { phase: 'form'; session: Session; submissionId: string }
  | { phase: 'confirmed'; session: Session; reference: string }

function toForm(session: Session, id = Unlock.newSubmissionId()): Screen {
  return {
    phase: 'form',
    session,
    submissionId: id
  }
}
function scrollTop() {
  return window.scrollTo({ top: 0, behavior: scrollBehavior() })
}
function dropKey(o: Record<string, string>, k: string) {
  return k in o ? Object.fromEntries(Object.entries(o).filter(([x]) => x !== k)) : o
}
function canRecord() {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof MediaRecorder !== 'undefined'
  )
}
function scrollToField(form: HTMLFormElement | null, k: string) {
  return form
    ?.querySelector<HTMLElement>(
      `[data-field-key="${typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(k) : k}"]`
    )
    ?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' })
}
const spin = <Spinner data-icon="inline-start" aria-hidden />

function PasswordField({
  inputRef,
  ...p
}: {
  inputRef?: RefObject<HTMLInputElement | null>
  error?: string
  disabled?: boolean
  unlocking?: boolean
  onClear: () => void
  onUnlock?: () => void
}) {
  const invalid = Boolean(p.error)
  return (
    <F.Field orientation="vertical" data-field-key="_password" data-invalid={invalid || undefined}>
      <F.FieldContent>
        <F.FieldLabel htmlFor="intake-password">
          Mot de passe
          <span className="text-destructive" aria-hidden>
            *
          </span>
        </F.FieldLabel>
      </F.FieldContent>
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <Input
            ref={inputRef}
            id="intake-password"
            name="_password"
            type="password"
            autoComplete="off"
            required
            aria-invalid={invalid || undefined}
            onChange={p.onClear}
            onKeyDown={
              p.onUnlock
                ? (e) => e.key === 'Enter' && (e.preventDefault(), p.onUnlock?.())
                : undefined
            }
          />
          {p.onUnlock && (
            <Button
              type="button"
              variant="outline"
              disabled={p.disabled || p.unlocking}
              aria-busy={Boolean(p.unlocking)}
              onClick={p.onUnlock}
            >
              {p.unlocking && spin}
              Déverrouiller
            </Button>
          )}
        </div>
        <F.FieldError>{p.error}</F.FieldError>
      </div>
    </F.Field>
  )
}

function IntakeForm(p: {
  boot: IntakePublicBoot
  screen: Extract<Screen, { phase: 'form' }>
  setScreen: Dispatch<SetStateAction<Screen>>
}) {
  const { session, submissionId } = p.screen
  const [status, setStatus] = useState<'idle' | 'submitting' | 'reauth'>('idle')
  const [err, setErr] = useState<Err>({ fields: {} })
  const [reauth, setReauth] = useState(0)
  const formRef = useRef<HTMLFormElement>(null)
  const pwRef = useRef<HTMLInputElement>(null)
  const busy = status !== 'idle'
  useEffect(() => {
    if (!reauth) return
    scrollToField(formRef.current, '_password')
    pwRef.current?.focus({ preventScroll: true })
  }, [reauth])
  function fail(global: string) {
    return setErr({ global, fields: {} })
  }
  function triggerReauth(global: string) {
    return (
      setReauth((n) => n + 1),
      setErr((e) => ({
        ...e,
        global,
        fields: {
          ...e.fields,
          _password: 'Saisissez le mot de passe pour continuer.'
        }
      }))
    )
  }
  function clearField(k: string) {
    return setErr((e) => ({ ...e, fields: dropKey(e.fields, k) }))
  }
  const { value: dictation } = useVoiceDictationController({
    enabled: Boolean(session.speechUrl) && canRecord(),
    transcribe: async (pcm) => {
      const out = await Unlock.postJson<SpeechRes>(session.speechUrl!, {
        headers: { 'content-type': 'application/octet-stream' },
        body: pcm as unknown as BodyInit
      })
      if (out?.res.status === 401)
        return (triggerReauth(out.body?.error?.message || `${EXPIRED}continuer.`), null)
      if (!out || !out.res.ok)
        throw new Error(out?.body?.error?.message || 'La transcription a échoué.')
      return out.body?.data?.text ?? null
    },
    onError: (speech) => setErr((e) => ({ ...e, speech: speech ?? undefined })),
    tooShortMessage: 'Dictée trop courte. Parlez un peu plus longtemps.',
    transcribeErrorMessage: 'Impossible de transcrire la dictée.'
  })
  async function handleInlineUnlock() {
    if (busy) return
    setStatus('reauth')
    setErr((e) => ({ fields: dropKey(e.fields, '_password') }))
    const res = await Unlock.requestIntakeUnlock(p.boot.unlockUrl, pwRef.current?.value ?? '')
    setStatus('idle')
    if (res.ok) {
      setReauth(0)
      p.setScreen((s) => (s.phase === 'form' ? { ...s, session: res.session } : s))
    } else
      setErr((e) => ({
        ...e,
        fields: { ...e.fields, _password: res.message }
      }))
  }
  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || !formRef.current) return
    setStatus('submitting')
    setErr({ fields: {} })
    const fd = new FormData(formRef.current)
    fd.set('_id', submissionId)
    const out = await Unlock.postJson<IntakeSubmitResponse>(p.boot.actionUrl, {
      body: fd
    })
    setStatus('idle')
    if (!out) return fail('Erreur réseau. Vos réponses sont conservées, veuillez réessayer.')
    if (out.res.ok && out.body && 'data' in out.body) {
      p.setScreen({ phase: 'confirmed', session, reference: out.body.data.id })
      return scrollTop()
    }
    const apiErr = out.body && 'error' in out.body ? out.body.error : undefined
    if (out.res.status === 401) return triggerReauth(apiErr?.message || `${EXPIRED}envoyer.`)
    if (out.res.status === 422 && apiErr) {
      const fields = apiErr.fields ?? {}
      if (!('_password' in fields)) setReauth(0)
      setErr({ global: apiErr.message || undefined, fields })
      const [first] = Object.keys(fields)
      return first ? scrollToField(formRef.current, first) : undefined
    }
    fail(apiErr?.message || 'L’envoi a échoué. Veuillez réessayer dans un instant.')
  }
  const banner = err.global ?? err.speech
  return (
    <VoiceDictationContext value={dictation}>
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        <div aria-hidden="true" className="sr-only">
          <F.FieldLabel htmlFor="intake-website">Site web</F.FieldLabel>
          <Input id="intake-website" name="_website" type="text" tabIndex={-1} autoComplete="off" />
        </div>
        {banner && (
          <Card size="sm" data-invalid="">
            <CardContent>
              <F.FieldError>{banner}</F.FieldError>
            </CardContent>
          </Card>
        )}
        <div className="flex flex-col gap-4">
          {reauth > 0 && (
            <PasswordField
              inputRef={pwRef}
              error={err.fields['_password']}
              disabled={busy}
              unlocking={status === 'reauth'}
              onClear={() => clearField('_password')}
              onUnlock={() => void handleInlineUnlock()}
            />
          )}
          <IntakeFields.IntakeSectionCards
            sections={IntakeFields.groupIntakeFieldsBySection(session.form.fields)}
            layout="stacked"
            fieldErrors={err.fields}
            onClearError={clearField}
          />
          {session.form.notice && <IntakeFields.IntakeNoticeCard notice={session.form.notice} />}
        </div>
        <div className="flex justify-end">
          <Button type="submit" disabled={busy} aria-busy={status === 'submitting'}>
            {status === 'submitting' && spin}
            Envoyer
          </Button>
        </div>
      </form>
    </VoiceDictationContext>
  )
}

function IntakeConfirmation(p: { reference: string; onReturn: () => void }) {
  const [left, setLeft] = useState(AUTO_RETURN_SECONDS)
  const autoReturn = useEffectEvent(p.onReturn)
  useEffect(() => {
    let n = AUTO_RETURN_SECONDS
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      if (--n <= 0) {
        window.clearInterval(id)
        autoReturn()
      } else setLeft(n)
    }, 1000)
    return () => window.clearInterval(id)
  }, [])
  return (
    <div className="flex flex-col gap-4">
      <div aria-live="polite" className="flex flex-col gap-1">
        <h2 className="font-heading text-lg leading-6 font-medium">Réponse enregistrée</h2>
        <F.FieldDescription>
          Merci, votre formulaire a bien été transmis. Vous pouvez fermer cette page ou revenir au
          formulaire.
        </F.FieldDescription>
      </div>
      <p className="text-muted-foreground text-xs leading-4">
        Référence de dépôt :{' '}
        <code className="text-foreground font-mono text-sm font-medium tabular-nums">
          {p.reference}
        </code>
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" onClick={p.onReturn}>
          Retour
        </Button>
        <span className="text-muted-foreground text-xs tabular-nums">
          Retour automatique dans {left} s
        </span>
      </div>
    </div>
  )
}

export function IntakeWebApp({ boot }: { boot: IntakePublicBoot }) {
  const [gate, setGate] = useState<{ busy: boolean; error?: string }>({
    busy: false
  })
  const [screen, setScreen] = useState<Screen>(() =>
    boot.locked
      ? { phase: 'locked' }
      : toForm({ form: boot.form, speechUrl: boot.speechUrl }, boot.initialSubmissionId)
  )
  useEffect(() => {
    function fn(e: PageTransitionEvent) {
      return e.persisted && setScreen((s) => (s.phase === 'form' ? toForm(s.session) : s))
    }
    window.addEventListener('pageshow', fn)
    return () => window.removeEventListener('pageshow', fn)
  }, [])
  async function unlockGate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (gate.busy) return
    const pw = new FormData(e.currentTarget).get('_password')
    setGate({ busy: true })
    const res = await Unlock.requestIntakeUnlock(boot.unlockUrl, typeof pw === 'string' ? pw : '')
    setGate({ busy: false, error: res.ok ? undefined : res.message })
    if (res.ok) setScreen(toForm(res.session, res.initialSubmissionId))
  }
  const description = screen.phase === 'form' ? screen.session.form.description : undefined
  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-6 px-4 py-8">
      <h1 className="sr-only">{boot.title}</h1>
      <IntakeFields.IntakeFormHeader logoSrc={boot.logoUrl} description={description} />
      {Boolean(boot.logoUrl || description?.trim()) && <Separator />}
      {screen.phase === 'locked' ? (
        <form onSubmit={unlockGate} noValidate className="flex flex-col gap-6">
          <PasswordField
            error={gate.error}
            onClear={() => setGate((g) => ({ ...g, error: undefined }))}
          />
          <div className="flex justify-end">
            <Button type="submit" disabled={gate.busy} aria-busy={gate.busy}>
              {gate.busy && spin}
              Accéder
            </Button>
          </div>
        </form>
      ) : screen.phase === 'confirmed' ? (
        <IntakeConfirmation
          reference={screen.reference}
          onReturn={() => (setScreen(toForm(screen.session)), scrollTop())}
        />
      ) : (
        <IntakeForm key={screen.submissionId} boot={boot} screen={screen} setScreen={setScreen} />
      )}
    </main>
  )
}
