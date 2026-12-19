import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test'

import { emptyRepaymentCaseFile, splitRepaymentCaseFile } from '@pierre/shared/repayment-case-file'
import { mockServerApi, setupDesktopTestDom } from '@test/dom-harness'
import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import type {
  Activity,
  ChangeActivity,
  NoteActivity,
  OutboundMessageActivity,
  RepaymentCaseFileActivity,
  TaskActivity
} from '@/shared/types/activities'

let restoreApi: (() => void) | undefined

afterEach(() => {
  restoreApi?.()
  restoreApi = undefined
})

setupDesktopTestDom()
beforeAll(() => {
  loadCustomizationFixture()
})

const baseActivity = {
  threadId: null,
  module: 'impayes' as const,
  id_lot: null,
  id_reclamation: null,
  updatedAt: null,
  updatedBy: null,
  dueOn: null,
  channel: null,
  recipient: null,
  mentions: [],
  idempotencyKey: null,
  externalId: null
}

async function verifyEscapeClose(embedded: boolean) {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { Drawer, DrawerContent } = await import('@/shared/components/ui/drawer')
  const { RepaymentTenantDrawer } = await import('./repayment-tenant-drawer')
  const onOpenChange = mock((_open: boolean) => {})

  restoreApi?.()
  restoreApi = mockServerApi({
    getRepaymentTimeline: () => new Promise(() => {})
  })

  const drawer = (
    <RepaymentTenantDrawer
      url="https://drawer-close.test"
      userLogin="alice"
      open
      onOpenChange={onOpenChange}
      sheetOpenToken={1}
      embedded={embedded}
      tenant={{
        id_client: 'CLI-1',
        id_bail: 'LOC-1',
        solde_locataire: 100
      }}
      onAddNote={() => ({ ok: true })}
      onAdvancementChange={() => true}
      onTagsChange={() => true}
      onCreateCaseFile={() => {}}
    />
  )

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(
      embedded ? (
        <Drawer open onOpenChange={onOpenChange} swipeDirection="right">
          <DrawerContent variant="inspector">{drawer}</DrawerContent>
        </Drawer>
      ) : (
        drawer
      )
    )
    await new Promise((resolve) => window.setTimeout(resolve, 100))
  })

  try {
    expect(document.querySelector('button[aria-label="Fermer le dossier"]')).toBeNull()
    const popup = document.querySelector<HTMLElement>('[data-slot="drawer-popup"]')
    expect(popup).not.toBeNull()

    await act(async () => {
      popup?.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      )
      await new Promise((resolve) => window.setTimeout(resolve, 50))
    })

    expect(onOpenChange).toHaveBeenCalledTimes(1)
    expect(onOpenChange.mock.calls[0]?.[0]).toBe(false)
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
  }
}

function gestionnaireActivity(handle: string): ChangeActivity {
  return {
    ...baseActivity,
    id: 1,
    type: 'changement',
    status: null,
    targetRef: 'LOC-GESTIONNAIRE',
    id_client: null,
    id_bail: 'LOC-GESTIONNAIRE',
    occurredAt: '2026-08-08T18:00:00Z',
    author: '@alice',
    subject: 'referents',
    content: null,
    details: { avant: null, apres: [handle] }
  }
}

function tagActivity(tags: string[]): ChangeActivity {
  return {
    ...baseActivity,
    id: 3,
    type: 'changement',
    status: null,
    targetRef: 'LOC-GESTIONNAIRE',
    id_client: null,
    id_bail: 'LOC-GESTIONNAIRE',
    occurredAt: '2026-08-09T18:00:00Z',
    author: '@alice',
    subject: 'etiquettes',
    content: null,
    details: { avant: [], apres: tags }
  }
}

async function verifyGestionnaire(
  activities: Activity[],
  expectedDisplay: string,
  expectedTitle?: string
) {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { Drawer, DrawerContent } = await import('@/shared/components/ui/drawer')
  const { RepaymentTenantDrawer } = await import('./repayment-tenant-drawer')

  restoreApi?.()
  restoreApi = mockServerApi({
    getRepaymentTimeline: (async () => ({
      data: {
        movements: [],
        notifications: activities,
        openActionEvents: activities.filter(
          (activity) => activity.type === 'tache' && activity.status === 'ouvert'
        )
      },
      errors: { movements: false, notifications: false, openActions: false }
    })) as never
  })

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => {
      root.render(
        <Drawer open onOpenChange={() => {}} swipeDirection="right">
          <DrawerContent>
            <RepaymentTenantDrawer
              url={`https://gestionnaire-${expectedDisplay}.test`}
              userLogin="alice"
              open
              onOpenChange={() => {}}
              sheetOpenToken={1}
              embedded
              tenant={{
                id_client: 'CLI-GESTIONNAIRE',
                id_bail: 'LOC-GESTIONNAIRE',
                solde_locataire: 100
              }}
              onAddNote={() => ({ ok: true })}
              onAdvancementChange={() => true}
              onTagsChange={() => true}
              onCreateCaseFile={() => {}}
            />
          </DrawerContent>
        </Drawer>
      )
      await new Promise((resolve) => window.setTimeout(resolve, 100))
    })

    const label = [...document.querySelectorAll('span')].find(
      (element) => element.textContent === 'Référent'
    )
    expect(label?.parentElement?.textContent).toContain(expectedDisplay)
    if (expectedTitle) {
      expect(label?.parentElement?.querySelector(`[title="${expectedTitle}"]`)).not.toBeNull()
    }
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
  }
}

