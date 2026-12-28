import { describe, expect, test } from 'bun:test'

import type { KnowledgeSource, WorkbookInspectSheet } from '@pierre/shared/knowledge'
import { mockServerApi } from '@test/dom-harness'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import {
  createInitialSheetDraft,
  detectHeaderRow,
  evaluateSheetDraft,
  KnowledgeSourceDialog
} from './knowledge-source-dialog'

const inspectSheet: WorkbookInspectSheet = {
  name: 'Patrimoine',
  totalRows: 5,
  columnStats: [
    { colIndex: 0, colLetter: 'A', lastNonEmptyRow: 5, lastOwnRow: 5 },
    { colIndex: 1, colLetter: 'B', lastNonEmptyRow: 5, lastOwnRow: 5 }
  ],
  rows: [
    {
      rowNumber: 1,
      cells: [
        { value: 'Bandeau titre', own: true },
        { value: null, own: false }
      ]
    },
    {
      rowNumber: 2,
      cells: [
        { value: 'Code', own: true },
        { value: 'Adresse', own: true }
      ]
    },
    {
      rowNumber: 3,
      cells: [
        { value: 'RES-1', own: true },
        { value: '10 rue des Lilas', own: true }
      ]
    }
  ]
}

function existingSource(overrides: Partial<KnowledgeSource> = {}): KnowledgeSource {
  return {
    id: 'src-1',
    originalName: 'Carnet.xlsx',
    fileType: 'xlsx',
    sizeBytes: 10,
    contentHash: 'a'.repeat(64),
    fileHash: 'a'.repeat(64),
    title: 'Patrimoine immobilier',
    sheetName: 'Patrimoine',
    headerRow: 2,
    headerHash: 'b'.repeat(64),
    visibility: 'public',
    coreDataTable: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    ...overrides
  }
}

describe('KnowledgeWorkbookImportDialog helpers', () => {
  test('auto-detects the first valid header row for a new sheet', () => {
    expect(detectHeaderRow(inspectSheet)).toBe(2)
    expect(createInitialSheetDraft(inspectSheet, null)).toEqual({
      headerRow: 2,
      title: 'Patrimoine'
    })
  })

  test('keeps an existing sheet headerRow when still valid and auto-recovers when headers shifted', () => {
    expect(createInitialSheetDraft(inspectSheet, existingSource({ headerRow: 2 }))).toEqual({
      headerRow: 2,
      title: 'Patrimoine immobilier'
    })

    // Previously row 1 was configured, now row 1 is a banner and row 2 is valid -> auto-detects row 2
    expect(createInitialSheetDraft(inspectSheet, existingSource({ headerRow: 1 }))).toEqual({
      headerRow: 2,
      title: 'Patrimoine immobilier'
    })
  })

  test('reports untitled columns on the wrong row and succeeds on the real header row', () => {
    expect(evaluateSheetDraft(inspectSheet, { headerRow: 1, title: 'Patrimoine' })).toEqual({
      kind: 'error',
      message: 'Colonne sans titre : B.'
    })

    expect(evaluateSheetDraft(inspectSheet, { headerRow: 2, title: 'Patrimoine' })).toMatchObject({
      kind: 'ok',
      validation: {
        ok: true,
        columns: [
          { colLetter: 'A', name: 'code' },
          { colLetter: 'B', name: 'adresse' }
        ]
      }
    })
  })

  test('asks to load more rows when headerRow exceeds the loaded preview window', () => {
    expect(evaluateSheetDraft(inspectSheet, { headerRow: 4, title: 'Patrimoine' })).toMatchObject({
      kind: 'error',
      needsMoreRows: true
    })
  })
})

describe('KnowledgeSourceDialog visibility', () => {
  test('shows visibility selector for intakes (default Restreint) and ordinary docs, and sends visibility on save', async () => {
    const patches: Array<Record<string, unknown>> = []
    const intakeSource = existingSource({
      id: 'intake-1',
      originalName: 'intake:enquete_parc',
      fileType: 'intake',
      title: 'Enquête satisfaction',
      sheetName: null,
      headerRow: null,
      headerHash: null,
      visibility: 'restricted'
    })
    const restoreApi = mockServerApi({
      patchKnowledgeSource: async (payload: Record<string, unknown>) => {
        patches.push(payload)
        return { data: { source: intakeSource } }
      }
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <KnowledgeSourceDialog
            url="https://pierre.test"
            source={intakeSource}
            onClose={() => {}}
            onSaved={() => {}}
          />
        )
        await Bun.sleep(0)
      })
      expect(document.body.textContent).toContain('Visibilité')
      expect(document.body.textContent).toContain('Restreint')

      const saveBtn = [...document.body.querySelectorAll('button')].find(
        (node) => node.textContent?.trim() === 'Enregistrer'
      )
      if (!(saveBtn instanceof HTMLButtonElement)) throw new Error('Enregistrer')
      await act(async () => {
        saveBtn.click()
        await Bun.sleep(0)
      })
      expect(patches[0]).toMatchObject({ id: 'intake-1', visibility: 'restricted' })
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })

  test('hides visibility selector and omits visibility on save for core.*.csv sources', async () => {
    const patches: Array<Record<string, unknown>> = []
    const coreSource = existingSource({
      id: 'core-1',
      originalName: 'core.reclamations.csv',
      fileType: 'csv',
      title: 'reclamations',
      sheetName: null,
      headerRow: null,
      headerHash: null,
      visibility: 'internal',
      coreDataTable: 'reclamations'
    })
    const restoreApi = mockServerApi({
      patchKnowledgeSource: async (payload: Record<string, unknown>) => {
        patches.push(payload)
        return { data: { source: coreSource } }
      }
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <KnowledgeSourceDialog
            url="https://pierre.test"
            source={coreSource}
            onClose={() => {}}
            onSaved={() => {}}
          />
        )
        await Bun.sleep(0)
      })
      expect(document.body.textContent).not.toContain('Visibilité')

      const saveBtn = [...document.body.querySelectorAll('button')].find(
        (node) => node.textContent?.trim() === 'Enregistrer'
      )
      if (!(saveBtn instanceof HTMLButtonElement)) throw new Error('Enregistrer')
      await act(async () => {
        saveBtn.click()
        await Bun.sleep(0)
      })
      expect(patches[0]).toBeDefined()
      expect(patches[0]).not.toHaveProperty('visibility')
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })
})
