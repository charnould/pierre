import { beforeEach, describe, expect, mock, test } from 'bun:test'

import { emptyRepaymentCaseFile, splitRepaymentCaseFile } from '@pierre/shared/repayment-case-file'
import { setupDesktopTestDom } from '@test/dom-harness'
import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import type { ActionDraft } from '@/shared/lib/activities/action-activity'
import type { Activity, RepaymentCaseFileActivity } from '@/shared/types/activities'

import { repaymentTagOptions } from '../lib/repayment-tags'
import { sampleRepaymentRow } from '../lib/repayment-test-fixtures'
import type { RepaymentComposeMode } from './repayment-compose-block'

setupDesktopTestDom()

function nativeInput(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(element) as { value?: PropertyDescriptor }
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value')
  descriptor?.set?.call(element, value)
  const EventCtor = element.ownerDocument.defaultView?.Event ?? Event
  element.dispatchEvent(new EventCtor('input', { bubbles: true }))
  element.dispatchEvent(new EventCtor('change', { bubbles: true }))
}

async function renderCompose(
  mode: RepaymentComposeMode = null,
  options: {
    gestionnaireAssignable?: boolean
    gestionnaireHandle?: string | null
    currentTags?: string[]
    caseFileActivity?: Activity | null
    rcsCompose?: {
      destinataire: string
      body: string
      sms_fallback: string
      choices: []
    }
  } = {}
) {
  const { act, useState } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { RepaymentComposeBlock } = await import('./repayment-compose-block')

  const onSubmitAction = mock((_draft: ActionDraft) => {})
  const onSubmitNote = mock((_comment?: string) => {})
  const onStartNote = mock(() => {})
  const onStartTodo = mock(() => {})
  const onStartAction = mock(() => {})
  const onCreateCaseFile = mock(() => {})
  const onEditCaseFile = mock(() => {})
  const onImportEml = mock((_file: File) => {})
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)

  function Harness() {
    const [composeMode, setComposeMode] = useState(mode)
    const [draftComment, setDraftComment] = useState('')
    return (
      <RepaymentComposeBlock
        tenant={sampleRepaymentRow()}
        userLogin="alice"
        todayIso="2026-08-24T00:00:00.000Z"
        composeMode={composeMode}
        currentGestionnaire={{
          handle: options.gestionnaireHandle ?? null,
          login: options.gestionnaireHandle ? options.gestionnaireHandle.replace(/^@/, '') : null
        }}
        draftBucket={null}
        onDraftBucketChange={() => {}}
        draftTags={[]}
        onDraftTagsChange={() => {}}
        draftComment={draftComment}
        onDraftCommentChange={setDraftComment}
        advancementCanSave={false}
        tagsCanSave={false}
        currentTags={options.currentTags}
        gestionnaireAssignable={options.gestionnaireAssignable}
        onStartNote={() => {
          onStartNote()
          setComposeMode('note')
        }}
        onStartTodo={() => {
          onStartTodo()
          setComposeMode('todo')
        }}
        onStartAction={() => {
          onStartAction()
          setComposeMode('action')
        }}
        onStartAdvancement={() => setComposeMode('advancement')}
        onStartTags={() => setComposeMode('tags')}
        onStartAssignGestionnaire={
          options.gestionnaireAssignable ? () => setComposeMode('assign_gestionnaire') : undefined
        }
        onSelectRcsTemplate={() => {}}
        onSelectEmailTemplate={() => {}}
        onSelectMailtoTemplate={() => {}}
        onCreateCaseFile={onCreateCaseFile}
        caseFileActivity={options.caseFileActivity}
        onEditCaseFile={onEditCaseFile}
        onCancelCompose={() => setComposeMode(null)}
        onSubmitNote={onSubmitNote}
        onSubmitAdvancement={() => {}}
        onSubmitTags={() => {}}
        onSubmitAction={onSubmitAction}
        rcsCompose={
          options.rcsCompose ?? { destinataire: '', body: '', sms_fallback: '', choices: [] }
        }
        onRcsComposeChange={() => {}}
        onSubmitRcs={() => {}}
        emailSubject=""
        onEmailSubjectChange={() => {}}
        emailBody=""
        onEmailBodyChange={() => {}}
        onSubmitEmail={() => {}}
        onImportEml={onImportEml}
      />
    )
  }

  await act(async () => {
    root.render(<Harness />)
  })

  return {
    onSubmitAction,
    onSubmitNote,
    onStartNote,
    onStartTodo,
    onStartAction,
    onCreateCaseFile,
    onEditCaseFile,
    onImportEml,
    act,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  }
}

function buttonLabels() {
  return [...document.querySelectorAll('button')].map((button) => button.textContent)
}