describe('RepaymentTenantDrawer dismissal', () => {
  test('closes the standalone drawer via Escape without a close button', async () => {
    await verifyEscapeClose(false)
  })

  test('closes the embedded notifications drawer via Escape without a close button', async () => {
    await verifyEscapeClose(true)
  })
})

describe('RepaymentTenantDrawer shell', () => {
  test('animates from its closed state and uses a floating shell', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { RepaymentTenantDrawer } = await import('./repayment-tenant-drawer')

    restoreApi?.()
    restoreApi = mockServerApi({
      getRepaymentTimeline: () => new Promise(() => {})
    })

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const originalRequestAnimationFrame = globalThis.requestAnimationFrame
    const originalWindowRequestAnimationFrame: typeof window.requestAnimationFrame = Reflect.get(
      window,
      'requestAnimationFrame'
    )
    let animationFrameId = 0
    const holdAnimationFrame = () => ++animationFrameId
    globalThis.requestAnimationFrame = holdAnimationFrame
    window.requestAnimationFrame = holdAnimationFrame

    try {
      await act(async () => {
        root.render(
          <RepaymentTenantDrawer
            url="https://drawer-shell.test"
            userLogin="alice"
            open={false}
            onOpenChange={() => {}}
            sheetOpenToken={0}
            tenant={null}
            onAddNote={() => ({ ok: true })}
            onAdvancementChange={() => true}
            onTagsChange={() => true}
            onCreateCaseFile={() => {}}
          />
        )
      })

      await act(async () => {
        root.render(
          <RepaymentTenantDrawer
            url="https://drawer-shell.test"
            userLogin="alice"
            open
            onOpenChange={() => {}}
            sheetOpenToken={1}
            tenant={{
              id_client: 'CLI-SHELL',
              id_bail: 'LOC-SHELL',
              solde_locataire: 100
            }}
            onAddNote={() => ({ ok: true })}
            onAdvancementChange={() => true}
            onTagsChange={() => true}
            onCreateCaseFile={() => {}}
          />
        )
      })

      const popup = document.querySelector<HTMLElement>('[data-slot="drawer-popup"]')
      expect(popup).not.toBeNull()
      expect(popup?.classList.contains('[--drawer-bleed-background:transparent]')).toBe(true)
      expect(popup?.classList.contains('[--drawer-inset:1rem]')).toBe(true)
      expect(popup?.classList.contains('rounded-md')).toBe(true)
      expect(popup?.classList.contains('rounded-l-xl')).toBe(false)
      expect(popup?.classList.contains('border')).toBe(true)
      expect(popup?.classList.contains('bg-background')).toBe(true)
      expect(popup?.classList.contains('shadow-md')).toBe(true)
      expect(popup?.classList.contains('transition-[transform,opacity]')).toBe(true)
      expect(popup?.classList.contains('transition-[transform,height,opacity,filter]')).toBe(false)
      expect(popup?.dataset.drawerVariant).toBe('inspector')
      expect(popup?.className).toContain('top-(--titlebar-height)')
      expect(document.querySelector('[data-slot="drawer-viewport"]')?.className).toContain(
        'top-(--titlebar-height)'
      )
      expect(
        popup?.classList.contains('data-[swipe-axis=x]:sm:[--drawer-content-width:60rem]')
      ).toBe(true)
      expect(popup?.querySelector('[data-inspector-motion]')).toBeNull()
      const title = popup?.querySelector('[data-slot="drawer-title"]')
      expect(title?.textContent).toBe('CLI-SHELL · LOC-SHELL')
      expect(title?.classList.contains('sr-only')).toBe(true)
    } finally {
      globalThis.requestAnimationFrame = originalRequestAnimationFrame
      window.requestAnimationFrame = originalWindowRequestAnimationFrame

      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  })
})

