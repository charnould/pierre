import { beforeEach, describe, expect, mock, test } from 'bun:test'

import { emptyRcsCompose } from '@pierre/shared/rcs-message'
import { setupDesktopTestDom } from '@test/dom-harness'
import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import { UiSettingsProvider } from '@/contexts/ui-settings-context'

import type { TicketComposeMode } from '../hooks/use-tickets-view-data'
import type { TicketAiGenerationProps } from './ticket-compose-block'

setupDesktopTestDom()

function nativeInput(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(element) as { value?: PropertyDescriptor }
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value')
  descriptor?.set?.call(element, value)
  const EventCtor = element.ownerDocument.defaultView?.Event ?? Event
  element.dispatchEvent(new EventCtor('input', { bubbles: true }))
  element.dispatchEvent(new EventCtor('change', { bubbles: true }))
}

function buttonLabels() {
  return [...document.querySelectorAll('button')].map((button) => button.textContent)
}

async function renderCompose(
  mode: TicketComposeMode = null,
  ticket: Record<string, unknown> = {
    id_reclamation: 'REC-1',
    id_bail: 'LOC-1',
    message: 'Fuite'
  },
  aiGeneration: TicketAiGenerationProps | null = null
) {
  const { act, useState } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { AgentIdentityProvider } = await import('@/contexts/agent-identity-context')
  const { TicketComposeBlock } = await import('./ticket-compose-block')

  const onSubmitComment = mock(() => {})
  const onStartComment = mock(() => {})
  const onRcsSend = mock(() => {})
  const onExternalInject = mock(() => {})
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)

  function Harness() {
    const [composeMode, setComposeMode] = useState(mode)
    const [comment, setComment] = useState('')
    const [rcsCompose, setRcsCompose] = useState(() => ({
      ...emptyRcsCompose('0611223344'),
      body: 'Bonjour',
      sms_fallback: 'Bonjour'
    }))
    const [emailSubject, setEmailSubject] = useState('')
    const [emailBody, setEmailBody] = useState('')
    const [letterSubject, setLetterSubject] = useState('')
    const [letterBody, setLetterBody] = useState('')
    const [externalSubject, setExternalSubject] = useState('')
    const [externalBody, setExternalBody] = useState('Bonjour')
    return (
      <TicketComposeBlock
        ticket={ticket}
        composeMode={composeMode}
        aiGeneration={aiGeneration}
        hasTimelineHistory={false}
        comment={comment}
        onCommentChange={setComment}
        rcsCompose={rcsCompose}
        onRcsComposeChange={setRcsCompose}
        emailSubject={emailSubject}
        onEmailSubjectChange={setEmailSubject}
        emailBody={emailBody}
        onEmailBodyChange={setEmailBody}
        letterSubject={letterSubject}
        onLetterSubjectChange={setLetterSubject}
        letterBody={letterBody}
        onLetterBodyChange={setLetterBody}
        externalSubject={externalSubject}
        onExternalSubjectChange={setExternalSubject}
        externalBody={externalBody}
        onExternalBodyChange={setExternalBody}
        onStartComment={() => {
          onStartComment()
          setComposeMode('comment')
        }}
        onStartTodo={() => setComposeMode('todo')}
        onStartAction={() => setComposeMode('action')}
        onStartBucket={() => setComposeMode('bucket')}
        onStartTags={() => setComposeMode('tags')}
        onStartAssignment={() => setComposeMode('assignment')}
        onStartReply={() => setComposeMode('external')}
        onReplyFormatChange={setComposeMode}
        onCancelCompose={() => setComposeMode(null)}
        onSubmitComment={onSubmitComment}
        onSubmitAction={() => {}}
        draftBucket="non_traitees"
        currentBucket="non_traitees"
        onDraftBucketChange={() => {}}
        bucketComment=""
        onBucketCommentChange={() => {}}
        onSubmitBucket={() => {}}
        draftTags={[]}
        currentTags={[]}
        onDraftTagsChange={() => {}}
        tagComment=""
        onTagCommentChange={() => {}}
        onSubmitTags={() => {}}
        onAssignReferent={() => {}}
        onImportEml={() => {}}
        onRcsSend={onRcsSend}
        onEmailSend={() => {}}
        onLetterExportWord={() => {}}
        onLetterSend={() => {}}
        onExternalInject={onExternalInject}
      />
    )
  }

  await act(async () => {
    root.render(
      <UiSettingsProvider>
        <AgentIdentityProvider name="Gustave">
          <Harness />
        </AgentIdentityProvider>
      </UiSettingsProvider>
    )
  })

  return {
    onSubmitComment,
    onStartComment,
    onRcsSend,
    onExternalInject,
    act,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  }
}

