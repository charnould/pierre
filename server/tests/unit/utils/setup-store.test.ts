import { describe, expect, it } from 'bun:test'

import { DEFAULT_INSURANCE_CONFIG, DEFAULT_INSURANCE_MESSAGES } from '../../../../shared/insurance'
import { openDatastore } from '../../../utils/datastore-db'
import { writeOttoCoreMetaInDb } from '../../../utils/knowledge/knowledge-sources'
import {
  aboutReady,
  anyChatbotReady,
  defaultChatbotReady,
  deleteInternalChatbot,
  insuranceConfig,
  insuranceMessages,
  internalChatbot,
  moduleActions,
  moduleInstructions,
  readSetupBytes,
  REPAYMENT_DOCUMENT_IDS,
  repaymentGaps,
  repaymentMessages,
  repaymentReady,
  SetupError,
  setupFileContentType,
  skillPrompt,
  ticketsReady,
  timezone,
  writeSetup
} from '../../../utils/setup-store'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { repaymentSchedule } from '../../seed-setup'

withTestDatastore('setup_store', { scope: 'each', init: 'migrate' })

function repaymentBody(schedule?: object): string {
  return JSON.stringify({
    phases: ['Non traités', 'Partis'],
    actions: {
      dossier: ['Analyser'],
      lot: ['Relancer']
    },
    tags: ['décès'],
    ...(schedule ? { schedule } : {})
  })
}