describe('RepaymentTenantDrawer top card', () => {
  test('affiche le gestionnaire affecté', async () => {
    await verifyGestionnaire([gestionnaireActivity('@cdubois')], 'Cdubois', '@cdubois')
  })

  test('affiche explicitement l’absence de gestionnaire', async () => {
    await verifyGestionnaire([], 'Non affecté')
  })

  test('ordonne les métadonnées Dette, Identité et Pilotage dans le contexte', async () => {
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [
      completedActionActivity(4),
      {
        ...tagActivity(['décès', '+65 ans']),
        targetRef: 'LOC-NOTES',
        id_bail: 'LOC-NOTES'
      }
    ])
    try {
      const context = document.querySelector('[data-inspector-context]')
      const labels = [...(context?.querySelectorAll('[data-context-label]') ?? [])].map(
        (el) => el.textContent
      )
      expect(labels).toEqual([
        'Dette',
        'Client',
        'Locataire',
        'Courriel',
        'Téléphone',
        'Référent',
        'Dernière action'
      ])
      const classement = context?.querySelector('[aria-label="Classement"]')
      expect(classement?.textContent).toContain('Classement')
      expect(classement?.textContent).toContain('Non traités')
      expect(classement?.textContent).toContain('décès')
      expect(classement?.textContent).toContain('+65 ans')
    } finally {
      await cleanup()
    }
  })

  test('n’affiche pas un tag hors configuration dans le contexte', async () => {
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [
      {
        ...tagActivity(['décès', 'inconnu']),
        targetRef: 'LOC-NOTES',
        id_bail: 'LOC-NOTES'
      }
    ])
    try {
      const context = document.querySelector('[data-inspector-context]')?.textContent ?? ''
      expect(context).toContain('décès')
      expect(context).not.toContain('inconnu')
    } finally {
      await cleanup()
    }
  })

  test('affiche uniquement la phase dans Classement s’il n’y a aucun tag', async () => {
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [])
    try {
      const classement = document.querySelector('[aria-label="Classement"]')
      expect(classement?.textContent).toContain('Classement')
      expect(classement?.textContent).toContain('Non traités')
      expect(classement?.querySelectorAll('[data-slot="badge"]')).toHaveLength(1)
    } finally {
      await cleanup()
    }
  })

  test('montre la tendance de dette par une flèche, sans graphique', async () => {
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [])
    try {
      expect(document.querySelector('[aria-label="Dette en hausse"]')).not.toBeNull()
      expect(document.body.innerHTML).not.toContain('recharts')
      expect(document.body.innerHTML).not.toContain('sparkline')
    } finally {
      await cleanup()
    }
  })

  test('aligne le snapshot dans une seule card Contexte, sans date de bail', async () => {
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [])
    try {
      const body = document.body.textContent ?? ''
      expect(body).toContain('CLI-NOTES · LOC-NOTES')
      expect(body).toContain('Classement')
      expect(body).toContain('Référent')
      expect(body).toContain('Courriel')
      expect(body).toContain('Téléphone')
      expect(body).toMatch(/1[\s\u00a0\u202f]?000\s?€/)
      expect([...document.querySelectorAll('span')].some((el) => el.textContent === 'Dette')).toBe(
        true
      )
      expect(body).not.toContain('Locataire depuis')
      expect(body).not.toContain('01/09/2023')
    } finally {
      await cleanup()
    }
  })

  test('ouvre la discussion directement sur la note', async () => {
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [], undefined, 'note')
    try {
      const present = document.querySelector('[data-inspector-pane="present"]')
      expect(present?.textContent).toContain('Ajouter une note')
      expect(present?.textContent).toContain('Ajouter')
      expect(present?.textContent).not.toContain('Créer une tâche')
    } finally {
      await cleanup()
    }
  })

  test('sépare le présent et l’historique en deux colonnes', async () => {
    const own = noteActivity(1, '@alice', 'Mon commentaire')
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [own])
    try {
      const present = document.querySelector('[data-inspector-pane="present"]')
      const history = document.querySelector('[data-inspector-pane="history"]')
      expect(present).not.toBeNull()
      expect(history).not.toBeNull()
      expect(present?.textContent).toContain('Classement')
      expect(present?.textContent).toContain('Ajouter une note')
      expect(present?.textContent).toContain('Créer un plan d’apurement')
      expect(history?.textContent).toContain('Mon commentaire')
      expect(history?.textContent).not.toContain('Ajouter une note')
      expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull()
    } finally {
      await cleanup()
    }
  })

  test('monte l’historique par tranche au lieu de tout afficher', async () => {
    const previousObserver = globalThis.IntersectionObserver
    class SilentObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.IntersectionObserver = SilentObserver as unknown as typeof IntersectionObserver
    const notes = Array.from({ length: 40 }, (_, index) =>
      noteActivity(index + 1, '@bob', `Note ${index + 1}`)
    )
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', notes)
    try {
      const text = document.body.textContent ?? ''
      const visibleNotes = Array.from({ length: 40 }, (_, index) => index + 1).filter((id) =>
        new RegExp(`Note ${id}(?!\\d)`).test(text)
      )
      expect(document.querySelectorAll('[data-activity-id]')).toHaveLength(30)
      expect(visibleNotes).toHaveLength(30)
    } finally {
      await cleanup()
      if (previousObserver === undefined) {
        delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
      } else {
        globalThis.IntersectionObserver = previousObserver
      }
    }
  })
})

function planActivity(id: number, author: string): RepaymentCaseFileActivity {
  const caseFile = emptyRepaymentCaseFile()
  const { details, contenu } = splitRepaymentCaseFile(caseFile)
  return {
    ...baseActivity,
    id,
    type: 'dossier_impayes',
    status: 'brouillon',
    targetRef: 'LOC-NOTES',
    id_client: 'CLI-NOTES',
    id_bail: 'LOC-NOTES',
    occurredAt: '2026-08-19T20:00:00Z',
    author,
    subject: 'Plan d’apurement',
    content: contenu,
    details,
    caseFile
  }
}

function noteActivity(id: number, author: string, content: string): NoteActivity {
  return {
    ...baseActivity,
    id,
    type: 'note',
    status: null,
    targetRef: 'LOC-NOTES',
    id_client: 'CLI-NOTES',
    id_bail: 'LOC-NOTES',
    occurredAt: '2026-08-09T12:00:00Z',
    author,
    subject: null,
    content,
    details: null
  }
}

