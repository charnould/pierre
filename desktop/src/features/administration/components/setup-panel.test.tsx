import { describe, expect, test } from 'bun:test'

import type { SendCommunicationPayload } from '@pierre/shared/activities'
import { mockServerApi } from '@test/dom-harness'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'

import { ModuleMessagesFieldSet, ModuleMessageTestDialog } from './module-messages-field-set'
import { ModuleDocumentsCard, SetupPanel, TemplateOptionLabel } from './setup-panel'
import { REPAYMENT_DOCUMENTS } from './setup-pieces'
import { StoredMark } from './stored-mark'

describe('StoredMark', () => {
  test('names the stored piece and the missing one', () => {
    const stored = renderToStaticMarkup(<StoredMark name="Configuration, enregistrée" />)
    const missing = renderToStaticMarkup(<StoredMark stored={false} name="À paramétrer" />)
    expect(stored).toContain('Configuration, enregistrée')
    expect(stored).toContain('lucide-check')
    expect(stored).not.toContain('lucide-circle')
    expect(missing).toContain('À paramétrer')
    expect(missing).toContain('lucide-circle')
    expect(missing).not.toContain('lucide-check')
  })
})

describe('TemplateOptionLabel', () => {
  test('names a stored message template and leaves the others unmarked', () => {
    const stored = renderToStaticMarkup(<TemplateOptionLabel name="note.md" stored />)
    const missing = renderToStaticMarkup(<TemplateOptionLabel name="relance.md" stored={false} />)
    expect(stored).toContain('Modèle note.md, enregistré')
    expect(stored).toContain('lucide-check')
    expect(missing).toContain('relance.md')
    expect(missing).not.toContain('lucide-check')
    expect(missing).not.toContain('enregistré')
  })
})

