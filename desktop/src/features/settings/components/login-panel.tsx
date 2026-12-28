import type { UserPrincipal } from '@pierre/shared/users'
import {
  Eye,
  EyeOff,
  KeyRound,
  LockKeyholeOpen,
  MailCheck,
  ServerNas,
  ShieldCheck,
  SquareCheck
} from 'lucide-react'
import { Fragment, useId, useState } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel
} from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput
} from '@/shared/components/ui/input-group'
import { Spinner } from '@/shared/components/ui/spinner'
import {
  connectionFieldInvalid,
  type LoginFieldErrors,
  loginFieldErrorsFromCode,
  validateLoginFields
} from '@/shared/lib/login-errors'
import { warnRenderer } from '@/shared/lib/renderer-log'
import type { Settings } from '@/shared/types/settings'

const ICONS = [ServerNas, MailCheck, KeyRound, SquareCheck, LockKeyholeOpen, ShieldCheck] as const
const FIELDS = [
  ['url', 'Serveur', 'url', 'https://pierre.parishabitat.fr', 'url'],
  ['email', 'Email', 'email', 'jules.siegfried@parishabitat.fr', 'email'],
  ['password', 'Mot de passe', 'password', '••••••••', 'current-password']
] as const

export function LoginPanel(p: {
  settings: Settings
  onLogin: (s: Settings, meta: { user: UserPrincipal }) => void
}) {
  const id = useId()
  function initForm() {
    return {
      url: p.settings.url ?? '',
      email: p.settings.email ?? '',
      password: ''
    }
  }
  const [form, setForm] = useState(initForm)
  const [showPw, setShowPw] = useState(false)
  const [errors, setErrors] = useState<LoginFieldErrors & { legal?: string }>({})
  const [loading, setLoading] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [applied, setApplied] = useState(p.settings)

  if (applied !== p.settings) {
    setApplied(p.settings)
    setForm(initForm())
  }

  async function handleSubmit() {
    const v = validateLoginFields(form)
    if (Object.keys(v).length > 0 || !accepted) {
      return setErrors({
        ...v,
        legal: accepted ? undefined : 'Acceptez les conditions pour continuer.'
      })
    }
    setErrors({})
    setLoading(true)
    const next = {
      url: new URL(form.url.trim()).origin,
      email: form.email.trim()
    }
    try {
      const res = window.api?.login
        ? await window.api.login({ ...next, password: form.password })
        : ({ ok: false, message: 'api_unavailable' } as const)
      if (res.ok) {
        await window.api.saveSettings(next)
        p.onLogin(next, { user: res.user })
      } else setErrors(loginFieldErrorsFromCode(res.message))
    } catch (err) {
      warnRenderer('LoginPanel.handleSubmit', err)
      setErrors(loginFieldErrorsFromCode('network_error'))
    } finally {
      setLoading(false)
    }
  }

  function togglePw() {
    return setShowPw((v) => !v)
  }
  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    void handleSubmit()
  }
  function onLegal(c: boolean | 'indeterminate') {
    setAccepted(c === true)
    setErrors((prev) => (prev.legal ? { ...prev, legal: undefined } : prev))
  }

  return (
    <div className="bg-background flex min-h-0 flex-1 flex-col overflow-hidden">
      <form className="flex w-full flex-col gap-4 overflow-hidden px-6 py-6" onSubmit={onSubmit}>
        <h1 className="sr-only">Connexion</h1>
        <div
          data-slot="login-mark"
          aria-hidden
          className="text-foreground flex w-full items-center justify-between"
        >
          {ICONS.map((Icon, i) => (
            <Fragment key={i}>
              <Icon className="size-8" strokeWidth={1.5} />
              {i < 5 ? <span className="text-2xl leading-none">{i === 3 ? '=' : '×'}</span> : null}
            </Fragment>
          ))}
        </div>

        <FieldGroup>
          {FIELDS.map(([key, label, baseType, placeholder, autoComplete]) => {
            const fieldId = `${id}-${key}`
            const errId = `${fieldId}-error`
            const invalid = connectionFieldInvalid(key, errors)
            const props = {
              id: fieldId,
              'aria-label': label,
              type: key === 'password' && showPw ? 'text' : baseType,
              value: form[key],
              placeholder,
              autoComplete,
              'aria-invalid': invalid,
              'aria-describedby': invalid ? errId : undefined,
              'aria-errormessage': invalid ? errId : undefined,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                setForm((f) => ({ ...f, [key]: e.target.value }))
                setErrors((prev) =>
                  prev[key] === undefined ? prev : { ...prev, [key]: undefined }
                )
              }
            }
            const pwLabel = showPw ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
            return (
              <Field key={key}>
                <FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
                {key === 'password' ? (
                  <InputGroup>
                    <InputGroupInput {...props} />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        type="button"
                        size="icon-xs"
                        onClick={togglePw}
                        aria-label={pwLabel}
                      >
                        {showPw ? <EyeOff /> : <Eye />}
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                ) : (
                  <Input {...props} />
                )}
                {errors[key] ? <FieldError id={errId}>{errors[key]}</FieldError> : null}
              </Field>
            )
          })}
        </FieldGroup>

        <FieldGroup aria-describedby={errors.legal ? `${id}-legal-error` : undefined}>
          <Field orientation="horizontal">
            <Checkbox id={`${id}-conditions`} checked={accepted} onCheckedChange={onLegal} />
            <FieldContent>
              <FieldLabel htmlFor={`${id}-conditions`}>
                J'accepte les conditions d'utilisation
              </FieldLabel>
              <FieldDescription className="[font-size:12px] leading-4">
                Je confirme avoir pris connaissance et accepter la charte ou les consignes
                d’utilisation de l’IA de mon organisme.
              </FieldDescription>
              <FieldDescription className="[font-size:12px] leading-4">
                Je reconnais que les réponses générées par l'IA peuvent contenir des erreurs, des
                omissions ou des informations inexactes. Je m’engage à vérifier leur exactitude et
                leur pertinence avant toute utilisation ou transmission.{' '}
              </FieldDescription>
            </FieldContent>
          </Field>
          {errors.legal ? <FieldError id={`${id}-legal-error`}>{errors.legal}</FieldError> : null}
        </FieldGroup>

        <Button type="submit" className="w-fit" disabled={loading} aria-busy={loading}>
          {loading ? <Spinner data-icon="inline-start" aria-hidden /> : null}
          Se connecter
        </Button>
      </form>
    </div>
  )
}