function openActionActivity(id: number, overrides: Partial<TaskActivity> = {}): TaskActivity {
  return {
    ...baseActivity,
    id,
    type: 'tache',
    status: 'ouvert',
    targetRef: 'LOC-NOTES',
    id_client: 'CLI-NOTES',
    id_bail: 'LOC-NOTES',
    occurredAt: '2026-08-20T12:00:00Z',
    author: '@alice',
    dueOn: '2026-08-25',
    subject: 'Appeler le locataire',
    content: null,
    details: { assignes: ['@alice'] },
    ...overrides
  }
}

function completedActionActivity(id: number): TaskActivity {
  return {
    ...openActionActivity(id),
    status: 'termine',
    occurredAt: '2026-08-22T20:00:00Z',
    updatedAt: '2026-08-22T20:00:00Z'
  }
}

/** Open debt episode used by the drawer snapshot and movement timeline. */
const openDebtMovements = [
  {
    exigible_le: '2026-04-05T09:00:00',
    variation_dette_ttc_en_euros: 500,
    categorie_ecriture: 'loyer_principal'
  },
  {
    exigible_le: '2026-05-05T09:00:00',
    variation_dette_ttc_en_euros: 500,
    categorie_ecriture: 'loyer_principal'
  }
]

async function renderNotesDrawer(
  userLogin: string,
  activities: Activity[],
  tenant: {
    id_client: string
    id_bail: string
    solde_locataire: number
    debut_bail_le?: string
  } = {
    id_client: 'CLI-NOTES',
    id_bail: 'LOC-NOTES',
    solde_locataire: 1000,
    debut_bail_le: '2023-09-01'
  },
  initialComposeMode?: 'note'
) {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { Drawer, DrawerContent } = await import('@/shared/components/ui/drawer')
  const { RepaymentTenantDrawer } = await import('./repayment-tenant-drawer')
  const { invalidateRepaymentTimelineCache } = await import('../lib/repayment-timeline-cache')

  invalidateRepaymentTimelineCache('https://notes-edit.test', tenant.id_client, tenant.id_bail)

  const patchActivity = mock(
    async (params: { id: number; patch: { operation: string; content?: string } }) => {
      const current = activities.find((activity) => activity.id === params.id) ?? activities[0]
      return {
        data: {
          ...current,
          ...(params.patch.operation === 'editNote' && params.patch.content != null
            ? { content: params.patch.content }
            : {})
        }
      }
    }
  )
  const deleteActivity = mock(async () => ({ data: { deleted: true } }))
  const createActivity = mock(async () => ({ data: { id: 99 } }))
  const recordExternalCommunication = mock(async () => ({ data: { id: 99 } }))

  restoreApi?.()
  restoreApi = mockServerApi({
    getRepaymentTimeline: (async () => ({
      data: {
        movements: openDebtMovements,
        notifications: activities,
        openActionEvents: activities.filter(
          (activity) => activity.type === 'tache' && activity.status === 'ouvert'
        )
      },
      errors: { movements: false, notifications: false, openActions: false }
    })) as never,
    patchActivity: patchActivity as never,
    deleteActivity: deleteActivity as never,
    createActivity: createActivity as never,
    recordExternalCommunication: recordExternalCommunication as never
  })

  const host = (nextTenant: typeof tenant) => (
    <Drawer open onOpenChange={() => {}} swipeDirection="right">
      <DrawerContent>
        <RepaymentTenantDrawer
          url="https://notes-edit.test"
          userLogin={userLogin}
          open
          onOpenChange={() => {}}
          sheetOpenToken={1}
          initialComposeMode={initialComposeMode}
          embedded
          tenant={nextTenant}
          onAddNote={() => ({ ok: true })}
          onAdvancementChange={() => true}
          onTagsChange={() => true}
          onCreateCaseFile={() => {}}
          onEditCaseFile={() => {}}
        />
      </DrawerContent>
    </Drawer>
  )

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(host(tenant))
    await new Promise((resolve) => window.setTimeout(resolve, 150))
  })

  return {
    container,
    root,
    act,
    patchActivity,
    deleteActivity,
    createActivity,
    recordExternalCommunication,
    rerender: async (nextTenant: typeof tenant) => {
      await act(async () => {
        root.render(host(nextTenant))
        await new Promise((resolve) => window.setTimeout(resolve, 150))
      })
    },
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  }
}

