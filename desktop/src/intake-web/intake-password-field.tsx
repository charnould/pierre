import type { RefObject } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Field, FieldContent, FieldError, FieldLabel } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Spinner } from '@/shared/components/ui/spinner'

export function IntakePasswordField({
  inputRef,
  error,
  onClearError,
  onUnlock,
  disabled = false,
  unlocking = false
}: {
  inputRef?: RefObject<HTMLInputElement | null>
  error?: string
  onClearError?: () => void
  onUnlock?: () => void
  disabled?: boolean
  unlocking?: boolean
}) {
  const invalid = Boolean(error)

  return (
    <Field orientation="vertical" data-field-key="_password" data-invalid={invalid || undefined}>
      <FieldContent>
        <FieldLabel htmlFor="intake-password">
          Mot de passe
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        </FieldLabel>
      </FieldContent>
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
            onChange={onClearError}
            onKeyDown={
              onUnlock
                ? (event) => {
                    if (event.key !== 'Enter') return
                    event.preventDefault()
                    onUnlock()
                  }
                : undefined
            }
          />
          {onUnlock ? (
            <Button
              type="button"
              variant="outline"
              disabled={disabled || unlocking}
              aria-busy={unlocking}
              onClick={onUnlock}
            >
              {unlocking ? <Spinner data-icon="inline-start" aria-hidden /> : null}
              Déverrouiller
            </Button>
          ) : null}
        </div>
        <FieldError>{error}</FieldError>
      </div>
    </Field>
  )
}
