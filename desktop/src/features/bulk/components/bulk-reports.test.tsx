import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test'

import type { BulkReportDetail, BulkReportItem, PreviewRow } from '@pierre/shared/bulk-operations'

let realRepaymentInspector: Record<string, unknown>

function previewRow(route: PreviewRow['route']): PreviewRow {
  return {
    id_bail: 'BAIL-42',
    id_client: null,
    nom: null,
    email: null,
    telephone: null,
    adresse: null,
    gestionnaire: null,
    values: {},
    status: 'no_usable_route',
    route,
    skippedSteps: []
  }
}

function item(overrides: Partial<BulkReportItem> = {}): BulkReportItem {
  return {
    id: 'job-1',
    executionId: 'run-1',
    itemId: 'BAIL-42',
    source: 'ecritures_locataires',
    mode: 'send',
    reportStatus: 'ko',
    outcome: {
      code: 'no_usable_route',
      skippedSteps: [
        {
          medium: 'rcs',
          stepIndex: 0,
          reasons: [{ code: 'missing_destination' }]
        },
        {
          medium: 'email',
          stepIndex: 1,
          reasons: [{ code: 'missing_destination' }]
        }
      ]
    },
    currentActivityId: 7,
    completedAt: '2026-08-28T12:00:00Z',
    runAt: null,
    attempts: 2,
    lastError: null,
    payload: {
      kind: 'fallback',
      row: previewRow({ kind: 'fallback', medium: 'rcs', stepIndex: 0 }),
      stage: 'attempt',
      stepIndex: 0
    },
    ...overrides
  }
}

function detail(overrides: Partial<BulkReportDetail> = {}): BulkReportDetail {
  return {
    report: {
      bulkOperationId: 'bulk-1',
      executionId: 'run-1',
      source: 'ecritures_locataires',
      mode: 'send',
      status: 'partial',
      counts: { total: 1, inProgress: 0, ok: 0, ko: 1 },
      confirmedAt: '2026-08-28T12:00:00Z',
      completedAt: '2026-08-28T12:05:00Z',
      actor: 'alice',
      result: {
        executionId: 'run-1',
        totals: { total: 1, queued: 0, noUsableRoute: 1, applied: 0 }
      }
    },
    items: [item()],
    ...overrides
  }
}

beforeAll(async () => {
  realRepaymentInspector = {
    ...(await import('@/features/repayment/components/repayment-inspector'))
  }
  await mock.module('@/features/repayment/components/repayment-inspector', () => ({
    ...realRepaymentInspector,
    RepaymentInspector: () => null
  }))
})

afterAll(async () => {
  await mock.module(
    '@/features/repayment/components/repayment-inspector',
    () => realRepaymentInspector
  )
})

describe('lignes du détail de rapport', () => {
  test('affiche identité, canal, statut, résultat et détail', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { BulkReportItemRow } = await import('@/features/bulk/components/bulk-reports')
    const html = renderToStaticMarkup(
      <table>
        <tbody>
          <BulkReportItemRow item={item()} index={0} selected onSelect={() => {}} />
        </tbody>
      </table>
    )

    expect(html).toContain('BAIL-42')
    expect(html).toContain('RCS')
    expect(html).toContain('Échoué')
    expect(html).toContain('Sans route exploitable')
    expect(html).toContain('2 canaux écartés')
    expect(html).toContain('data-state="selected"')
    expect(html).toContain('cursor-pointer')
  })

  test('le clic sur une ligne unitaire remonte l’item', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { BulkReportItemRow } = await import('@/features/bulk/components/bulk-reports')
    let selectedId = ''
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <table>
          <tbody>
            <BulkReportItemRow
              item={item()}
              index={0}
              onSelect={(selected) => {
                selectedId = selected.itemId
              }}
            />
          </tbody>
        </table>
      )
    })

    const row = container.querySelector('tr')
    await act(async () => row?.click())
    expect(selectedId).toBe('BAIL-42')
    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})

describe('pile des exécutions', () => {
  test('empile les rubriques et les tables unitaires', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { BulkReportRunSection } = await import('@/features/bulk/components/bulk-reports')
    const scroll = document.createElement('div')
    const scrollRef = { current: scroll }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const first = detail()
    const second = detail({
      report: {
        ...detail().report,
        executionId: 'run-0',
        confirmedAt: '2026-08-27T09:00:00Z',
        actor: 'bob',
        counts: { total: 1, inProgress: 0, ok: 1, ko: 0 }
      },
      items: [
        item({
          id: 'job-2',
          executionId: 'run-0',
          itemId: 'LOC-7',
          reportStatus: 'ok'
        })
      ]
    })

    await act(async () => {
      root.render(
        <div>
          <BulkReportRunSection
            detail={first}
            selectedItemId={null}
            scrollRef={scrollRef}
            onSelectItem={() => {}}
          />
          <BulkReportRunSection
            detail={second}
            selectedItemId={null}
            scrollRef={scrollRef}
            onSelectItem={() => {}}
          />
        </div>
      )
    })

    expect(container.textContent).toContain('alice')
    expect(container.textContent).toContain('bob')
    expect(container.textContent).toContain('Identité')
    expect(container.textContent).toContain('1 échoué')
    expect(container.textContent).toContain('1 réussi')
    expect(container.querySelectorAll('table')).toHaveLength(2)
    expect(container.querySelectorAll('section')).toHaveLength(2)
    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