describe('RepaymentTenantDrawer courriel', () => {
  test('affiche l’action en L2 et replie le corps', async () => {
    const email: OutboundMessageActivity = {
      ...baseActivity,
      id: 21,
      type: 'message_sortant',
      status: 'soumis',
      targetRef: 'LOC-NOTES',
      id_client: 'CLI-NOTES',
      id_bail: 'LOC-NOTES',
      occurredAt: '2026-06-28T17:45:00Z',
      author: '@gregoire',
      recipient: 'caf@example.fr',
      channel: 'email',
      subject: 'Dossier APL',
      content: 'Merci de rétablir le versement.',
      details: { destinataire: 'caf', action: 'Contacter la CAF' }
    }
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [email])
    try {
      const body = document.body.textContent ?? ''
      expect(body).toContain('a envoyé un courriel · Contacter la CAF')
      expect(body).not.toContain('par e-mail')
      expect(body).toContain('Dossier APL')
      expect(body).toContain('Merci de rétablir le versement.')
      expect(body).toContain('De')
      expect(body).toContain('gregoire')
      expect(body).toContain('À')
      expect(body).toContain('caf@example.fr')
      expect(body).not.toContain('Statut')
      expect(body).not.toContain('Afficher la suite')
      const envelope = document.querySelector('[data-slot="timeline-communication"]')
      expect(envelope).not.toBeNull()
      expect(envelope?.querySelector('input[type="checkbox"]')).toBeNull()
      expect(envelope?.querySelector('[data-pill-tone="cobalt"]')?.textContent).toContain(
        'En transit'
      )
    } finally {
      await cleanup()
    }
  })

  test('affiche un courriel importé avec son expéditeur', async () => {
    const imported: OutboundMessageActivity = {
      ...baseActivity,
      id: 22,
      type: 'message_sortant',
      status: 'importe',
      targetRef: 'LOC-NOTES',
      id_client: 'CLI-NOTES',
      id_bail: 'LOC-NOTES',
      occurredAt: '2026-08-27T12:00:00Z',
      author: '@alice',
      recipient: 'Bob <bob@locataire.fr>',
      channel: 'email',
      subject: 'Relance loyer',
      content: 'Merci de régulariser.',
      details: { destinataire: 'locataire' }
    }
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [imported])
    try {
      const body = document.body.textContent ?? ''
      expect(body).toContain('a importé un courriel')
      expect(body).toContain('Relance loyer')
      expect(body).toContain('De')
      expect(body).toContain('alice')
      expect(body).not.toContain('Bob <bob@locataire.fr>')
      expect(body).not.toContain('Envoyé le')
      expect(body).not.toContain('par e-mail')
    } finally {
      await cleanup()
    }
  })

  test('importe un .eml via le sélecteur de fichier', async () => {
    const { act, cleanup, recordExternalCommunication } = await renderNotesDrawer(
      'alice@exemple.fr',
      []
    )
    try {
      const input = document.querySelector<HTMLInputElement>('input[type="file"][accept=".eml"]')
      expect(input).not.toBeNull()
      const file = new File(
        [
          [
            'From: Alice <alice@bailleur.fr>',
            'To: Bob <bob@locataire.fr>',
            'Subject: Relance loyer',
            'Date: Wed, 12 Aug 2026 10:00:00 +0200',
            'Content-Type: text/plain; charset=utf-8',
            '',
            'Merci de régulariser.'
          ].join('\r\n')
        ],
        'mail.eml',
        { type: 'message/rfc822' }
      )
      Object.defineProperty(input, 'files', { configurable: true, value: [file] })
      await act(async () => {
        input?.dispatchEvent(new Event('change', { bubbles: true }))
        await new Promise((resolve) => window.setTimeout(resolve, 80))
      })
      expect(recordExternalCommunication).toHaveBeenCalledTimes(1)
      const firstCall = recordExternalCommunication.mock.calls[0] as unknown as [
        {
          channel?: string
          direction?: string
          module?: string
          targetRef?: string
          recipient?: string
          occurredAt?: string
          content?: { subject?: string; body?: string }
        }
      ]
      expect(firstCall).toBeDefined()
      const payload = firstCall[0]
      expect(payload).toMatchObject({
        channel: 'email',
        direction: 'sortante',
        module: 'impayes',
        targetRef: 'LOC-NOTES',
        occurredAt: '2026-08-12T08:00:00Z',
        recipient: 'Bob <bob@locataire.fr>',
        content: {
          subject: 'Relance loyer',
          body: 'Merci de régulariser.'
        }
      })
    } finally {
      await cleanup()
    }
  })

  test('n’envoie pas un fichier .eml illisible', async () => {
    const { act, cleanup, recordExternalCommunication } = await renderNotesDrawer(
      'alice@exemple.fr',
      []
    )
    try {
      const input = document.querySelector<HTMLInputElement>('input[type="file"][accept=".eml"]')
      const file = new File(['pas un mail'], 'mail.msg')
      Object.defineProperty(input, 'files', { configurable: true, value: [file] })
      await act(async () => {
        input?.dispatchEvent(new Event('change', { bubbles: true }))
        await new Promise((resolve) => window.setTimeout(resolve, 80))
      })
      expect(recordExternalCommunication).not.toHaveBeenCalled()
    } finally {
      await cleanup()
    }
  })
})