describe('TicketComposeBlock', () => {
  beforeEach(() => {
    loadCustomizationFixture()
  })

  test('n’affiche plus le message initial dans le contexte', async () => {
    const message = 'Message intégral '.repeat(20).trim()
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { TicketSummaryCard } = await import('./ticket-compose-block')
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <UiSettingsProvider>
          <TicketSummaryCard ticket={{ id_reclamation: 'REC-1', message_initial: message }} />
        </UiSettingsProvider>
      )
    })
    try {
      expect(container.textContent).toContain('REC-1')
      expect(container.textContent).not.toContain(message)
      expect(container.textContent).not.toContain('Message')
      expect(container.textContent).not.toContain('Locataire')
      expect(container.textContent).not.toContain('Client')
      expect(container.textContent).not.toContain('Lot')
    } finally {
      await act(async () => root.unmount())
      container.remove()
    }
  })

  test('affiche id_bail, id_client_declarant, id_lot copiables, panier, tags, référent et CARL filtré (sans motif, sans_objet, Unité ni Canal)', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { TicketSummaryCard } = await import('./ticket-compose-block')
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <UiSettingsProvider>
          <TicketSummaryCard
            ticket={{
              id_reclamation: 'REC-1',
              id_bail: 'BAIL-42',
              id_client_declarant: 'CLI-99',
              id_lot: 'LOT-9',
              date_heure_creation: '2026-06-01T09:15:00Z',
              service_en_charge_hierarchie: 'direction > secteur_dijon_nord',
              canal_entree: 'email',
              domaine: 'tranquillite_residentielle',
              sous_domaine: 'bruit',
              motif: 'tapage',
              integrite_physique: 'menacee',
              lieu: 'logement',
              obligation_reglementaire: 'sans_objet',
              ton: 'insatisfait'
            }}
            bucket="non_traitees"
            referent="alice@bailleur.fr"
            tags={['Urgent', 'Plomberie']}
          />
        </UiSettingsProvider>
      )
    })
    try {
      const card = container.querySelector('[data-inspector-context]')
      expect(card?.className).toContain('rounded-md')
      expect(card?.className).toContain('border-border')
      const text = card?.textContent ?? ''
      expect(text).toContain('REC-1')
      expect(text).toContain('Locataire')
      expect(text).toContain('BAIL-42')
      expect(text).toContain('Client')
      expect(text).toContain('CLI-99')
      expect(text).toContain('Lot')
      expect(text).toContain('LOT-9')
      expect(text).not.toContain('id_bail')
      expect(text).not.toContain('id_client_declarant')
      expect(text).not.toContain('id_lot')
      expect(text).toContain('Tranquillité résidentielle')
      expect(text).toContain('Bruit')
      expect(text).toContain('Menacée')
      expect(text).toContain('Logement')
      expect(text).toContain('Insatisfait')
      expect(text).toContain('Urgent')
      expect(text).toContain('Plomberie')
      // Titled inline groups for Classement (Panier + Tags) & Qualification CARL
      const classement = card?.querySelector('[aria-label="Classement"]')
      const carl = card?.querySelector('[aria-label="Qualification CARL"]')
      expect(classement?.textContent).toContain('Classement')
      expect(classement?.textContent).toContain('Urgent')
      expect(classement?.textContent).toContain('Plomberie')
      expect(carl?.textContent).toContain('Qualification CARL')
      expect(carl?.textContent).toContain('Tranquillité résidentielle')
      // Removed fields & hidden sans_objet CARL keys
      expect(text).not.toContain('Motif')
      expect(text).not.toContain('Tapage')
      expect(text).not.toContain('Obligation')
      expect(text).not.toContain('Unité')
      expect(text).not.toContain('secteur_dijon_nord')
      expect(text).not.toContain('Canal')
      expect(text).not.toContain('Email')
      // Copy buttons for IDs
      expect(card?.querySelector('[aria-label="Copier BAIL-42"]')).not.toBeNull()
      expect(card?.querySelector('[aria-label="Copier CLI-99"]')).not.toBeNull()
      expect(card?.querySelector('[aria-label="Copier LOT-9"]')).not.toBeNull()
    } finally {
      await act(async () => root.unmount())
      container.remove()
    }
  })

  test('expose la pile verticale complète des verbes de la réclamation', async () => {
    const { cleanup } = await renderCompose()
    try {
      const labels = buttonLabels()
      const pile = [
        'Répondre au locataire',
        'Ajouter une note',
        'Créer une tâche',
        'Consigner une action réalisée',
        'Changer de panier',
        'Importer un email',
        'Changer les tags',
        'Affecter à un référent'
      ]
      expect(labels.filter((label) => pile.includes(label ?? ''))).toEqual(pile)
      expect(labels).not.toContain('Envoyer un RCS au locataire')
      expect(labels).not.toContain('Envoyer un courriel au locataire')
      expect(labels).not.toContain('Envoyer un courrier postal au locataire')
    } finally {
      await cleanup()
    }
  })

  test('le brouillon note remplace la pile dans un shell unique', async () => {
    const { act } = await import('react')
    const { cleanup, onSubmitComment } = await renderCompose('comment')
    try {
      expect(buttonLabels()).not.toContain('Ajouter une note')
      expect(document.querySelectorAll('[data-inspector-compose-shell]').length).toBe(1)
      expect(document.body.textContent).toContain('Ajouter une note')
      expect(document.body.textContent).toContain('Note')

      const comment = document.querySelector('textarea')
      await act(async () => {
        nativeInput(comment as HTMLTextAreaElement, 'Suivi locataire')
      })
      const save = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Enregistrer'
      )
      await act(async () => {
        save?.click()
      })
      expect(onSubmitComment).toHaveBeenCalledTimes(1)
    } finally {
      await cleanup()
    }
  })

  test('alimente tags et paniers depuis la customization Tickets', async () => {
    const tags = await renderCompose('tags')
    try {
      expect(document.body.textContent).toContain('Sécurité des personnes')
      expect(document.body.textContent).toContain('Attente prestataire')
      expect(document.querySelectorAll('input[type="checkbox"]').length).toBeGreaterThan(0)
    } finally {
      await tags.cleanup()
    }

    const bucket = await renderCompose('bucket')
    try {
      expect(document.body.textContent).toContain('Changer de panier')
      expect(document.body.textContent).toContain('Réclamations')
    } finally {
      await bucket.cleanup()
    }
  })

  test('alimente les actions dossier depuis le store Tickets', async () => {
    const todo = await renderCompose('todo')
    try {
      expect(document.querySelector('[aria-label="Action"]')).not.toBeNull()
      expect(document.body.textContent).toContain('Créer une tâche')
    } finally {
      await todo.cleanup()
    }

    const action = await renderCompose('action')
    try {
      expect(document.querySelector('[aria-label="Action"]')).not.toBeNull()
      expect(document.body.textContent).toContain('Consigner une action réalisée')
    } finally {
      await action.cleanup()
    }
  })

  test('le composeur RCS masque l’objet et expose les actions communes', async () => {
    const { cleanup } = await renderCompose('rcs')
    try {
      expect(document.body.textContent).toContain('Répondre au locataire')
      expect(document.body.textContent).toContain('Format')
      expect(document.body.textContent).toContain('Téléphone')
      expect(document.body.textContent).toContain('Message RCS')
      expect(document.body.textContent).toContain('Actions proposées')
      expect(document.body.textContent).toContain('SMS de secours')
      expect(document.body.textContent).not.toContain('Objet')
      expect(buttonLabels()).toContain('Envoyer')
      expect(buttonLabels()).not.toContain('Rédiger avec Gustave')
      expect(buttonLabels()).not.toContain('Ouvrir TextEdit')
      expect(buttonLabels()).not.toContain('Exporter en DOCX')
      expect(document.querySelector('textarea')?.className).toContain('h-full')
      expect(document.querySelector('[data-inspector-compose-shell]')?.className).toContain(
        'h-full'
      )
    } finally {
      await cleanup()
    }
  })

  test('réutilise le rendu de Synthèse pendant la génération', async () => {
    const compose = await renderCompose(
      'email',
      {
        id_reclamation: 'REC-1',
        id_bail: 'LOC-1',
        message: 'Fuite'
      },
      {
        target: 'email',
        isStreaming: true,
        workParts: [{ type: 'thinking', contentIndex: 0, thinking: 'Analyse du dossier' }],
        output: '**Bonjour**',
        showReasoning: true
      }
    )
    try {
      expect(document.querySelector('textarea')).toBeNull()
      expect(document.body.textContent).toContain('Bonjour')
      expect(document.querySelector('.generated-stream-caret')).not.toBeNull()
      expect(document.querySelector('.typeset-docs')).not.toBeNull()
    } finally {
      await compose.cleanup()
    }
  })

  test('ouvre TextEdit par défaut, remplace Envoyer et réserve le DOCX au courrier postal', async () => {
    const external = await renderCompose()
    try {
      await external.act(async () => {
        ;[...document.querySelectorAll('button')]
          .find((button) => button.textContent === 'Répondre au locataire')
          ?.click()
      })
      expect(document.body.textContent).toContain('Ouvrir TextEdit')
      expect(document.body.textContent).not.toContain('Objet')
      expect(buttonLabels()).toContain('Ouvrir TextEdit')
      expect(buttonLabels()).not.toContain('Envoyer')
      expect(buttonLabels()).not.toContain('Exporter en DOCX')
      await external.act(async () => {
        ;[...document.querySelectorAll('button')]
          .filter((button) => button.textContent === 'Ouvrir TextEdit')
          .at(-1)
          ?.click()
      })
      expect(external.onExternalInject).toHaveBeenCalledTimes(1)
    } finally {
      await external.cleanup()
    }

    const letter = await renderCompose('letter')
    try {
      expect(document.body.textContent).toContain('Via la poste')
      expect(document.body.textContent).toContain('Objet')
      expect(buttonLabels()).toContain('Exporter en DOCX')
    } finally {
      await letter.cleanup()
    }
  })

  test('conserve les champs propres à chaque format', async () => {
    const compose = await renderCompose('email')
    try {
      const emailSubject = document.querySelector('input[placeholder="Objet du courriel"]')
      const emailBody = document.querySelector('textarea')
      await compose.act(async () => {
        nativeInput(emailSubject as HTMLInputElement, 'Objet conservé')
        nativeInput(emailBody as HTMLTextAreaElement, 'Corps conservé')
        document.querySelector<HTMLElement>('[data-slot="select-trigger"]')?.click()
      })
      const rcsOption = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (option) => option.textContent === 'SMS / RCS'
      )
      await compose.act(async () => rcsOption?.click())
      expect(document.querySelector('input[placeholder="Objet du courriel"]')).toBeNull()

      await compose.act(async () => {
        document.querySelector<HTMLElement>('[data-slot="select-trigger"]')?.click()
      })
      const emailOption = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (option) => option.textContent === 'Courriel'
      )
      await compose.act(async () => emailOption?.click())
      expect(
        (document.querySelector('input[placeholder="Objet du courriel"]') as HTMLInputElement).value
      ).toBe('Objet conservé')
      expect((document.querySelector('textarea') as HTMLTextAreaElement).value).toBe(
        'Corps conservé'
      )
    } finally {
      await compose.cleanup()
    }
  })

  test('Annuler ramène la grille d’actions', async () => {
    const { act } = await import('react')
    const { cleanup } = await renderCompose('comment')
    try {
      const cancel = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Annuler'
      )
      await act(async () => {
        cancel?.click()
      })
      expect(buttonLabels()).toContain('Ajouter une note')
      expect(document.querySelector('[data-inspector-compose-shell]')).toBeNull()
    } finally {
      await cleanup()
    }
  })
})
