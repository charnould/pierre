import { ArrowLeft, Search } from 'lucide-react'
import {
  type ComponentType,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState
} from 'react'

import {
  DocumentPageShell,
  SaveBar,
  SettingsRow,
  SettingsRows,
  SettingsSection
} from '@/shared/components/document-layout'
import { Button } from '@/shared/components/ui/button'
import { CardTitle } from '@/shared/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/shared/components/ui/dialog'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { FieldGroup } from '@/shared/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/shared/components/ui/input-group'
import { Spinner } from '@/shared/components/ui/spinner'
import { ipcErrorMessage, isIpcData } from '@/shared/lib/ipc-error'
import type { IpcDataResult } from '@/shared/types/window-api'

import { StoredMark } from './stored-mark'

export {
  DocumentPageShell as AdminDocumentShell,
  SettingsRows as AdminRows,
  SaveBar as AdminSaveBar
}

export function useAdminFetch<T>(
  fetcher: () => Promise<IpcDataResult<T> | undefined> | undefined,
  key: string | null,
  fallback = 'Impossible de joindre le serveur.'
) {
  const [state, setState] = useState<{
    key: string | null
    data: T | null
    error: string
  }>({
    key: null,
    data: null,
    error: ''
  })
  const seqRef = useRef(0)
  const runFetch = useEffectEvent(() => Promise.resolve(fetcher()))

  async function reload() {
    if (key === null) return
    const seq = ++seqRef.current
    try {
      const res = await Promise.resolve(fetcher())
      if (seq !== seqRef.current) return
      const err = ipcErrorMessage(res, fallback)
      if (err || !isIpcData(res)) return setState((s) => ({ ...s, key, error: err ?? fallback }))
      setState({ key, data: res.data, error: '' })
    } catch {
      if (seq === seqRef.current) setState((s) => ({ ...s, key, error: fallback }))
    }
  }

  useEffect(() => {
    if (key === null) return
    let cancelled = false
    const seq = ++seqRef.current
    void runFetch()
      .then((res) => {
        if (cancelled || seq !== seqRef.current) return
        const err = ipcErrorMessage(res, fallback)
        if (err || !isIpcData(res)) return setState((s) => ({ ...s, key, error: err ?? fallback }))
        setState({ key, data: res.data, error: '' })
      })
      .catch(() => {
        if (!cancelled && seq === seqRef.current) {
          setState((s) => ({ ...s, key, error: fallback }))
        }
      })
    return () => {
      cancelled = true
      seqRef.current += 1
    }
  }, [fallback, key])

  const setData = useCallback(
    (updater: T | null | ((cur: T | null) => T | null)) =>
      setState((s) => ({
        ...s,
        data:
          typeof updater === 'function' ? (updater as (cur: T | null) => T | null)(s.data) : updater
      })),
    []
  )

  return {
    data: state.key === key ? state.data : null,
    error: state.key === key ? state.error : '',
    setData,
    reload
  }
}

export function AdminSection(p: {
  id: string
  title: string
  mark?: string
  pending?: boolean
  spaced?: boolean
  children: ReactNode
}) {
  const action = p.mark ? (
    <StoredMark name={p.mark} />
  ) : p.pending ? (
    <StoredMark stored={false} name="À paramétrer" />
  ) : undefined
  return (
    <SettingsSection id={p.id} title={p.title} action={action} spaced={p.spaced}>
      {p.children}
    </SettingsSection>
  )
}

export function AdminRow(p: {
  title: string
  description?: ReactNode
  htmlFor?: string
  mark?: string | false
  children: ReactNode
}) {
  return (
    <SettingsRow title={p.title} description={p.description} htmlFor={p.htmlFor}>
      {p.mark === undefined ? (
        p.children
      ) : (
        <div className="flex items-center justify-end gap-2">
          <StoredMark stored={Boolean(p.mark)} name={p.mark || 'À paramétrer'} />
          {p.children}
        </div>
      )}
    </SettingsRow>
  )
}

export function AdminEmpty(p: {
  icon: ComponentType
  title: string
  description: string
  children?: ReactNode
}) {
  const Icon = p.icon
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle>{p.title}</EmptyTitle>
        <EmptyDescription>{p.description}</EmptyDescription>
      </EmptyHeader>
      {p.children ? <EmptyContent>{p.children}</EmptyContent> : null}
    </Empty>
  )
}

export function SectionHeader(p: {
  title: string
  count: ReactNode
  onBack?: () => void
  children?: ReactNode
}) {
  return (
    <header className="border-border bg-background flex shrink-0 items-center gap-2 border-b px-4 py-2">
      {p.onBack ? (
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Retour"
          onClick={p.onBack}
        >
          <ArrowLeft />
        </Button>
      ) : null}
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <CardTitle className="m-0">{p.title}</CardTitle>
        <span className="text-muted-foreground text-sm leading-5">·</span>
        <span className="text-muted-foreground text-sm leading-5 tabular-nums">{p.count}</span>
      </div>
      {p.children}
    </header>
  )
}

export function SearchInput(p: {
  value: string
  label: string
  onChange: (value: string) => void
}) {
  return (
    <InputGroup className="w-56">
      <InputGroupInput
        value={p.value}
        placeholder="Rechercher"
        aria-label={p.label}
        onChange={(e) => p.onChange(e.target.value)}
      />
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
    </InputGroup>
  )
}

export function KeyValueList({ rows }: { rows: ReadonlyArray<readonly [string, string]> }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex gap-4">
          <div className="text-muted-foreground w-40">{label}</div>
          <div className="tabular-nums">{value}</div>
        </div>
      ))}
    </div>
  )
}

export function AdminFormDialog(p: {
  title: string
  description?: ReactNode
  onClose: () => void
  saving?: boolean
  canSave?: boolean
  saveLabel?: string
  onSave?: () => void
  children: ReactNode
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && !p.saving && p.onClose()}>
      <DialogContent viewport="form" className="overflow-y-auto sm:max-w-2xl" showCloseButton>
        <DialogHeader>
          <DialogTitle>{p.title}</DialogTitle>
          {p.description ? <DialogDescription>{p.description}</DialogDescription> : null}
        </DialogHeader>
        <FieldGroup>{p.children}</FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={p.saving} onClick={p.onClose}>
            {p.onSave ? 'Annuler' : 'Fermer'}
          </Button>
          {p.onSave ? (
            <Button type="button" disabled={p.saving || p.canSave === false} onClick={p.onSave}>
              {p.saving ? <Spinner /> : null}
              {p.saveLabel ?? 'Enregistrer'}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