describe('RepaymentTenantDrawer note edit/delete', () => {
  test('affiche Modifier et Supprimer pour l’auteur uniquement', async () => {
    const own = noteActivity(1, '@alice', 'Mon commentaire')
    const other = noteActivity(2, '@bob', 'Commentaire de Bob')
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [own, other])

    try {
      const modifierButtons = [...document.querySelectorAll('button')].filter(
        (button) => button.textContent === 'Modifier'
      )
      const supprimerButtons = [...document.querySelectorAll('button')].filter(
        (button) => button.textContent === 'Supprimer'
      )
      const replyButtons = [...document.querySelectorAll('button')].filter(
        (button) => button.textContent === 'Répondre'
      )

      expect(modifierButtons).toHaveLength(1)
      expect(supprimerButtons).toHaveLength(1)
      expect(replyButtons.length).toBeGreaterThanOrEqual(2)
    } finally {
      await cleanup()
    }
  })

  test('affiche Répondre sous un plan, sans Supprimer', async () => {
    const plan = planActivity(12, '@alice')
    const { cleanup } = await renderNotesDrawer('bob@exemple.fr', [plan])

    try {
      expect(document.body.textContent).toContain('Plan d’apurement')

      const planEvent = [...document.querySelectorAll('[data-timeline-row]')].find((element) =>
        element.textContent?.includes('Plan d’apurement')
      )
      expect(planEvent?.textContent).toContain('Ouvrir')

      const replyButtons = [...document.querySelectorAll('button')].filter(
        (button) => button.textContent === 'Répondre'
      )
      const supprimerButtons = [...document.querySelectorAll('button')].filter(
        (button) => button.textContent === 'Supprimer'
      )
      expect(replyButtons.length).toBeGreaterThanOrEqual(1)
      expect(supprimerButtons).toHaveLength(0)
    } finally {
      await cleanup()
    }
  })

  test('édite un commentaire via patchActivity editNote', async () => {
    const own = noteActivity(3, '@alice', 'Ancien texte')
    const { act, cleanup, patchActivity } = await renderNotesDrawer('alice@exemple.fr', [own])

    try {
      const modifier = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent === 'Modifier'
      )
      expect(modifier).toBeTruthy()

      await act(async () => {
        modifier?.click()
      })

      expect(document.querySelector('[data-inspector-compose-shell]')?.textContent).toContain(
        'Modifier la note'
      )
      const textarea = [...document.querySelectorAll<HTMLTextAreaElement>('textarea')].find(
        (element) => element.value === 'Ancien texte'
      )
      expect(textarea).not.toBeUndefined()
      expect(textarea?.closest('[data-timeline-id]')).toBeNull()
      expect(textarea?.value).toBe('Ancien texte')

      await act(async () => {
        if (!textarea) return
        const native = Object.getOwnPropertyDescriptor(
          window.HTMLTextAreaElement.prototype,
          'value'
        )
        native?.set?.call(textarea, 'Texte modifié')
        textarea.dispatchEvent(new Event('input', { bubbles: true }))
      })

      const save = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Enregistrer' && !button.disabled
      )
      expect(save).toBeTruthy()

      await act(async () => {
        save?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })

      expect(patchActivity).toHaveBeenCalledTimes(1)
      expect(patchActivity).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 3,
          patch: {
            operation: 'editNote',
            content: 'Texte modifié'
          }
        })
      )
    } finally {
      await cleanup()
    }
  })

  test('supprime un message après confirmation', async () => {
    const own = noteActivity(4, '@alice', 'À supprimer')
    const { act, cleanup, deleteActivity } = await renderNotesDrawer('alice@exemple.fr', [own])

    try {
      const supprimer = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Supprimer'
      )
      expect(supprimer).toBeTruthy()

      await act(async () => {
        supprimer?.click()
      })

      expect(
        [...document.querySelectorAll('*')].some(
          (element) => element.textContent === 'Supprimer définitivement'
        )
      ).toBe(true)

      const confirmDestructive = [...document.querySelectorAll('button')].find(
        (button) =>
          button.textContent === 'Supprimer' && button.className.includes('bg-destructive')
      )
      expect(confirmDestructive).toBeTruthy()

      await act(async () => {
        confirmDestructive?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })

      expect(deleteActivity).toHaveBeenCalledTimes(1)
      expect(deleteActivity).toHaveBeenCalledWith(expect.objectContaining({ id: 4 }))
    } finally {
      await cleanup()
    }
  })

  test('ferme la confirmation de suppression au changement de locataire', async () => {
    const own = noteActivity(4, '@alice', 'À supprimer')
    const { act, cleanup, deleteActivity, rerender } = await renderNotesDrawer('alice@exemple.fr', [
      own
    ])

    try {
      const supprimer = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Supprimer'
      )
      expect(supprimer).toBeTruthy()

      await act(async () => {
        supprimer?.click()
      })

      expect(
        [...document.querySelectorAll('*')].some(
          (element) => element.textContent === 'Supprimer définitivement'
        )
      ).toBe(true)

      await rerender({
        id_client: 'CLI-B',
        id_bail: 'LOC-B',
        solde_locataire: 200
      })

      expect(
        [...document.querySelectorAll('*')].some(
          (element) => element.textContent === 'Supprimer définitivement'
        )
      ).toBe(false)
      expect(deleteActivity).not.toHaveBeenCalled()
    } finally {
      await cleanup()
    }
  })
})