describe('ModuleMessagesFieldSet', () => {
  test('titles the messages and shows only Ajouter when nothing is stored', () => {
    const html = renderToStaticMarkup(
      <ModuleMessagesFieldSet
        url="http://localhost"
        stored={null}
        onDrafts={() => {}}
        onTouch={() => {}}
      >
        <p>JSON</p>
      </ModuleMessagesFieldSet>
    )
    const json = html.indexOf('>JSON<')
    const title = html.indexOf('Messages')
    const help = html.indexOf('Un JSON est un RCS')
    expect(json).toBeGreaterThan(-1)
    expect(title).toBeGreaterThan(json)
    expect(help).toBeGreaterThan(title)
    expect(html).toContain('Ajouter')
    expect(html).not.toContain('Coller un JSON ou un Markdown')
    expect(html).not.toContain('>Vérifier<')
    expect(html).not.toContain('data-variant="rows"')
  })

  test('shows verify, test and delete on one line, with test disabled', () => {
    const html = renderToStaticMarkup(
      <ModuleMessagesFieldSet
        url="http://localhost"
        stored={JSON.stringify(['{"label":"relance"}'])}
        onDrafts={() => {}}
        onTouch={() => {}}
      >
        <p>JSON</p>
      </ModuleMessagesFieldSet>
    )
    const verifyIndex = html.indexOf('>Vérifier<')
    const testIndex = html.indexOf('>Tester<')
    const removeIndex = html.indexOf('Supprimer le message')
    const tester = html.match(/<button\b[^>]*>Tester<\/button>/)?.[0] ?? ''
    const verifier = html.match(/<button\b[^>]*>Vérifier<\/button>/)?.[0] ?? ''
    expect(html).toContain('flex-nowrap')
    expect(verifyIndex).toBeGreaterThan(-1)
    expect(testIndex).toBeGreaterThan(verifyIndex)
    expect(removeIndex).toBeGreaterThan(testIndex)
    expect(tester).toMatch(/\sdisabled(?:=""|\s|>)/)
    expect(verifier).not.toMatch(/\sdisabled(?:=""|\s|>)/)
    expect(html).not.toContain('Ouvrir')
    expect(html).not.toContain('Téléphone')
  })

  test('asks for a phone or an email and warns that the test is fictive', async () => {
    const notice = 'Les données envoyées et les placeholders sont fictifs'
    async function markup(kind: 'rcs' | 'email', value: string) {
      const host = document.createElement('div')
      document.body.appendChild(host)
      const root = createRoot(host)
      await act(async () => {
        root.render(
          <ModuleMessageTestDialog
            open
            kind={kind}
            value={value}
            sending={false}
            onValue={() => {}}
            onCancel={() => {}}
            onSend={() => {}}
          />
        )
      })
      const html = document.body.innerHTML
      await act(async () => root.unmount())
      host.remove()
      return html
    }
    const phone = await markup('rcs', '')
    const email = await markup('email', 'ada@exemple.fr')
    expect(phone).toContain('Téléphone')
    expect(phone).toContain(notice)
    expect(phone.match(/<button\b[^>]*>Envoyer<\/button>/)?.[0] ?? '').toMatch(/\sdisabled/)
    expect(email).toContain('Email')
    expect(email).not.toContain('>Téléphone<')
    expect(email).toContain(notice)
    expect(email.match(/<button\b[^>]*>Envoyer<\/button>/)?.[0] ?? '').not.toMatch(
      /\sdisabled(?:=""|\s|>)/
    )
  })

  test('sends a verified RCS through the official communication route', async () => {
    const text = JSON.stringify({
      group: 'RCS',
      action: 'Relancer',
      label: 'Relance',
      body: 'Réf {{id_bail}}',
      sms_fallback: 'SMS {{telephones_titulaires}}',
      choices: []
    })
    const sent: SendCommunicationPayload[] = []
    const restoreApi = mockServerApi({
      verifyModuleMessage: async () => ({
        data: {
          kind: 'rcs' as const,
          group: 'RCS',
          action: 'Relancer',
          label: 'Relance',
          body: 'Réf {{id_bail}}',
          sms_fallback: 'SMS {{telephones_titulaires}}',
          choices: []
        }
      }),
      sendCommunication: async (payload: SendCommunicationPayload) => {
        sent.push(payload)
        return { data: { id: 1 } } as never
      }
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    async function click(name: string) {
      const button = [...document.querySelectorAll('button')].find((node) =>
        node.textContent?.includes(name)
      )
      if (!(button instanceof HTMLButtonElement)) throw new Error(name)
      await act(async () => {
        button.click()
        await Bun.sleep(0)
      })
    }
    try {
      await act(async () => {
        root.render(
          <ModuleMessagesFieldSet
            url="http://localhost"
            stored={JSON.stringify([text])}
            onDrafts={() => {}}
            onTouch={() => {}}
          >
            <p>JSON</p>
          </ModuleMessagesFieldSet>
        )
      })
      await click('Vérifier')
      await click('Tester')
      const input = document.querySelector('input')
      if (!(input instanceof HTMLInputElement)) throw new Error('Téléphone')
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
          input,
          '0612345678'
        )
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await click('Envoyer')
      expect(sent).toEqual([
        expect.objectContaining({
          url: 'http://localhost',
          channel: 'rcs',
          module: 'impayes',
          recipient: '0612345678',
          content: {
            action: 'Relancer',
            body: 'Réf BAIL-TEST',
            sms_fallback: 'SMS 0600000000',
            choices: []
          }
        })
      ])
      expect(sent[0]?.targetRef).toMatch(/^test-/)
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })
})

const STORED_CAF_MESSAGE = `---
group: Email à la CAF
action: Contacter la CAF
to: caf
label: Renvoi de quittances
subject: Dossier {{id_bail}} — Transmission des quittances de loyer demandées
email: caf@example.fr
---

Madame, Monsieur,
En réponse à votre demande, vous trouverez ci-joint les quittances de loyer concernant M./Mme [Nom Prénom], allocataire n° [Numéro d'allocataire], pour la période de [Mois/Année] à [Mois/Année].
Ces documents sont transmis afin de permettre l'instruction ou la poursuite de l'examen du dossier de l'allocataire.
Nous restons à votre disposition pour tout renseignement complémentaire ou pour la transmission de toute pièce utile à l'étude de ce dossier.
Nous vous prions d'agréer, Madame, Monsieur, l'expression de nos salutations distinguées.
`

describe('SetupPanel', () => {
  test('renders the stored CAF repayment message', async () => {
    const restoreApi = mockServerApi({
      getAdminSetup: async () => ({
        texts: {
          repayment: '{}',
          'repayment/AGENTS.md': 'réfléchis\n',
          'repayment/messages': JSON.stringify([STORED_CAF_MESSAGE])
        },
        binaries: [
          'repayment/plan.docx',
          'repayment/protocole.docx',
          'repayment/diagnostic.docx',
          'repayment/courrier.docx'
        ],
        ready: { repayment: true }
      })
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(<SetupPanel url="http://localhost" entryId="repayment" onBack={() => {}} />)
        await Bun.sleep(0)
      })
      expect(host.textContent).toContain('Messages')
      expect(host.textContent).toContain('réfléchis')
      expect(host.innerHTML).toContain('Renvoi de quittances')
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })
})

describe('SetupPanel chatbots', () => {
  test('shows the public agent and each other agent', async () => {
    const restoreApi = mockServerApi({
      getAdminSetup: async () => ({
        texts: {
          'chatbots/default': '{ "id": "default" }',
          'chatbots/default/AGENTS.md': 'Consigne publique.',
          'chatbots/cadre': '{ "id": "cadre", "display": "Cadre d\'astreinte" }',
          'chatbots/cadre/AGENTS.md': 'Consigne cadre.'
        },
        binaries: [],
        ready: { 'chatbots/default': false }
      })
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <SetupPanel url="http://localhost" entryId="chatbots/default" onBack={() => {}} />
        )
        await Bun.sleep(0)
      })
      const tabs = [...host.querySelectorAll('[role="tab"]')].map(
        (tab) => tab.getAttribute('aria-label') || tab.textContent?.trim()
      )
      const panels = [...host.querySelectorAll('[role="tabpanel"]')]
      const visible = panels.filter((panel) => !panel.hasAttribute('hidden'))
      const create = host.querySelector('#nouvel-agent')
      expect(host.textContent).toContain('Agents conversationnels')
      expect(host.textContent).toContain('Pierre')
      expect(host.textContent).toContain('http://localhost')
      expect(host.textContent).not.toContain('[agentName]')
      expect(host.textContent).not.toContain('url_page_agent')
      expect(tabs).toEqual(['Agent public', "Cadre d'astreinte", 'Nouvel agent'])
      expect(host.querySelector('#agent-cadre [data-slot="card-title"]')?.textContent).toBe(
        "Agent « Cadre d'astreinte »"
      )
      const cadreAction = host.querySelector('#agent-cadre [data-slot="card-action"]')
      expect(cadreAction?.querySelector('span')?.getAttribute('aria-label')).toBe(
        "Agent « Cadre d'astreinte », enregistré"
      )
      expect(cadreAction?.querySelector('button')?.textContent).toBe('Supprimer')
      expect(host.textContent).not.toContain('Configuration, enregistrée')
      expect(host.textContent).not.toContain('Prompt système, enregistré')
      expect(visible).toHaveLength(1)
      const labels = [...(visible[0]?.querySelectorAll('label') ?? [])].map((label) =>
        label.textContent?.trim()
      )
      expect(labels.slice(0, 3)).toEqual(['Icône', 'Configuration', 'Prompt système'])
      const iconField = visible[0]?.querySelector('[data-orientation="horizontal"]')
      expect(iconField?.textContent).toContain('Icône')
      expect(iconField?.querySelector('input[type="file"]')).not.toBeNull()
      expect(
        [...(iconField?.querySelectorAll('[data-slot="input-group-addon"]') ?? [])].map((addon) =>
          addon.getAttribute('data-align')
        )
      ).toEqual(['inline-start', 'inline-end'])
      const drop = iconField?.querySelector('[data-slot="input-group"]')
      const browse = drop?.querySelector('button')
      expect(drop?.className).toContain('justify-between')
      expect(browse?.textContent).toContain('Parcourir')
      expect(browse?.className).toContain('border-border')
      const manuals = [...(visible[0]?.querySelectorAll('a') ?? [])]
      expect(manuals.map((link) => link.textContent)).toEqual(['documentation', 'documentation'])
      expect(
        manuals.every(
          (link) =>
            link.getAttribute('href') === 'https://charnould.github.io/pierre/utiliser/' &&
            link.getAttribute('target') === '_blank'
        )
      ).toBe(true)
      expect(visible[0]?.textContent).toContain(
        'Saisissez un prompt système conforme à la documentation pour définir le comportement de l’agent.'
      )
      expect(visible[0]?.textContent).not.toContain(
        'Réservé aux collaborateurs auxquels il est attribué.'
      )
      expect(create?.textContent).toContain(
        'Collez ci-dessous un JSON valide, conforme à la documentation.'
      )
      expect(create?.textContent).not.toContain('Identifiant')
      expect(create?.querySelector('input:not([type="checkbox"]):not([type="hidden"])')).toBeNull()
      expect(visible[0]?.textContent).not.toContain('Pièces jointes')
      expect(visible[0]?.textContent).not.toContain('Qui peut utiliser cet agent')
      expect(host.textContent).not.toContain(
        'Sa création ne le rend pas automatiquement accessible aux collaborateurs.'
      )
      expect(host.innerHTML).toContain('rows="3"')
      expect(host.innerHTML).toContain('data-min-lines="3"')
      expect(host.innerHTML).not.toContain('data-max-lines')
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })

  test('records a new agent from the id in its JSON and refuses a duplicate', async () => {
    const written: Array<{ id: string; body: string }> = []
    const texts: Record<string, string> = {
      'chatbots/default': '{ "id": "default" }',
      'chatbots/default/AGENTS.md': 'Consigne publique.',
      'chatbots/cadre': '{ "id": "cadre" }',
      'chatbots/cadre/AGENTS.md': 'Consigne cadre.'
    }
    const restoreApi = mockServerApi({
      getAdminSetup: async () => ({
        texts: { ...texts },
        binaries: [],
        ready: { 'chatbots/default': false }
      }),
      putAdminSetup: async (payload: { id: string; body?: string }) => {
        const body = payload.body ?? ''
        texts[payload.id] = body
        written.push({ id: payload.id, body })
        return { data: { id: payload.id } }
      }
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    async function fill(id: string, value: string) {
      const textarea = host.querySelector(`[id="${id}"]`)
      if (!(textarea instanceof HTMLTextAreaElement)) throw new Error(id)
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
          textarea,
          value
        )
        textarea.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    async function save() {
      const button = [...host.querySelectorAll('button')].find(
        (node) => node.textContent === 'Enregistrer'
      )
      if (!(button instanceof HTMLButtonElement)) throw new Error('Enregistrer')
      await act(async () => {
        button.click()
        await Bun.sleep(0)
      })
    }
    try {
      await act(async () => {
        root.render(
          <SetupPanel url="http://localhost" entryId="chatbots/default" onBack={() => {}} />
        )
        await Bun.sleep(0)
      })
      await fill('chatbots/__draft__', '{ "id": "cadre", "display": "Doublon" }')
      await save()
      expect(host.textContent).toContain('Identifiant déjà utilisé.')
      expect(written.map((row) => row.body)).not.toContain(
        '{ "id": "cadre", "display": "Doublon" }'
      )
      written.length = 0
      await fill('chatbots/__draft__', '{ "id": "astreinte" }')
      await save()
      expect(written).toEqual(
        expect.arrayContaining([
          { id: 'chatbots/astreinte', body: '{ "id": "astreinte" }' },
          { id: 'chatbots/astreinte/AGENTS.md', body: '' }
        ])
      )
      const cadre = written.find((row) => row.id === 'chatbots/cadre')
      expect(cadre?.body).toBe('{ "id": "cadre" }')
      expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe(
        'astreinte'
      )
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })

  test('saves and removes an internal agent when default is unconfigured (null placeholders)', async () => {
    const written: Array<{ id: string; body: string }> = []
    let setupRefreshCount = 0
    const texts: Record<string, string | null> = {
      'chatbots/default': null,
      'chatbots/default/AGENTS.md': null
    }
    const restoreApi = mockServerApi({
      getAdminSetup: async () => ({
        texts: { ...texts },
        binaries: [],
        ready: { 'chatbots/default': false }
      }),
      putAdminSetup: async (payload: { id: string; body?: string }) => {
        const body = payload.body ?? ''
        if (
          payload.id.endsWith('/AGENTS.md') &&
          !body.trim() &&
          payload.id === 'chatbots/default/AGENTS.md'
        ) {
          return { error: { code: 'invalid', message: 'AGENTS.md vide.' } }
        }
        texts[payload.id] = body
        written.push({ id: payload.id, body })
        return { data: { id: payload.id } }
      },
      deleteAdminChatbot: async (payload: { id: string }) => {
        delete texts[`chatbots/${payload.id}`]
        delete texts[`chatbots/${payload.id}/AGENTS.md`]
        return { data: { id: payload.id } }
      },
      getSetup: async () => {
        setupRefreshCount += 1
        return {
          data: {
            name: 'PIERRE',
            timezone: 'Europe/Paris',
            tickets: null,
            repayments: null,
            docxSkillIds: [],
            about: null,
            chatbot: Object.keys(texts).some(
              (key) => key.startsWith('chatbots/') && texts[key] !== null
            )
          }
        }
      }
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    async function fill(id: string, value: string) {
      const textarea = host.querySelector(`[id="${id}"]`)
      if (!(textarea instanceof HTMLTextAreaElement)) throw new Error(id)
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
          textarea,
          value
        )
        textarea.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    async function click(label: string) {
      const button = [...document.querySelectorAll('button')].find(
        (node) => node.textContent?.trim() === label
      )
      if (!(button instanceof HTMLButtonElement)) throw new Error(label)
      await act(async () => {
        button.click()
        await Bun.sleep(0)
      })
    }
    try {
      await act(async () => {
        root.render(
          <SetupPanel url="http://localhost" entryId="chatbots/default" onBack={() => {}} />
        )
        await Bun.sleep(0)
      })
      const json = JSON.stringify({
        id: 'cadre-astreinte',
        display: "Cadre d'astreinte",
        capabilities: ['records', 'knowledge:reference', 'knowledge:public', 'knowledge:internal'],
        access: 'all',
        trace: 'collapsed',
        attachments: true,
        greetings: ["Que s'est-il passé ?"],
        examples: ['Question ?'],
        disclaimer: 'Vérifiez.'
      })
      await fill('chatbots/__draft__', json)
      await click('Enregistrer')

      expect(written.map((row) => row.id)).toEqual([
        'chatbots/cadre-astreinte',
        'chatbots/cadre-astreinte/AGENTS.md'
      ])
      expect(host.textContent).not.toContain('JSON invalide.')
      expect(host.textContent).not.toContain('AGENTS.md vide.')
      expect(setupRefreshCount).toBe(1)
      expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe(
        "Cadre d'astreinte"
      )

      written.length = 0
      await click('Enregistrer')
      expect(written.map((row) => row.id)).toEqual([
        'chatbots/cadre-astreinte',
        'chatbots/cadre-astreinte/AGENTS.md'
      ])
      expect(host.textContent).not.toContain('JSON invalide.')
      expect(host.textContent).not.toContain('AGENTS.md vide.')
      expect(setupRefreshCount).toBe(2)

      await click('Supprimer')
      const confirmButtons = [...document.querySelectorAll('button')].filter(
        (node) => node.textContent?.trim() === 'Supprimer'
      )
      const confirm = confirmButtons[confirmButtons.length - 1]
      if (!(confirm instanceof HTMLButtonElement)) throw new Error('Confirm Supprimer')
      await act(async () => {
        confirm.click()
        await Bun.sleep(0)
      })
      expect(setupRefreshCount).toBe(3)
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })
})

describe('ModuleDocumentsCard', () => {
  test('lists the four repayment documents and checks only the stored row', () => {
    const html = renderToStaticMarkup(
      <ModuleDocumentsCard
        documents={REPAYMENT_DOCUMENTS}
        stored={new Set(['repayment/plan.docx'])}
        onFile={() => {}}
      />
    )
    expect(html).toContain('Documents')
    expect(html).toContain('Plan d’apurement')
    expect(html).toContain('Protocole de cohésion sociale')
    expect(html).toContain('Diagnostic social et financier')
    expect(html).toContain('Courrier standard')
    expect(html).toContain('Plan d’apurement, enregistré')
    expect(html).not.toContain('Protocole de cohésion sociale, enregistré')
    expect(html).not.toContain('Avancement')
    expect(html.split('lucide-check').length - 1).toBe(1)
  })
})

describe('SetupPanel insurance', () => {
  test('pre-fills default workflow JSON, 6 messages and derives .docx rows live from workflow', async () => {
    const restoreApi = mockServerApi({
      getAdminSetup: async () => ({
        texts: {
          insurance: null,
          'insurance/messages': null,
          'insurance/AGENTS.md': null
        },
        binaries: ['insurance/letters/courrier_1.docx'],
        ready: { insurance: true }
      }),
      getAdminKnowledge: async () => ({
        data: {
          sources: [],
          coreDataTables: [],
          coreMeta: null
        }
      })
    })
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(<SetupPanel url="https://pierre.test" entryId="insurance" onBack={() => {}} />)
        await Bun.sleep(0)
      })
      expect(host.textContent).toContain('Assurances')
      expect(host.textContent).toContain('Courrier postal — Relance écrite')
      expect(host.textContent).toContain('LRAR — Mise en demeure (art. 7 g)')
      const textareas = [...host.querySelectorAll('textarea')]
      // 1 JSON config textarea + 6 pre-filled default messages
      expect(textareas.length).toBeGreaterThanOrEqual(7)
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })
})

describe('SetupPanel capabilities and access', () => {
  test('saves module capabilities into settings ai/capabilities and omits global capabilities on report', async () => {
    const written: Array<{ id: string; body: string }> = []
    const restoreApi = mockServerApi({
      getAdminSetup: async () => ({
        texts: {
          'about/AGENTS.md': 'Consignes synthèse.',
          'report/AGENTS.md': 'Consignes rapport.',
          'ai/capabilities': JSON.stringify({
            replies: ['records', 'knowledge:reference']
          })
        },
        binaries: [],
        ready: { 'about/AGENTS.md': true, 'report/AGENTS.md': true }
      }),
      getAdminKnowledge: async () => ({
        data: {
          sources: [
            {
              id: 'src-restricted',
              originalName: 'procedure-confidentielle.md',
              fileType: 'md',
              sizeBytes: 120,
              contentHash: 'a'.repeat(64),
              fileHash: 'a'.repeat(64),
              title: 'Procédure confidentielle',
              sheetName: null,
              headerRow: null,
              headerHash: null,
              visibility: 'restricted',
              coreDataTable: null,
              createdAt: '2026-11-01T10:00:00.000Z',
              updatedAt: '2026-11-01T10:00:00.000Z'
            }
          ],
          coreDataTables: [],
          coreMeta: null
        }
      }),
      putAdminSetup: async (payload: { id: string; body?: string }) => {
        written.push({ id: payload.id, body: payload.body ?? '' })
        return { data: { id: payload.id } }
      }
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <SetupPanel url="https://pierre.test" entryId="about/AGENTS.md" onBack={() => {}} />
        )
        await Bun.sleep(0)
      })
      expect(host.textContent).toContain('Capacités et connaissances')
      expect(host.textContent).toContain('Procédure confidentielle')

      const internalLabel = [...host.querySelectorAll('label')].find(
        (el) => el.textContent?.trim() === 'Sources internes'
      )
      const restrictedLabel = [...host.querySelectorAll('label')].find(
        (el) => el.textContent?.trim() === 'Procédure confidentielle'
      )
      const internalCheckbox = internalLabel?.getAttribute('for')
        ? host.querySelector(`[id="${internalLabel.getAttribute('for')}"]`)
        : null
      const restrictedCheckbox = restrictedLabel?.getAttribute('for')
        ? host.querySelector(`[id="${restrictedLabel.getAttribute('for')}"]`)
        : null
      if (
        !(internalCheckbox instanceof HTMLElement) ||
        !(restrictedCheckbox instanceof HTMLElement)
      )
        throw new Error('Missing capability checkboxes')

      await act(async () => {
        internalCheckbox.click()
        restrictedCheckbox.click()
        await Bun.sleep(0)
      })

      const saveBtn = [...host.querySelectorAll('button')].find(
        (node) => node.textContent?.trim() === 'Enregistrer'
      )
      if (!(saveBtn instanceof HTMLButtonElement)) throw new Error('Enregistrer')
      await act(async () => {
        saveBtn.click()
        await Bun.sleep(0)
      })

      const capsWrite = written.find((row) => row.id === 'ai/capabilities')
      expect(capsWrite).toBeDefined()
      expect(JSON.parse(capsWrite!.body)).toEqual({
        replies: ['records', 'knowledge:reference'],
        about: ['records', 'knowledge:reference', 'knowledge:public', 'source:src-restricted']
      })

      await act(async () => {
        root.render(
          <SetupPanel url="https://pierre.test" entryId="report/AGENTS.md" onBack={() => {}} />
        )
        await Bun.sleep(0)
      })
      expect(host.textContent).not.toContain('Capacités et connaissances')
      expect(host.textContent).not.toContain('Procédure confidentielle')
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })

  test('loads profiles for internal chatbot access selector and patches capabilities + attachments', async () => {
    const written: Array<{ id: string; body: string }> = []
    const restoreApi = mockServerApi({
      getAdminSetup: async () => ({
        texts: {
          'chatbots/default': JSON.stringify({
            id: 'default',
            display: 'PIERRE',
            capabilities: ['knowledge:reference', 'knowledge:public'],
            trace: 'none',
            attachments: false,
            greetings: ['Bonjour'],
            examples: ['Question ?'],
            disclaimer: 'Vérifiez.'
          }),
          'chatbots/default/AGENTS.md': 'Public.',
          'chatbots/astreinte': JSON.stringify({
            id: 'astreinte',
            display: 'Astreinte',
            capabilities: [
              'records',
              'knowledge:reference',
              'knowledge:public',
              'knowledge:internal'
            ],
            access: { profiles: ['prof-1'] },
            trace: 'collapsed',
            attachments: true,
            greetings: ['Bonjour'],
            examples: ['Question ?'],
            disclaimer: 'Vérifiez.'
          }),
          'chatbots/astreinte/AGENTS.md': 'Interne.'
        },
        binaries: [],
        ready: { 'chatbots/default': true }
      }),
      getAdminUsers: async () => ({
        data: {
          users: [],
          modules: [],
          profiles: [
            { id: 'prof-1', name: 'Chargés de clientèle', moduleIds: ['tickets'] },
            { id: 'prof-2', name: 'Recouvrement', moduleIds: ['repayment'] }
          ]
        }
      }),
      getAdminKnowledge: async () => ({
        data: { sources: [], coreDataTables: [], coreMeta: null }
      }),
      putAdminSetup: async (payload: { id: string; body?: string }) => {
        written.push({ id: payload.id, body: payload.body ?? '' })
        return { data: { id: payload.id } }
      }
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <SetupPanel url="https://pierre.test" entryId="chatbots/default" onBack={() => {}} />
        )
        await Bun.sleep(0)
      })
      const internalTab = [...host.querySelectorAll('[role="tab"]')].find(
        (el) => el.textContent?.trim() === 'Astreinte'
      )
      if (!(internalTab instanceof HTMLElement)) throw new Error('Astreinte tab')
      await act(async () => {
        internalTab.click()
        await Bun.sleep(0)
      })
      const panel = host.querySelector('#agent-astreinte')
      expect(panel?.textContent).toContain('Qui peut utiliser cet agent')
      expect(panel?.textContent).toContain('Chargés de clientèle')
      expect(panel?.textContent).toContain('Recouvrement')
      expect(panel?.textContent).toContain('Autoriser les pièces jointes')

      const prof2Label = [...(panel?.querySelectorAll('label') ?? [])].find(
        (el) => el.textContent?.trim() === 'Recouvrement'
      )
      const prof2Input = prof2Label?.querySelector('input[type="checkbox"]')
      const attachLabel = [...(panel?.querySelectorAll('label') ?? [])].find(
        (el) => el.textContent?.trim() === 'Autoriser les pièces jointes'
      )
      const attachSwitch = attachLabel?.getAttribute('for')
        ? panel?.querySelector(`[id="${attachLabel.getAttribute('for')}"]`)
        : null
      if (!(prof2Input instanceof HTMLElement) || !(attachSwitch instanceof HTMLElement))
        throw new Error('Missing profile checkbox or attachments switch')

      await act(async () => {
        prof2Input.click()
        attachSwitch.click()
        await Bun.sleep(0)
      })

      const saveBtn = [...host.querySelectorAll('button')].find(
        (node) => node.textContent?.trim() === 'Enregistrer'
      )
      if (!(saveBtn instanceof HTMLButtonElement)) throw new Error('Enregistrer')
      await act(async () => {
        saveBtn.click()
        await Bun.sleep(0)
      })

      const savedAstreinte = written.find((row) => row.id === 'chatbots/astreinte')
      expect(savedAstreinte).toBeDefined()
      const parsed = JSON.parse(savedAstreinte!.body) as {
        access: { profiles: string[] }
        attachments: boolean
      }
      expect(parsed.access).toEqual({ profiles: ['prof-1', 'prof-2'] })
      expect(parsed.attachments).toBe(false)
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })
})
