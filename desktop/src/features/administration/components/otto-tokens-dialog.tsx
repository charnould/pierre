import type { OttoTokenSummary } from '@pierre/shared/otto-tokens'
import { Trash2 } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'

import { serverApi } from '@/shared/api'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { CopyableInput } from '@/shared/components/form-fields'
import { Button } from '@/shared/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet
} from '@/shared/components/ui/field'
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

import { AdminFormDialog, useAdminFetch } from './admin-document-layout'

function fmtTs(iso: string | null) {
  return !iso ? 'Jamais' : Number.isNaN(Date.parse(iso)) ? '—' : formatDateTime(iso)
}

export function OttoTokensDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const fieldId = useId()
  const {
    data: tokens,
    error: loadError,
    setData: setTokens
  } = useAdminFetch(() => serverApi.listOttoTokens({ url }), url)
  const [name, setName] = useState('')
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
    const res = await serverApi.createOttoToken({ url, name: trimmed })
    const err = ipcErrorMessage(res, 'Impossible de joindre le serveur.')
    if (err || !isIpcData(res))
      return setState((s) => ({
        ...s,
        creating: false,
        createError: err ?? 'Impossible de joindre le serveur.'
      }))
    setName('')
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
      <AdminFormDialog title="Jetons OTTO" onClose={onClose}>
        <FieldSet>
          <FieldLegend>Point d’accès</FieldLegend>
          <Field>
            <FieldLabel htmlFor={`${fieldId}-url`}>Point d’accès OTTO</FieldLabel>
            <CopyableInput
              id={`${fieldId}-url`}
              value={`${url.replace(/\/+$/, '')}/otto`}
              ariaLabel="Adresse d’accès OTTO"
              copyLabel="Copier l’adresse OTTO"
            />
            <FieldDescription>
              Cible utilisée par otto push (ingestion Core Data HLM et annexes) et otto pull
              (extraction des tables, activités et documents validés).
            </FieldDescription>
          </Field>
        </FieldSet>
        <FieldSet>
          <FieldLegend>Créer un jeton</FieldLegend>
          <form onSubmit={(e) => void handleCreate(e)}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={`${fieldId}-name`}>Nom</FieldLabel>
                <div className="flex items-center gap-2">
                  <Input
                    id={`${fieldId}-name`}
                    value={name}
                    maxLength={100}
                    placeholder="Ex. Ordonnanceur ERP quotidien"
                    onChange={(e) => setName(e.target.value)}
                  />
                  <Button type="submit" disabled={state.creating || !name.trim()}>
                    {state.creating ? <Spinner /> : null}Créer
                  </Button>
                </div>
                <FieldDescription>
                  Un jeton autorise les opérations /otto (envoi otto push et lecture/synchronisation
                  otto pull), jamais l’administration.
                </FieldDescription>
                {state.createError ? <FieldError>{state.createError}</FieldError> : null}
              </Field>
              {state.createdToken ? (
                <Field>
                  <FieldLabel htmlFor={`${fieldId}-secret`}>
                    Jeton généré (affiché une seule fois)
                  </FieldLabel>
                  <CopyableInput
                    id={`${fieldId}-secret`}
                    value={state.createdToken}
                    ariaLabel="Jeton OTTO généré"
                    copyLabel="Copier le jeton OTTO"
                  />
                  <FieldDescription>
                    Enregistrez ce jeton dans un fichier restreint (OTTO_TOKEN_FILE) avant de fermer
                    cette fenêtre : seul son empreinte SHA-512 est conservée côté serveur.
                  </FieldDescription>
                </Field>
              ) : null}
            </FieldGroup>
          </form>
        </FieldSet>
        <FieldSet>
          <FieldLegend>Jetons actifs</FieldLegend>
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
                  {['Nom', 'Préfixe', 'Créé le', 'Dernière utilisation'].map((h) => (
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
                      <code className="font-mono text-xs">{t.prefix}…</code>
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
        </FieldSet>
      </AdminFormDialog>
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
