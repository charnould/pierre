import { describe, expect, test } from 'bun:test'

import type { AutomationRecord } from '@pierre/shared/automations'
import { DEFAULT_AUTOMATION_SCHEDULE } from '@pierre/shared/schedule'
import { mockServerApi } from '@test/dom-harness'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { AutomationsView } from './automations-view'

function automationRecord(overrides: Partial<AutomationRecord> = {}): AutomationRecord {
  return {
    id: 'auto-1',
    type: 'report',
    name: 'Rapport hebdo',
    description: 'Synthèse hebdomadaire',
    status: 'scheduled',
    owner: 'alice@example.org',
    mentions: [],
    schedule: DEFAULT_AUTOMATION_SCHEDULE,
    nextRunAt: '2026-12-31T08:00:00.000Z',
    lastRunAt: null,
    lastRunStatus: null,
    config: {
      prompt: 'Produis le rapport.',
      maxReports: 6,
      capabilities: ['records', 'knowledge:reference', 'knowledge:public', 'knowledge:internal']
    },
    ...overrides
  }
}

describe('AutomationsView capabilities editor', () => {
  test('bounds capabilities to the current owner rights on creation and submits selected capabilities', async () => {
    const created: Array<Record<string, unknown>> = []
    const restoreApi = mockServerApi({
      getAutomations: async () => ({ data: [] }),
      getUsers: async () => ({ data: [] }),
      createAutomation: async (payload: Record<string, unknown>) => {
        created.push(payload)
        return { data: automationRecord() }
      }
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <AutomationsView
            hidden={false}
            agentName="PIERRE"
            userLogin="alice@example.org"
            userModuleIds={['automations']}
            isAdministrator={false}
            settings={{ url: 'https://pierre.test' }}
          />
        )
        await Bun.sleep(0)
      })

      const newBtn = [...host.querySelectorAll('button')].find((node) =>
        node.textContent?.includes('Créer une automatisation')
      )
      if (!(newBtn instanceof HTMLButtonElement)) throw new Error('Créer une automatisation')
      await act(async () => {
        newBtn.click()
        await Bun.sleep(0)
      })

      expect(document.body.textContent).toContain('Capacités et connaissances')
      const writeLabel = [...document.body.querySelectorAll('label')].find(
        (el) => el.textContent?.trim() === 'Publication d’activités (@agent)'
      )
      const writeField = writeLabel?.closest('[data-slot="field"]')
      expect(writeField?.getAttribute('data-disabled')).toBe('true')
      const writeCheckbox = writeLabel?.getAttribute('for')
        ? document.body.querySelector(`[id="${writeLabel.getAttribute('for')}"]`)
        : null
      expect(
        writeCheckbox?.hasAttribute('disabled') || writeCheckbox?.hasAttribute('data-disabled')
      ).toBe(true)

      const saveBtn = [...document.body.querySelectorAll('button')].find((node) =>
        node.textContent?.includes("Programmer l'automatisation")
      )
      if (!(saveBtn instanceof HTMLButtonElement)) throw new Error('Programmer')
      await act(async () => {
        saveBtn.click()
        await Bun.sleep(0)
      })

      expect(created).toHaveLength(1)
      expect(created[0]?.['capabilities']).toEqual([
        'records',
        'knowledge:reference',
        'knowledge:public',
        'knowledge:internal'
      ])
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })

  test('bounds capabilities to the automation owner when an admin edits another collaborator automation', async () => {
    const patched: Array<Record<string, unknown>> = []
    const restoreApi = mockServerApi({
      getAutomations: async () => ({
        data: [
          automationRecord({
            owner: 'bob@example.org',
            config: {
              prompt: 'Rapport Bob',
              maxReports: 6,
              capabilities: ['records', 'activities:write', 'knowledge:reference']
            }
          })
        ]
      }),
      getUsers: async () => ({ data: [] }),
      getAdminUsers: async () => ({
        data: {
          users: [
            {
              email: 'bob@example.org',
              isAdministrator: false,
              moduleIds: [],
              profileId: null
            }
          ],
          modules: [],
          profiles: []
        }
      }),
      getAdminKnowledge: async () => ({
        data: {
          sources: [
            {
              id: 'src-secret',
              originalName: 'secret.md',
              fileType: 'md',
              sizeBytes: 10,
              contentHash: 'a'.repeat(64),
              fileHash: 'a'.repeat(64),
              title: 'Note restreinte',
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
      patchAutomation: async (payload: { patch: Record<string, unknown> }) => {
        patched.push(payload.patch)
        return { data: automationRecord() }
      }
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <AutomationsView
            hidden={false}
            agentName="PIERRE"
            userLogin="admin@example.org"
            userModuleIds={['automations', 'tickets', 'repayment']}
            isAdministrator
            settings={{ url: 'https://pierre.test' }}
          />
        )
        await Bun.sleep(0)
      })

      const row = [...host.querySelectorAll('li, button')].find((node) =>
        node.textContent?.includes('Rapport hebdo')
      )
      if (!(row instanceof HTMLElement)) throw new Error('Rapport hebdo row')
      await act(async () => {
        row.click()
        await Bun.sleep(0)
      })

      expect(document.body.textContent).toContain('borné aux droits de bob@example.org')
      expect(document.body.textContent).toContain('Note restreinte')

      const restrictedLabel = [...document.body.querySelectorAll('label')].find(
        (el) => el.textContent?.trim() === 'Note restreinte'
      )
      const restrictedBox = restrictedLabel?.getAttribute('for')
        ? document.body.querySelector(`[id="${restrictedLabel.getAttribute('for')}"]`)
        : null
      if (!(restrictedBox instanceof HTMLElement)) throw new Error('Note restreinte checkbox')
      await act(async () => {
        restrictedBox.click()
        await Bun.sleep(0)
      })

      const saveBtn = [...document.body.querySelectorAll('button')].find(
        (node) => node.textContent?.trim() === 'Sauvegarder'
      )
      if (!(saveBtn instanceof HTMLButtonElement)) throw new Error('Sauvegarder')
      await act(async () => {
        saveBtn.click()
        await Bun.sleep(0)
      })

      expect(patched).toHaveLength(1)
      // Bob has 0 modules, so both `records` and `activities:write` are clamped out
      expect(patched[0]?.['capabilities']).toEqual(['knowledge:reference', 'source:src-secret'])
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })
})