describe('RepaymentTenantDrawer actions', () => {
  test('réalise une action en cliquant son ancre', async () => {
    const action = openActionActivity(9)
    const { act, cleanup, patchActivity } = await renderNotesDrawer('alice@exemple.fr', [action])

    try {
      const checkbox = document.querySelector<HTMLElement>('[aria-label="Action à faire"]')
      expect(checkbox).not.toBeNull()
      expect(document.querySelector('input[type="checkbox"]')).toBeNull()

      await act(async () => {
        checkbox?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })

      expect(patchActivity).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 9,
          patch: { operation: 'completeTask' }
        })
      )
    } finally {
      await cleanup()
    }
  })

  test('rouvre une action depuis son événement réalisé', async () => {
    const action = completedActionActivity(10)
    const { act, cleanup, patchActivity } = await renderNotesDrawer('alice@exemple.fr', [action])

    try {
      const replan = Array.from(document.querySelectorAll<HTMLElement>('button')).find(
        (button) => button.textContent === 'Rouvrir la tâche'
      )
      expect(replan).toBeDefined()

      await act(async () => {
        replan?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })

      expect(patchActivity).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 10,
          patch: {
            operation: 'reopenTask',
            assignees: ['@alice'],
            dueOn: '2026-08-25'
          }
        })
      )
      expect(document.body.textContent).not.toContain('Nouvelle échéance')
    } finally {
      await cleanup()
    }
  })

  test('ignore une action depuis la card sans motif', async () => {
    const action = openActionActivity(13)
    const { act, cleanup, patchActivity } = await renderNotesDrawer('alice@exemple.fr', [action])

    try {
      const ignore = document.querySelector<HTMLElement>(
        '[aria-label="Ignorer Appeler le locataire"]'
      )
      expect(ignore).not.toBeNull()

      await act(async () => {
        ignore?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 0))
      })

      const confirm = Array.from(document.querySelectorAll('button')).find(
        (button) => button.textContent === 'Ignorer'
      )
      expect(confirm).toBeDefined()

      await act(async () => {
        confirm?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })

      expect(patchActivity).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 13,
          patch: { operation: 'ignoreTask' }
        })
      )
    } finally {
      await cleanup()
    }
  })

  test('la card porte les contrôles live et la timeline conserve la création', async () => {
    const action = openActionActivity(11, {
      content: 'Vérifier la promesse de paiement'
    })
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [action])

    try {
      expect(document.body.textContent).toContain('Appeler le locataire')
      expect(document.body.textContent).toContain('Échéance')
      expect(document.body.textContent).toContain('Vérifier la promesse de paiement')
      expect(document.body.textContent).toContain('25/08/2026')
      expect(document.querySelector('[aria-label="Action à faire"]')).not.toBeNull()
      expect(document.querySelector('[aria-label="Modifier Appeler le locataire"]')).not.toBeNull()
    } finally {
      await cleanup()
    }
  })

  test('le crayon retourne le rang vers l’édition sans toucher au libellé', async () => {
    const action = openActionActivity(17, {
      content: 'Vérifier la promesse de paiement'
    })
    const { act, cleanup, patchActivity } = await renderNotesDrawer('alice@exemple.fr', [action])

    try {
      const edit = document.querySelector<HTMLElement>(
        '[aria-label="Modifier Appeler le locataire"]'
      )
      expect(edit).not.toBeNull()

      await act(async () => {
        edit?.click()
      })

      const checkbox = document.querySelector('[aria-label="Action à faire"]')
      expect(checkbox).toBeNull()
      expect(document.querySelector('input[placeholder="Action"]')).toBeNull()
      expect(document.querySelector('input[type="date"]')).toBeNull()
      expect(document.querySelector('[aria-label="Changer l’assigné"]')).not.toBeNull()
      expect(document.querySelector('[aria-label="Échéance"]')).not.toBeNull()
      expect(document.querySelector('[placeholder="Rechercher un collègue…"]')).toBeNull()
      expect(document.querySelector('[data-slot="command"]')).toBeNull()
      expect(document.body.textContent).toContain('Assigné à')
      expect(document.body.textContent).toContain('Note')

      await act(async () => {
        document.querySelector<HTMLElement>('[aria-label="Changer l’assigné"]')?.click()
      })

      expect(document.querySelector('[placeholder="Rechercher un collègue…"]')).not.toBeNull()
      expect(document.querySelector('[data-slot="popover-content"]')).not.toBeNull()

      const save = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Enregistrer' && !button.closest('[aria-hidden="true"]')
      )
      expect(save).toBeTruthy()

      await act(async () => {
        save?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })

      expect(patchActivity).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 17,
          patch: {
            operation: 'updateTask',
            subject: 'Appeler le locataire',
            assignees: ['@alice'],
            dueOn: '2026-08-25',
            content: 'Vérifier la promesse de paiement'
          }
        })
      )
    } finally {
      await cleanup()
    }
  })

  test('le libellé d’une action à faire n’est pas tronqué', async () => {
    const action = openActionActivity(12, {
      subject: 'Relancer le locataire pour le\nvirement promis vendredi',
      dueOn: '2026-08-28',
      details: { assignes: ['@bob'] }
    })
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [action])

    try {
      expect(document.body.textContent).toContain('Relancer le locataire pour le')
      expect(document.body.textContent).toContain('virement promis vendredi')
      expect(document.body.textContent).toContain('Échéance')
      expect(document.body.textContent).toContain('28/08/2026')
    } finally {
      await cleanup()
    }
  })

  test('affiche Supprimer la tâche pour le créateur uniquement', async () => {
    const action = openActionActivity(13)
    const asCreator = await renderNotesDrawer('alice@exemple.fr', [action])
    try {
      const supprimer = [...document.querySelectorAll('button')].filter(
        (button) => button.textContent === 'Supprimer la tâche'
      )
      expect(supprimer).toHaveLength(1)
    } finally {
      await asCreator.cleanup()
    }

    const asOther = await renderNotesDrawer('bob@exemple.fr', [action])
    try {
      const supprimer = [...document.querySelectorAll('button')].filter(
        (button) => button.textContent === 'Supprimer la tâche'
      )
      expect(supprimer).toHaveLength(0)
    } finally {
      await asOther.cleanup()
    }
  })

  test('affiche la poubelle À faire pour le créateur uniquement', async () => {
    const action = openActionActivity(15, {
      details: { assignes: ['@bob'] }
    })

    const asCreator = await renderNotesDrawer('alice@exemple.fr', [action])
    try {
      expect(document.querySelector('[aria-label="Supprimer la tâche"]')).not.toBeNull()
    } finally {
      await asCreator.cleanup()
    }

    const asAssignee = await renderNotesDrawer('bob@exemple.fr', [action])
    try {
      expect(document.querySelector('[aria-label="Supprimer la tâche"]')).toBeNull()
    } finally {
      await asAssignee.cleanup()
    }
  })

  test('ouvre la confirmation de suppression depuis À faire', async () => {
    const action = openActionActivity(16)
    const { act, cleanup } = await renderNotesDrawer('alice@exemple.fr', [action])

    try {
      const trash = document.querySelector<HTMLButtonElement>('[aria-label="Supprimer la tâche"]')
      expect(trash).not.toBeNull()

      await act(async () => {
        trash?.click()
      })

      const confirmDestructive = [...document.querySelectorAll('button')].find(
        (button) =>
          button.textContent === 'Supprimer' && button.className.includes('bg-destructive')
      )
      expect(confirmDestructive).toBeTruthy()
    } finally {
      await cleanup()
    }
  })

  test('hard-delete une tâche après confirmation', async () => {
    const action = openActionActivity(14)
    const { act, cleanup, deleteActivity } = await renderNotesDrawer('alice@exemple.fr', [action])

    try {
      const supprimer = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Supprimer la tâche'
      )
      expect(supprimer).toBeTruthy()

      await act(async () => {
        supprimer?.click()
      })

      const confirmDestructive = [...document.querySelectorAll('button')].find(
        (button) =>
          button.textContent === 'Supprimer' && button.className.includes('bg-destructive')
      )
      expect(confirmDestructive).toBeTruthy()

      await act(async () => {
        confirmDestructive?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })

      expect(deleteActivity).toHaveBeenCalledWith(expect.objectContaining({ id: 14 }))
    } finally {
      await cleanup()
    }
  })
})

