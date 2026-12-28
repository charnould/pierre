import type { UserPrincipal } from '@pierre/shared/users'
import { lazy, Suspense, useEffect, useState } from 'react'

import { serverApi } from '@/shared/api'
import {
  DocumentPageShell,
  SettingsRows,
  SettingsSection
} from '@/shared/components/document-layout'
import { Button } from '@/shared/components/ui/button'
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/shared/components/ui/field'
import {
  type AdminRequestTarget,
  consumeSetupRequest,
  useSetupRequest
} from '@/shared/lib/open-setup'
import { cn } from '@/shared/lib/utils'

import { ConversationsPanel } from './components/conversations-panel'
import { KnowledgePanel } from './components/knowledge-panel'
import { ProvidersPanel } from './components/providers-panel'
import { ENTRIES, type EntryId, SetupPanel } from './components/setup-panel'
import { StoredMark } from './components/stored-mark'
import { UsersPanel } from './components/users-panel'

const StatisticsPanel = lazy(() =>
  import('./components/statistics-panel').then((m) => ({
    default: m.StatisticsPanel
  }))
)

type StaticId = 'users' | 'knowledge' | 'conversations' | 'statistics' | 'providers'
type Screen = StaticId | EntryId
type EntryRow = {
  id: Screen
  label: string
  hint: string
  action: string
  ready?: boolean
}

const ACCESS: readonly EntryRow[] = [
  {
    id: 'users',
    label: 'Utilisateurs',
    hint: 'Gérer qui peut se connecter à l’application, ses modules et profils métier, et qui est administrateur.',
    action: 'Gérer les utilisateurs'
  },
  {
    id: 'knowledge',
    label: 'Encyclopédie',
    hint: 'Importer les sources Core Data HLM, documents et tableurs, et régler leur visibilité (Public, Interne, Restreint).',
    action: "Gérer l'encyclopédie"
  },
  {
    id: 'conversations',
    label: 'Conversations',
    hint: "Consulter les conversations entre les utilisateurs, clients, locataires et les agents pour identifier les éventuels manques de l'encyclopédie ou manques dans les prompts système de l'agent.",
    action: 'Consulter les conversations'
  },
  {
    id: 'statistics',
    label: 'Statistiques',
    hint: "Suivre l'activité de l'instance par brique produit, la consommation IA en euros et en jetons, ainsi que le journal des traitements.",
    action: 'Consulter les statistiques'
  }
]
const PROVIDERS: readonly EntryRow[] = [
  {
    id: 'providers',
    label: 'Prestataires',
    hint: "Paramétrer le nom de l'agent à travers l'application, le fuseau horaire, le modèle de langage par défaut (BYOK) et les prestataires de communication (BYOP : RCS/SMS, email, courrier postal et signature électronique).",
    action: 'Paramétrer'
  }
]
const REQUEST_SCREEN: Record<AdminRequestTarget, Screen> = {
  chatbot: 'chatbots/default',
  tickets: 'tickets',
  repayment: 'repayment',
  about: 'about/AGENTS.md',
  knowledge: 'knowledge'
}

export function AdministrationView(p: {
  hidden: boolean
  url: string
  user: UserPrincipal
  onHome: () => void
  onCurrentUserPasswordChange: () => Promise<void>
  onUserChange: (user: UserPrincipal) => void
}) {
  const request = useSetupRequest()
  const [screen, setScreen] = useState<Screen | null>(null)
  const [convId, setConvId] = useState<string | null>(null)
  const [ready, setReady] = useState<Record<string, boolean> | null>(null)
  const current = request ? REQUEST_SCREEN[request] : screen

  function leave() {
    if (current === 'conversations' && convId) return setConvId(null)
    if (request) consumeSetupRequest()
    setConvId(null)
    setScreen(null)
  }

  useEffect(() => {
    if (current !== null || !p.url) return
    let cancelled = false
    void (serverApi.getAdminSetup({ url: p.url }) ?? Promise.resolve(null)).then((res) => {
      if (!cancelled && res) setReady(res.ready)
    })
    return () => {
      cancelled = true
    }
  }, [current, p.url])

  const panel =
    current === 'users' ? (
      <UsersPanel
        url={p.url}
        user={p.user}
        onBack={leave}
        onCurrentUserPasswordChange={p.onCurrentUserPasswordChange}
        onUserChange={p.onUserChange}
      />
    ) : current === 'knowledge' ? (
      <KnowledgePanel url={p.url} onBack={leave} />
    ) : current === 'conversations' ? (
      <ConversationsPanel url={p.url} conversationId={convId} onBack={leave} onOpen={setConvId} />
    ) : current === 'statistics' ? (
      <Suspense fallback={null}>
        <StatisticsPanel url={p.url} onBack={leave} />
      </Suspense>
    ) : current === 'providers' ? (
      <ProvidersPanel url={p.url} moduleIds={p.user.moduleIds} onBack={leave} />
    ) : current ? (
      <SetupPanel url={p.url} entryId={current} onBack={leave} />
    ) : null

  const groups: ReadonlyArray<readonly [string, string, readonly EntryRow[]]> = [
    ['access', 'Accès et suivi', ACCESS],
    ['providers', 'Prestataires', PROVIDERS],
    [
      'modules',
      'Modules',
      ENTRIES.map((e) => ({
        id: e.id,
        label: e.label,
        hint: e.hint,
        action: 'Paramétrer',
        ready: ready ? ready[e.id] === true : undefined
      }))
    ]
  ]

  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        p.hidden ? 'hidden' : 'flex'
      )}
    >
      {panel ?? (
        <DocumentPageShell title="Administration" onBack={p.onHome}>
          <nav aria-label="Administration" className="flex flex-col gap-4">
            {groups.map(([gid, title, rows]) => (
              <SettingsSection key={gid} id={`admin-group-${gid}`} title={title}>
                <SettingsRows>
                  {rows.map((row) => (
                    <Field key={row.id} orientation="horizontal" data-admin-entry={row.id}>
                      <FieldContent>
                        <FieldLabel>{row.label}</FieldLabel>
                        <FieldDescription>{row.hint}</FieldDescription>
                      </FieldContent>
                      <div className="flex items-center justify-end gap-2">
                        {row.ready !== undefined ? (
                          <StoredMark
                            stored={row.ready}
                            name={row.ready ? 'Paramétré' : 'À paramétrer'}
                          />
                        ) : null}
                        <Button
                          type="button"
                          variant="outline"
                          aria-label={`${row.action} ${row.label}`}
                          onClick={() => setScreen(row.id)}
                        >
                          {row.action}
                        </Button>
                      </div>
                    </Field>
                  ))}
                </SettingsRows>
              </SettingsSection>
            ))}
          </nav>
        </DocumentPageShell>
      )}
    </div>
  )
}
