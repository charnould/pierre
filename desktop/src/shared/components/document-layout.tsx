import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel
} from '@/shared/components/ui/field'

export function DocumentPageShell({
  title,
  onBack,
  headerAction,
  afterMain,
  children
}: {
  title: string
  onBack?: () => void
  headerAction?: ReactNode
  afterMain?: ReactNode
  children: ReactNode
}) {
  return (
    <main className="bg-background min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-8">
      <div className="max-w-document mx-auto flex w-full flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {onBack ? (
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Retour"
                onClick={onBack}
              >
                <ArrowLeft />
              </Button>
            ) : null}
            <h1 className="font-serif text-4xl leading-tight font-normal">{title}</h1>
          </div>
          {headerAction}
        </div>
        {children}
      </div>
      {afterMain}
    </main>
  )
}

export function SettingsSection({
  id,
  title,
  action,
  spaced = false,
  children
}: {
  id: string
  title: string
  action?: ReactNode
  spaced?: boolean
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id}>
      <Card>
        <CardHeader>
          <CardTitle id={id}>{title}</CardTitle>
          {action ? <CardAction>{action}</CardAction> : null}
        </CardHeader>
        <CardContent>
          {spaced ? <div className="flex flex-col gap-6">{children}</div> : children}
        </CardContent>
      </Card>
    </section>
  )
}

export function SettingsRows({ children }: { children: ReactNode }) {
  return <FieldGroup variant="rows">{children}</FieldGroup>
}

export function SettingsRow({
  title,
  description,
  htmlFor,
  orientation = 'horizontal',
  children
}: {
  title: string
  description?: ReactNode
  htmlFor?: string
  orientation?: 'horizontal' | 'wide'
  children: ReactNode
}) {
  return (
    <Field orientation={orientation}>
      <FieldContent>
        <FieldLabel htmlFor={htmlFor}>{title}</FieldLabel>
        {description ? <FieldDescription>{description}</FieldDescription> : null}
      </FieldContent>
      {children}
    </Field>
  )
}

export function SaveBar({
  disabled,
  status,
  onSave,
  asFooter = false
}: {
  disabled: boolean
  status: string
  onSave: () => void
  asFooter?: boolean
}) {
  const content = (
    <>
      <Button type="button" variant="outline" disabled={disabled} onClick={onSave}>
        Enregistrer
      </Button>
      <p className="text-muted-foreground text-xs leading-4" aria-live="polite">
        {status}
      </p>
    </>
  )
  return asFooter ? (
    <footer className="flex items-center gap-2">{content}</footer>
  ) : (
    <div className="flex items-center gap-2">{content}</div>
  )
}
