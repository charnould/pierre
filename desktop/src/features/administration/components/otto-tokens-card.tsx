import type { OttoTokenAccess, OttoTokenSummary } from '@pierre/shared/otto-tokens'
import { Trash2 } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'

import { serverApi } from '@/shared/api'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { CopyableInput, SelectField } from '@/shared/components/form-fields'
import type { SelectOption } from '@/shared/components/select-items'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { FieldDescription, FieldError } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Spinner } from '@/shared/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/shared/components/ui/table'
import { toast } from '@/shared/components/ui/toast'
import { formatDateTime } from '@/shared/lib/format-fr'
import { ipcErrorMessage, isIpcData } from '@/shared/lib/ipc-error'

import { AdminRow, AdminRows, AdminSection, useAdminFetch } from './admin-document-layout'

const ACCESS_LABELS: Record<OttoTokenAccess, string> = {
  all: 'Complet',
  push: 'Envoi (push)',
  pull: 'Lecture (pull)'
}

const ACCESS_OPTIONS: readonly SelectOption<OttoTokenAccess>[] = [
  {
    value: 'all',
    label: 'Complet (push + pull)',
    description: 'Autorise l’envoi otto push, la lecture /otto et otto pull.'
  },
  {
    value: 'push',
    label: 'Envoi uniquement (push)',
    description: 'Limite le jeton à l’ingestion Core Data HLM et aux annexes.'
  },
  {
    value: 'pull',
    label: 'Lecture uniquement (pull)',
    description: 'Autorise otto pull, l’API /otto, les documents validés et otto ack.'
  }
]

function fmtTs(iso: string | null) {
  return !iso ? 'Jamais' : Number.isNaN(Date.parse(iso)) ? '—' : formatDateTime(iso)
}

export function OttoTokensCard({ url }: { url: string }) {
  const fieldId = useId()
  const {
    data: tokens,
    error: loadError,
    setData: setTokens
  } = useAdminFetch(() => serverApi.listOttoTokens({ url }), url)
  const [name, setName] = useState('')
  const [access, setAccess] = useState<OttoTokenAccess>('all')
  const [state, setState] = useState({
    creating: false,
    createError: '',
    createdToken: null as string | null
  })
  const [revoking, setRevoking] = useState<OttoTokenSummary | null>(null)

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    setState((s) => ({ ...s, creating: true, createError: '' }))
    const res = await serverApi.createOttoToken({ url, name: trimmed, access })
    const err = ipcErrorMessage(res, 'Impossible de joindre le serveur.')
    if (err || !isIpcData(res))
      return setState((s) => ({
        ...s,
        creating: false,
        createError: err ?? 'Impossible de joindre le serveur.'
      }))
    setName('')
    setAccess('all')
    setState((s) => ({ ...s, creating: false, createdToken: res.data.token }))
    setTokens((prev) => [res.data.summary, ...(prev ?? [])])
  }

  async function confirmRevoke() {
    if (!revoking) return
    if (!(await serverApi.revokeOttoToken({ url, id: revoking.id }))) {
      return void toast.add({
        title: 'Impossible de révoquer ce jeton.',
        type: 'error'
      })
    }
    setTokens((prev) => (prev ?? []).filter((item) => item.id !== revoking.id))
    setRevoking(null)
  }

  return (
    <>
      <AdminSection id="otto" title="OTTO" spaced>
        <AdminRows>
          <AdminRow
            title="Point d’accès"
            htmlFor={`${fieldId}-url`}
            description="Cible utilisée par otto push (ingestion Core Data HLM et annexes) et otto pull (extraction des tables, activités et documents validés)."
          >
            <CopyableInput
              id={`${fieldId}-url`}
              value={`${url.replace(/\/+$/, '')}/otto`}
              ariaLabel="Adresse d’accès OTTO"
              copyLabel="Copier l’adresse OTTO"
            />
          </AdminRow>
        </AdminRows>
        {loadError ? <FieldError>{loadError}</FieldError> : null}
        {tokens === null && !loadError ? (
          <div className="flex justify-center py-4">
            <Spinner />
          </div>
        ) : !tokens?.length ? (
          <FieldDescription>Aucun jeton OTTO actif.</FieldDescription>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['Nom', 'Accès', 'Préfixe', 'Créé le', 'Dernière utilisation'].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tokens.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>{t.name}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{ACCESS_LABELS[t.access]}</Badge>
                  </TableCell>
                  <TableCell>
                    <span className="tabular-nums">{t.prefix}…</span>
                  </TableCell>
                  <TableCell>
                    <span className="tabular-nums">{fmtTs(t.createdAt)}</span>
                  </TableCell>
                  <TableCell>
                    <span className="tabular-nums">{fmtTs(t.lastUsedAt)}</span>
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Révoquer ${t.name}`}
                      onClick={() => setRevoking(t)}
                    >
                      <Trash2 />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <form onSubmit={(e) => void handleCreate(e)}>
          <AdminRows>
            <AdminRow title="Nom" htmlFor={`${fieldId}-name`}>
              <Input
                id={`${fieldId}-name`}
                value={name}
                maxLength={100}
                placeholder="Ex. Ordonnanceur ERP quotidien"
                spellCheck={false}
                onChange={(e) => setName(e.target.value)}
              />
            </AdminRow>
            <AdminRow
              title="Accès"
              htmlFor={`${fieldId}-access`}
              description="Un jeton est limité au périmètre choisi sur /otto et n’autorise jamais l’administration."
            >
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <SelectField
                    id={`${fieldId}-access`}
                    value={access}
                    items={ACCESS_OPTIONS}
                    disabled={state.creating}
                    className="flex-1"
                    onValueChange={setAccess}
                  />
                  <Button type="submit" disabled={state.creating || !name.trim()}>
                    {state.creating ? <Spinner data-icon="inline-start" /> : null}
                    Créer
                  </Button>
                </div>
                {state.createError ? <FieldError>{state.createError}</FieldError> : null}
              </div>
            </AdminRow>
            {state.createdToken ? (
              <AdminRow
                title="Jeton généré (affiché une seule fois)"
                htmlFor={`${fieldId}-secret`}
                description="Enregistrez ce jeton dans un fichier restreint (OTTO_TOKEN_FILE) avant de quitter cette page : seul son empreinte SHA-512 est conservée côté serveur."
              >
                <CopyableInput
                  id={`${fieldId}-secret`}
                  value={state.createdToken}
                  ariaLabel="Jeton OTTO généré"
                  copyLabel="Copier le jeton OTTO"
                />
              </AdminRow>
            ) : null}
          </AdminRows>
        </form>
      </AdminSection>
      <ConfirmDialog
        open={revoking !== null}
        title="Révoquer le jeton OTTO"
        description={
          revoking
            ? `Le jeton « ${revoking.name} » (${revoking.prefix}…) sera révoqué immédiatement. Tout script qui l’utilise sera refusé.`
            : ''
        }
        confirmLabel="Révoquer"
        confirmVariant="destructive"
        onCancel={() => setRevoking(null)}
        onConfirm={() => void confirmRevoke()}
      />
    </>
  )
}
