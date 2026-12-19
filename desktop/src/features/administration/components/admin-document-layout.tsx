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

import { StoredMark } from './stored-mark'

export function AdminDocumentShell({
  title,
  onBack,
  afterMain,
  children
}: {
  title: string
  onBack: () => void
  afterMain?: ReactNode
  children: ReactNode
}) {
  return (
    <main className="bg-background min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-8">
      <div className="max-w-document mx-auto flex w-full flex-col gap-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Retour"
            onClick={onBack}
          >
            <ArrowLeft />
          </Button>
          <h1 className="font-serif text-4xl leading-tight font-normal">{title}</h1>
        </div>
        {children}
      </div>
      {afterMain}
    </main>
  )
}

export function AdminSection({
  id,
  title,
  mark,
  pending = false,
  spaced = false,
  children
}: {
  id: string
  title: string
  mark?: string
  pending?: boolean
  spaced?: boolean
  children: ReactNode
}) {
  const status = mark ? (
    <StoredMark name={mark} />
  ) : pending ? (
    <StoredMark stored={false} name="À paramétrer" />
  ) : null
  return (
    <section aria-labelledby={id}>
      <Card>
        <CardHeader>
          <CardTitle id={id}>{title}</CardTitle>
          {status ? <CardAction>{status}</CardAction> : null}
        </CardHeader>
        <CardContent>
          {spaced ? <div className="flex flex-col gap-6">{children}</div> : children}
        </CardContent>
      </Card>
    </section>
  )
}

export function AdminRows({ children }: { children: ReactNode }) {
  return <FieldGroup variant="rows">{children}</FieldGroup>
}

export function AdminRow({
  title,
  description,
  htmlFor,
  mark,
  children
}: {
  title: string
  description?: ReactNode
  htmlFor?: string
  mark?: string | false
  children: ReactNode
}) {
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={htmlFor}>{title}</FieldLabel>
        {description ? <FieldDescription>{description}</FieldDescription> : null}
      </FieldContent>
      {mark === undefined ? (
        children
      ) : (
        <div className="flex items-center justify-end gap-2">
          <StoredMark stored={Boolean(mark)} name={mark || 'À paramétrer'} />
          {children}
        </div>
      )}
    </Field>
  )
}

export function AdminSaveBar({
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
