import type { OttoTokenSummary } from '@pierre/shared/otto-tokens'
import { Copy, Trash2 } from 'lucide-react'
import { type FormEvent, useEffect, useId, useState } from 'react'

import { serverApi } from '@/shared/api'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/shared/components/ui/dialog'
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
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput
} from '@/shared/components/ui/input-group'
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

type OttoTokensDialogProps = {
  url: string
  onClose: () => void
}

const dateFormatter = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
})

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Jamais'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date)
}

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast.add({ title: 'Copié', type: 'success' })
  } catch {
    toast.add({ title: 'Copie impossible', type: 'error' })
  }
}

export function OttoTokensDialog({ url, onClose }: OttoTokensDialogProps) {
  const fieldId = useId()
  const ottoUrl = `${url.replace(/\/+$/, '')}/otto`
  const [tokens, setTokens] = useState<OttoTokenSummary[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  const [createdToken, setCreatedToken] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<OttoTokenSummary | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const response = await serverApi.listOttoTokens({ url })
      if (cancelled) return
      if (!response) {
        setLoadError('Impossible de joindre le serveur.')
        setTokens([])
        return
      }
      if ('error' in response) {
        setLoadError(response.error.message)
        setTokens([])
        return
      }
      setLoadError('')
      setTokens(response.data)
    })()
    return () => {
      cancelled = true
    }
  }, [url])

  async function handleCreate(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    setCreating(true)
    setCreateError('')
    const response = await serverApi.createOttoToken({ url, name: trimmed })
    setCreating(false)
    if (!response) {
      setCreateError('Impossible de joindre le serveur.')
      return
    }
    if ('error' in response) {
      setCreateError(response.error.message)
      return
    }
    setName('')
    setCreatedToken(response.data.token)
    setTokens((prev) => [response.data.summary, ...(prev ?? [])])
  }

  async function confirmRevoke() {
    if (!revoking) return
    const target = revoking
    const ok = await serverApi.revokeOttoToken({ url, id: target.id })
    if (!ok) {
      toast.add({ title: 'Impossible de révoquer ce jeton.', type: 'error' })
      return
    }
    setTokens((prev) => (prev ?? []).filter((item) => item.id !== target.id))
    setRevoking(null)
  }

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent viewport="form" className="overflow-y-auto sm:max-w-2xl" showCloseButton>
          <DialogHeader>
            <DialogTitle>Jetons OTTO</DialogTitle>
          </DialogHeader>

          <FieldGroup>
            <FieldSet>
              <FieldLegend>Point d’accès</FieldLegend>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor={`${fieldId}-url`}>Adresse d’ingestion</FieldLabel>
                  <InputGroup>
                    <InputGroupInput
                      id={`${fieldId}-url`}
                      mono
                      readOnly
                      value={ottoUrl}
                      aria-label="Adresse d’ingestion OTTO"
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        type="button"
                        size="icon-xs"
                        aria-label="Copier l’adresse OTTO"
                        onClick={() => void copyText(ottoUrl)}
                      >
                        <Copy />
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                  <FieldDescription>
                    Cible utilisée par otto push pour envoyer les lots Core Data HLM et les fichiers
                    annexes.
                  </FieldDescription>
                </Field>
              </FieldGroup>
            </FieldSet>

            <FieldSet>
              <FieldLegend>Créer un jeton</FieldLegend>
              <form onSubmit={(event) => void handleCreate(event)}>
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor={`${fieldId}-name`}>Nom</FieldLabel>
                    <div className="flex items-center gap-2">
                      <Input
                        id={`${fieldId}-name`}
                        value={name}
                        maxLength={100}
                        placeholder="Ex. Ordonnanceur ERP quotidien"
                        onChange={(event) => setName(event.target.value)}
                      />
                      <Button type="submit" disabled={creating || !name.trim()}>
                        {creating ? <Spinner /> : null}
                        Créer
                      </Button>
                    </div>
                    <FieldDescription>
                      Un jeton donne uniquement accès à l’envoi vers /otto, jamais à
                      l’administration.
                    </FieldDescription>
                    {createError ? <FieldError>{createError}</FieldError> : null}
                  </Field>

                  {createdToken ? (
                    <Field>
                      <FieldLabel htmlFor={`${fieldId}-secret`}>
                        Jeton généré (affiché une seule fois)
                      </FieldLabel>
                      <InputGroup>
                        <InputGroupInput
                          id={`${fieldId}-secret`}
                          mono
                          readOnly
                          value={createdToken}
                          aria-label="Jeton OTTO généré"
                        />
                        <InputGroupAddon align="inline-end">
                          <InputGroupButton
                            type="button"
                            size="icon-xs"
                            aria-label="Copier le jeton OTTO"
                            onClick={() => void copyText(createdToken)}
                          >
                            <Copy />
                          </InputGroupButton>
                        </InputGroupAddon>
                      </InputGroup>
                      <FieldDescription>
                        Enregistrez ce jeton dans un fichier restreint (OTTO_TOKEN_FILE) avant de
                        fermer cette fenêtre : seul son empreinte SHA-512 est conservée côté
                        serveur.
                      </FieldDescription>
                    </Field>
                  ) : null}
                </FieldGroup>
              </form>
            </FieldSet>

            <FieldSet>
              <FieldLegend>Jetons actifs</FieldLegend>
              {loadError ? <FieldError>{loadError}</FieldError> : null}
              {tokens === null ? (
                <div className="flex justify-center py-4">
                  <Spinner />
                </div>
              ) : tokens.length === 0 ? (
                <FieldDescription>Aucun jeton OTTO actif.</FieldDescription>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nom</TableHead>
                      <TableHead>Préfixe</TableHead>
                      <TableHead>Créé le</TableHead>
                      <TableHead>Dernière utilisation</TableHead>
                      <TableHead>
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tokens.map((token) => (
                      <TableRow key={token.id}>
                        <TableCell>{token.name}</TableCell>
                        <TableCell>
                          <code className="font-mono text-xs">{token.prefix}…</code>
                        </TableCell>
                        <TableCell>
                          <span className="tabular-nums">{formatTimestamp(token.createdAt)}</span>
                        </TableCell>
                        <TableCell>
                          <span className="tabular-nums">{formatTimestamp(token.lastUsedAt)}</span>
                        </TableCell>
                        <TableCell>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Révoquer ${token.name}`}
                            onClick={() => setRevoking(token)}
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
          </FieldGroup>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Fermer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