function statusChangeActivity(id: number, author: string): ChangeActivity {
  return {
    ...baseActivity,
    id,
    type: 'changement',
    status: null,
    targetRef: 'LOC-NOTES',
    id_client: 'CLI-NOTES',
    id_bail: 'LOC-NOTES',
    occurredAt: '2026-08-09T11:00:00Z',
    author,
    subject: 'etape',
    content: null,
    details: { avant: 'amiable', apres: 'pre_contentieux' }
  }
}

describe('RepaymentTenantDrawer boosts', () => {
  test('permet de booster les actions d’un autre collaborateur, pas les siennes', async () => {
    const own = noteActivity(1, '@alice', 'Mon commentaire')
    const otherNote = noteActivity(2, '@bob', 'Commentaire de Bob')
    const otherStatus = statusChangeActivity(3, '@bob')
    const { cleanup } = await renderNotesDrawer('alice@exemple.fr', [own, otherNote, otherStatus])

    try {
      const boostButtons = [...document.querySelectorAll('button')].filter(
        (button) => button.getAttribute('aria-label') === 'Booster'
      )
      expect(boostButtons.length).toBeGreaterThanOrEqual(2)
      expect(document.body.textContent).toContain('Commentaire de Bob')
      expect(document.body.textContent).toContain('a changé la phase')
    } finally {
      await cleanup()
    }
  })

  test('envoie setBoost au serveur', async () => {
    const other = noteActivity(8, '@bob', 'À booster')
    const { act, cleanup, patchActivity } = await renderNotesDrawer('alice@exemple.fr', [other])

    try {
      const trigger = document.querySelector<HTMLButtonElement>('[aria-label="Booster"]')
      expect(trigger).toBeTruthy()

      await act(async () => {
        trigger?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })

      const thumb = [...document.querySelectorAll('button')].find(
        (button) => button.getAttribute('aria-label') === 'Boost 👍'
      )
      expect(thumb).toBeTruthy()

      await act(async () => {
        thumb?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })

      expect(patchActivity).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 8,
          patch: { operation: 'setBoost', emoji: '👍' }
        })
      )
      expect(document.body.textContent).toContain('À booster')
      expect(document.body.textContent).toContain('Ajouter une note')
      expect(document.querySelector('[aria-label="Chargement du dossier"]')).toBeNull()
    } finally {
      await cleanup()
    }
  })
})
