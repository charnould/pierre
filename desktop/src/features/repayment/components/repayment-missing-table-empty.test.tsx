import { describe, expect, test } from 'bun:test'

import { renderToStaticMarkup } from 'react-dom/server'

import { RepaymentMissingTableEmpty } from './repayment-missing-table-empty'

describe('RepaymentMissingTableEmpty', () => {
  test('propose de créer un plan', () => {
    const html = renderToStaticMarkup(<RepaymentMissingTableEmpty onCreateCaseFile={() => {}} />)
    expect(html).toContain('Créer un dossier')
    expect(html).toContain('core.ecritures_locataires.csv')
  })
})
