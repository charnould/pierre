import { describe, expect, test } from 'bun:test'

import { buildRepaymentColumns } from './repayment-columns'

describe('buildRepaymentColumns', () => {
  test('garde la colonne selection étroite (44 px), non redimensionnable et épinglée', () => {
    const columns = buildRepaymentColumns({
      allRows: [],
      activeColumnIds: ['selection', 'id_bail'],
      getRowSignal: () => null
    })
    const selection = columns.find((column) => column.id === 'selection')
    const locataire = columns.find((column) => column.id === 'id_bail')

    expect(selection?.enableResizing).toBe(false)
    expect(selection?.enablePinning).toBe(false)
    expect(selection?.minSize).toBe(44)
    expect(selection?.maxSize).toBe(44)
    expect(locataire?.enablePinning).toBe(true)
  })
})