describe('setup store', () => {
  it('stores a valid tickets document before the docx, without marking the entry ready', async () => {
    const body = JSON.stringify({
      buckets: [{ id: 'non_traitees', label: 'Réclamations' }],
      actions: { dossier: ['Analyser le dossier'] },
      tags: ['Urgent']
    })
    await writeSetup('tickets', new TextEncoder().encode(body))
    expect(ticketsReady()).toBeNull()
  })

  it('serves the built-in report prompt and rejects writing automations/AGENTS.md', async () => {
    const prompt = skillPrompt('report')
    expect(prompt).toContain('{{automation-prompt}}')
    expect(prompt).toContain('{{knowledge-schema}}')
    expect(prompt).toContain('<article class="report">')
    await expect(
      writeSetup('automations/AGENTS.md', new TextEncoder().encode('# Rapport'))
    ).rejects.toThrow('pièce inconnue.')
  })

  it('rejects empty or malformed JSON with French SetupError messages', async () => {
    await expect(writeSetup('tickets', new TextEncoder().encode(''))).rejects.toThrow(
      'JSON invalide.'
    )
    await expect(writeSetup('tickets', new TextEncoder().encode('{'))).rejects.toThrow(
      'JSON invalide.'
    )
    await expect(writeSetup('repayment/messages', new TextEncoder().encode('{'))).rejects.toThrow(
      'JSON invalide.'
    )
  })

  it('defaults timezone to Europe/Paris until a Core Data manifesto is stored', async () => {
    expect(timezone()).toBe('Europe/Paris')
    await writeSetup(
      'global',
      new TextEncoder().encode('{"name":"PIERRE","timezone":"Indian/Reunion"}')
    )
    expect(timezone()).toBe('Europe/Paris')
    const db = openDatastore()
    try {
      writeOttoCoreMetaInDb(
        db,
        new TextEncoder().encode(
          JSON.stringify({
            version_standard: '1.0',
            fuseau_horaire_iana: 'Indian/Reunion',
            extractions: {
              'core.patrimoine.csv': '2026-06-15T06:00:00',
              'core.baux.csv': '2026-06-15T06:00:00',
              'core.communes.csv': '2026-06-15T06:00:00'
            }
          })
        )
      )
    } finally {
      db.close()
    }
    expect(timezone()).toBe('Indian/Reunion')
  })

  it('pretty-prints stored JSON with JSON.stringify', async () => {
    await writeSetup('global', new TextEncoder().encode('{"name":"PIERRE"}'))
    const db = openDatastore()
    try {
      const row = db
        .query<{ value: Uint8Array }, [string]>('SELECT value FROM settings WHERE key = ?')
        .get('global')
      expect(new TextDecoder().decode(row!.value)).toBe('{\n  "name": "PIERRE"\n}\n')
    } finally {
      db.close()
    }
  })

  it('strips retired enabled and reasoning_effort keys when storing chatbots/default', async () => {
    await writeSetup(
      'chatbots/default',
      new TextEncoder().encode(
        JSON.stringify({
          id: 'default',
          display: 'PIERRE',
          enabled: true,
          reasoning_effort: 'medium',
          capabilities: ['knowledge:public'],
          attachments: false,
          trace: 'none',
          greetings: ['Bonjour'],
          examples: ['Question'],
          disclaimer: 'Vérifier.'
        })
      )
    )
    const db = openDatastore()
    try {
      const row = db
        .query<{ value: Uint8Array }, [string]>('SELECT value FROM settings WHERE key = ?')
        .get('chatbots/default')
      const stored = JSON.parse(new TextDecoder().decode(row!.value)) as Record<string, unknown>
      expect('enabled' in stored).toBe(false)
      expect('reasoning_effort' in stored).toBe(false)
    } finally {
      db.close()
    }
  })

  it('rejects a repayment document without a schedule', async () => {
    await expect(
      writeSetup('repayment', new TextEncoder().encode(repaymentBody()))
    ).rejects.toThrow('repayment.schedule requis.')
  })

  it('rejects schedule days that are missing, empty, out of range, or repeated', async () => {
    const invalid: [unknown, string][] = [
      [undefined, 'schedule.allowedDays requis.'],
      [[], 'schedule.allowedDays requis.'],
      [[0], 'schedule.allowedDays[0]'],
      [[32], 'schedule.allowedDays[0]'],
      [[1, 1], 'schedule.allowedDays « 1 » en double.']
    ]
    for (const [allowedDays, message] of invalid) {
      const schedule = { ...repaymentSchedule, allowedDays }
      if (allowedDays === undefined) delete schedule.allowedDays
      await expect(
        writeSetup('repayment', new TextEncoder().encode(repaymentBody(schedule)))
      ).rejects.toThrow(message)
    }
  })

  it('rejects a repayment threshold that cannot be confirmed', async () => {
    const schedule = {
      ...repaymentSchedule,
      confirmAfterInstallments: { '36': 'Trop tard.' }
    }
    await expect(
      writeSetup('repayment', new TextEncoder().encode(repaymentBody(schedule)))
    ).rejects.toThrow('schedule.confirmAfterInstallments.36')
  })

  it('rejects an unknown repayment key and the reserved phase', async () => {
    const body = JSON.parse(repaymentBody(repaymentSchedule)) as Record<string, unknown>
    await expect(
      writeSetup('repayment', new TextEncoder().encode(JSON.stringify({ ...body, buckets: [] })))
    ).rejects.toThrow('clé inconnue')
    await expect(
      writeSetup(
        'repayment',
        new TextEncoder().encode(
          JSON.stringify({ ...body, phases: ['Non traités', 'À reclasser'] })
        )
      )
    ).rejects.toThrow('réservé')
  })

  it('keeps repayment closed until the four word documents are stored', async () => {
    const docx = new Uint8Array([0x50, 0x4b, 0x03, 0x04])
    await writeSetup('repayment', new TextEncoder().encode(repaymentBody(repaymentSchedule)))
    await writeSetup('repayment/AGENTS.md', new TextEncoder().encode('Impayés.'))
    expect(repaymentMessages()).toEqual([])
    expect(repaymentReady()).toBeNull()
    expect(repaymentGaps()).toEqual([
      'Plan d’apurement',
      'Protocole de cohésion sociale',
      'Diagnostic social et financier',
      'Courrier standard'
    ])
    for (const id of REPAYMENT_DOCUMENT_IDS.slice(0, 3)) await writeSetup(id, docx)
    expect(repaymentReady()).toBeNull()
    expect(repaymentGaps()).toEqual(['Courrier standard'])
    await writeSetup(REPAYMENT_DOCUMENT_IDS[3], docx)
    expect(repaymentReady()?.phases).toEqual(['Non traités', 'Partis'])
    expect(repaymentGaps()).toEqual([])
    const db = openDatastore()
    try {
      db.run(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        ['repayment/messages', new TextEncoder().encode('{')]
      )
    } finally {
      db.close()
    }
    expect(repaymentMessages()).toEqual([])
    expect(repaymentGaps()).toEqual([])
    expect(repaymentReady()?.phases).toEqual(['Non traités', 'Partis'])
  })

  it('rejects the retired repayment template id', async () => {
    await expect(
      writeSetup('repayment/template.docx', new Uint8Array([0x50, 0x4b, 0x03, 0x04]))
    ).rejects.toThrow('pièce inconnue.')
  })

  it('rejects a tickets document without the system bucket', async () => {
    const body = JSON.stringify({
      buckets: [{ id: 'autre', label: 'Autre' }],
      actions: { dossier: ['Analyser le dossier'] },
      tags: ['Urgent']
    })
    await expect(writeSetup('tickets', new TextEncoder().encode(body))).rejects.toBeInstanceOf(
      SetupError
    )
  })

  it('validates actions: { dossier, lot? } and exposes moduleActions()', async () => {
    await expect(
      writeSetup(
        'tickets',
        new TextEncoder().encode(
          JSON.stringify({
            buckets: [{ id: 'non_traitees', label: 'Réclamations' }],
            actions: { dossier: ['Analyser'], extra: [] },
            tags: ['Urgent']
          })
        )
      )
    ).rejects.toThrow('clé inconnue')

    await expect(
      writeSetup(
        'tickets',
        new TextEncoder().encode(
          JSON.stringify({
            buckets: [{ id: 'non_traitees', label: 'Réclamations' }],
            actions: { dossier: ['Analyser', 'Analyser'] },
            tags: ['Urgent']
          })
        )
      )
    ).rejects.toThrow('en double')

    await writeSetup(
      'tickets',
      new TextEncoder().encode(
        JSON.stringify({
          buckets: [{ id: 'non_traitees', label: 'Réclamations' }],
          actions: { dossier: ['Analyser le dossier'] },
          tags: ['Urgent']
        })
      )
    )
    await writeSetup('tickets/AGENTS.md', new TextEncoder().encode('Répondre.'))
    await writeSetup('tickets/letter.docx', new Uint8Array([0x50, 0x4b, 0x03, 0x04]))
    expect(moduleActions('reclamations')).toEqual({
      dossier: ['Analyser le dossier'],
      lot: []
    })
    expect(moduleActions('automatisations')).toEqual({ dossier: [], lot: [] })
  })

  it('considers chatbots ready when an internal agent is complete without a public default', async () => {
    expect(anyChatbotReady()).toBe(false)
    expect(defaultChatbotReady()).toBeNull()

    await writeSetup(
      'chatbots/cadre-astreinte',
      new TextEncoder().encode(
        JSON.stringify({
          id: 'cadre-astreinte',
          display: "Cadre d'astreinte",
          capabilities: [
            'records',
            'knowledge:reference',
            'knowledge:public',
            'knowledge:internal'
          ],
          trace: 'collapsed',
          attachments: true,
          greetings: ["Que s'est-il passé ?"],
          examples: ['Question ?'],
          disclaimer: 'Vérifiez.'
        })
      )
    )
    expect(anyChatbotReady()).toBe(false)

    await writeSetup('chatbots/cadre-astreinte/AGENTS.md', new TextEncoder().encode('réfléchis'))
    expect(defaultChatbotReady()).toBeNull()
    expect(anyChatbotReady()).toBe(true)
    expect(internalChatbot('cadre-astreinte')?.['access']).toBe('all')

    // Valid access modes are accepted and deduplicated
    await writeSetup(
      'chatbots/cadre-astreinte',
      new TextEncoder().encode(
        JSON.stringify({
          id: 'cadre-astreinte',
          display: "Cadre d'astreinte",
          access: { modules: ['tickets', 'tickets', 'repayment'] },
          capabilities: [
            'records',
            'knowledge:reference',
            'knowledge:public',
            'knowledge:internal'
          ],
          trace: 'collapsed',
          attachments: true,
          greetings: ["Que s'est-il passé ?"],
          examples: ['Question ?'],
          disclaimer: 'Vérifiez.'
        })
      )
    )
    expect(internalChatbot('cadre-astreinte')?.['access']).toEqual({
      modules: ['tickets', 'repayment']
    })

    // access is forbidden on default public chatbot
    await expect(
      writeSetup(
        'chatbots/default',
        new TextEncoder().encode(
          JSON.stringify({
            id: 'default',
            display: 'Public',
            access: 'all',
            capabilities: ['knowledge:reference', 'knowledge:public'],
            trace: 'collapsed',
            attachments: false,
            greetings: ['Bonjour'],
            examples: ['Question ?'],
            disclaimer: 'Vérifiez.'
          })
        )
      )
    ).rejects.toThrow(/access/)

    deleteInternalChatbot('cadre-astreinte')
    expect(anyChatbotReady()).toBe(false)
  })

  it('considers default public chatbot ready without a custom icon uploaded', async () => {
    await writeSetup(
      'chatbots/default',
      new TextEncoder().encode(
        JSON.stringify({
          id: 'default',
          display: 'Public',
          capabilities: ['knowledge:reference', 'knowledge:public'],
          trace: 'collapsed',
          attachments: false,
          greetings: ['Bonjour'],
          examples: ['Question ?'],
          disclaimer: 'Vérifiez.'
        })
      )
    )
    expect(defaultChatbotReady()).toBeNull()

    await writeSetup('chatbots/default/AGENTS.md', new TextEncoder().encode('réfléchis'))
    expect(defaultChatbotReady()).not.toBeNull()
  })

  it('treats module AGENTS.md as optional and allows clearing them', async () => {
    expect(aboutReady()).toEqual({ prompt: '' })
    await writeSetup(
      'tickets',
      new TextEncoder().encode(
        JSON.stringify({
          buckets: [{ id: 'non_traitees', label: 'Réclamations' }],
          actions: { dossier: ['Analyser le dossier'] },
          tags: ['Urgent']
        })
      )
    )
    await writeSetup('tickets/letter.docx', new Uint8Array([0x50, 0x4b, 0x03, 0x04]))
    expect(ticketsReady()).not.toBeNull()
    expect(moduleInstructions('reclamations')).toBeNull()

    await writeSetup('tickets/AGENTS.md', new TextEncoder().encode('Ton médiéval.'))
    expect(moduleInstructions('reclamations')).toBe('Ton médiéval.')
    await writeSetup('tickets/AGENTS.md', new TextEncoder().encode('   '))
    expect(moduleInstructions('reclamations')).toBeNull()

    await writeSetup('report/AGENTS.md', new TextEncoder().encode('Synthèse direction.'))
    expect(moduleInstructions('automatisations')).toBe('Synthèse direction.')
  })

  it('rasterizes icon.svg into PNG phone icons', async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#000"/></svg>'
    await writeSetup('chatbots/icons/icon.svg', new TextEncoder().encode(svg))
    for (const id of [
      'chatbots/icons/apple-touch-icon.png',
      'chatbots/icons/icon-192.png',
      'chatbots/icons/icon-512.png'
    ]) {
      const png = readSetupBytes(id)
      expect(png).not.toBeNull()
      expect(Array.from(png!.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47])
    }
  })

  it('stores insurance config, messages, AGENTS.md and dynamic workflow .docx letters', async () => {
    expect(insuranceConfig()).toEqual(DEFAULT_INSURANCE_CONFIG)
    expect(insuranceMessages()).toHaveLength(6)
    expect(skillPrompt('insurance')).toContain('{{workflow-payload}}')
    expect(moduleActions('assurances').dossier).toContain('Appeler le locataire')

    await writeSetup(
      'insurance',
      new TextEncoder().encode(JSON.stringify({ ...DEFAULT_INSURANCE_CONFIG, window_days: 30 }))
    )
    expect(insuranceConfig().window_days).toBe(30)

    await writeSetup(
      'insurance/messages',
      new TextEncoder().encode(JSON.stringify(DEFAULT_INSURANCE_MESSAGES))
    )
    expect(insuranceMessages()).toHaveLength(6)

    await writeSetup('insurance/AGENTS.md', new TextEncoder().encode('Ton sobre et clair.'))
    expect(moduleInstructions('assurances')).toBe('Ton sobre et clair.')

    expect(setupFileContentType('insurance/letters/courrier_1.docx')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
    expect(setupFileContentType('insurance/letters/Bad-Name.docx')).toBeNull()
    await writeSetup('insurance/letters/courrier_1.docx', new Uint8Array([0x50, 0x4b, 0x03, 0x04]))
    expect(readSetupBytes('insurance/letters/courrier_1.docx')).not.toBeNull()
    await expect(
      writeSetup('insurance/letters/lrar_1.docx', new Uint8Array([0x00, 0x01, 0x02, 0x03]))
    ).rejects.toThrow('docx requis.')
  })
})