describe('RepaymentComposeBlock', () => {
  beforeEach(() => {
    loadCustomizationFixture()
  })

  test('keeps SMS as an automatic fallback without exposing a channel selector', async () => {
    const { cleanup } = await renderCompose('rcs')

    try {
      const labels = [...document.querySelectorAll('label')].map((label) => label.textContent)
      expect(labels).toEqual(['Téléphone', 'Message RCS', 'Actions proposées', 'SMS de secours'])
      expect(document.body.textContent).toContain('Envoyé au même numéro si le RCS échoue.')
      expect(document.body.textContent).toContain('Ajouter une action')
      expect(document.body.textContent).not.toContain('Canal')
      expect(document.body.textContent).not.toContain('Objet')
      const send = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Envoyer'
      )
      expect(send?.hasAttribute('disabled')).toBe(true)
    } finally {
      await cleanup()
    }
  })

  test('envoie le RCS quand le composeur est prêt', async () => {
    const { cleanup } = await renderCompose('rcs', {
      rcsCompose: {
        destinataire: '0612345678',
        body: 'Relance',
        sms_fallback: 'SMS Relance',
        choices: []
      }
    })

    try {
      const send = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Envoyer'
      )
      expect(send?.hasAttribute('disabled')).toBe(false)
    } finally {
      await cleanup()
    }
  })

  test('reserves the subject field for email', async () => {
    const { cleanup } = await renderCompose('email')

    try {
      const labels = [...document.querySelectorAll('label')].map((label) => label.textContent)
      expect(labels).toContain('Objet')
      expect(labels).toContain('Message')
    } finally {
      await cleanup()
    }
  })

  test('montre la pile verticale dépliée avec légers filets et border-radius', async () => {
    const { cleanup } = await renderCompose()

    try {
      const labels = buttonLabels()
      expect(labels).toEqual([
        'Ajouter une note',
        'Créer une tâche',
        'Consigner une action réalisée',
        'Contacter un tiers',
        'Créer un plan d’apurement',
        'Importer un email',
        'Changer la phase',
        'Changer les tags'
      ])
      const list = document.querySelector('[data-inspector-compose-verbs]')
      expect(list?.tagName).toBe('UL')
      expect(list?.classList.contains('w-full')).toBe(true)
      expect(list?.classList.contains('gap-1')).toBe(true)
      expect(
        [...(list?.querySelectorAll('button') ?? [])].every(
          (button) =>
            button.classList.contains('w-full') &&
            button.classList.contains('border-border/60') &&
            button.classList.contains('rounded-md')
        )
      ).toBe(true)
    } finally {
      await cleanup()
    }
  })

  test('Importer un email transmet le fichier .eml', async () => {
    const { cleanup, onImportEml, act } = await renderCompose()
    try {
      const input = document.querySelector<HTMLInputElement>('input[type="file"][accept=".eml"]')
      expect(input).not.toBeNull()
      const file = new File(['From: a@b.fr\nSubject: X\n\nHi'], 'mail.eml', {
        type: 'message/rfc822'
      })
      Object.defineProperty(input, 'files', { configurable: true, value: [file] })
      await act(async () => {
        input?.dispatchEvent(new Event('change', { bubbles: true }))
      })
      expect(onImportEml).toHaveBeenCalledTimes(1)
      expect(onImportEml.mock.calls[0]?.[0]).toBe(file)
    } finally {
      await cleanup()
    }
  })

  test('le compose tags propose des checkboxes et une note optionnelle', async () => {
    const { cleanup } = await renderCompose('tags')
    try {
      expect(document.body.textContent).toContain('Note (optionnel)')
      expect(document.body.textContent).toContain('décès')
      expect(document.body.textContent).toContain('+65 ans')
      const boxes = document.querySelectorAll('[data-slot="checkbox"]')
      expect(boxes.length).toBe(repaymentTagOptions().length)
    } finally {
      await cleanup()
    }
  })

  test('l’affectation propose un commentaire optionnel et adapte son titre', async () => {
    const without = await renderCompose('assign_gestionnaire', { gestionnaireAssignable: true })
    try {
      expect(document.body.textContent).toContain('Affecter à un référent')
      expect(document.body.textContent).toContain('Note (optionnel)')
    } finally {
      await without.cleanup()
    }

    const withReferent = await renderCompose('assign_gestionnaire', {
      gestionnaireAssignable: true,
      gestionnaireHandle: '@bob'
    })
    try {
      expect(document.body.textContent).toContain('Réaffecter à un référent')
    } finally {
      await withReferent.cleanup()
    }
  })

  test('le bouton Plan est exclusif selon l’état du dossier', async () => {
    const caseFile = emptyRepaymentCaseFile()
    const { details, contenu } = splitRepaymentCaseFile(caseFile)
    const unsigned: RepaymentCaseFileActivity = {
      id: 4,
      threadId: null,
      module: 'impayes',
      type: 'dossier_impayes',
      status: 'brouillon',
      targetRef: 'LOC-1',
      id_bail: 'LOC-1',
      id_lot: null,
      id_reclamation: null,
      id_client: 'CLI-1',
      occurredAt: '2026-08-22T10:00:00Z',
      updatedAt: null,
      author: '@alice',
      updatedBy: null,
      dueOn: null,
      channel: null,
      recipient: null,
      subject: null,
      content: contenu,
      details,
      caseFile,
      mentions: [],
      idempotencyKey: null,
      externalId: null
    }
    const draft = await renderCompose(null, { caseFileActivity: unsigned })
    try {
      expect(buttonLabels()).toContain('Modifier le plan d’apurement')
      expect(buttonLabels()).not.toContain('Créer un plan d’apurement')
    } finally {
      await draft.cleanup()
    }
  })

  test('Créer une tâche ouvre Action / Qui / Quand', async () => {
    const { cleanup, onStartTodo } = await renderCompose()
    try {
      const todo = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Créer une tâche'
      )
      const { act } = await import('react')
      await act(async () => {
        todo?.click()
      })
      expect(onStartTodo).toHaveBeenCalledTimes(1)
    } finally {
      await cleanup()
    }

    const opened = await renderCompose('todo')
    try {
      const labels = buttonLabels()
      expect(labels).not.toContain('Créer une tâche')
      expect(document.body.textContent).toContain('Action')
      expect(document.body.textContent).toContain('Qui')
      expect(document.body.textContent).toContain('Quand')
      expect(labels.some((label) => label === 'Annuler')).toBe(true)
    } finally {
      await opened.cleanup()
    }
  })

  test('Consigner une action réalisée n’affiche pas Qui / Quand', async () => {
    const { cleanup } = await renderCompose('action')
    try {
      expect(document.body.textContent).toContain('Consigner une action réalisée')
      expect(document.body.textContent).toContain('Action')
      expect(document.body.textContent).toContain('Note')
      expect(document.body.textContent).not.toContain('Qui')
      expect(document.body.textContent).not.toContain('Quand')
      expect(document.querySelector('[data-inspector-compose-shell]')).not.toBeNull()
    } finally {
      await cleanup()
    }
  })

  test('Ajouter un commentaire envoie une note', async () => {
    const { act } = await import('react')
    const { cleanup, onSubmitNote, onSubmitAction } = await renderCompose('note')

    try {
      const comment = document.querySelector('textarea')
      expect(comment).toBeDefined()
      await act(async () => {
        nativeInput(comment as HTMLTextAreaElement, 'Juste un mot')
      })

      const save = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Ajouter'
      )
      await act(async () => {
        save?.click()
      })

      expect(onSubmitNote).toHaveBeenCalledWith('Juste un mot')
      expect(onSubmitAction).not.toHaveBeenCalled()
    } finally {
      await cleanup()
    }
  })

  test('Consigner une action réalisée envoie un acte fait', async () => {
    const { act } = await import('react')
    const { cleanup, onSubmitAction, onSubmitNote } = await renderCompose('action')

    try {
      const combobox = document.querySelector<HTMLInputElement>('[role="combobox"]')
      expect(combobox).toBeDefined()
      await act(async () => {
        nativeInput(combobox as HTMLInputElement, 'Joindre le locataire')
      })

      const save = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Consigner'
      )
      await act(async () => {
        save?.click()
      })

      expect(onSubmitAction).toHaveBeenCalledWith({
        mode: 'enregistrer',
        action: 'Joindre le locataire',
        resultat: ''
      })
      expect(onSubmitNote).not.toHaveBeenCalled()
    } finally {
      await cleanup()
    }
  })

  test('Créer une tâche aujourd’hui planifie, sans enregistrer un fait', async () => {
    const { act } = await import('react')
    const { cleanup, onSubmitAction } = await renderCompose('todo')

    try {
      const combobox = document.querySelector<HTMLInputElement>('[role="combobox"]')
      const due = document.querySelector<HTMLButtonElement>('[aria-label="Quand"]')
      expect(combobox).toBeDefined()
      expect(due?.textContent).toContain('24')
      expect(due?.textContent).toContain('2026')

      await act(async () => {
        nativeInput(combobox as HTMLInputElement, 'Joindre le locataire')
      })

      const save = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Planifier'
      )
      await act(async () => {
        save?.click()
      })

      expect(onSubmitAction).toHaveBeenCalledWith({
        mode: 'planifier',
        action: 'Joindre le locataire',
        assignee: 'alice',
        dueOn: '2026-08-24',
        note: ''
      })
    } finally {
      await cleanup()
    }
  })

  test('Annuler ramène la grille et le shell n’est pas imbriqué', async () => {
    const { act } = await import('react')
    const opened = await renderCompose('note')
    try {
      expect(document.querySelectorAll('[data-inspector-compose-shell]').length).toBe(1)
      expect(document.body.textContent).toContain('Ajouter une note')
      const cancel = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Annuler'
      )
      await act(async () => {
        cancel?.click()
      })
      expect(document.querySelector('[data-inspector-compose-shell]')).toBeNull()
      expect(buttonLabels()).toContain('Ajouter une note')
      expect(buttonLabels()).toContain('Créer une tâche')
    } finally {
      await opened.cleanup()
    }
  })
})
