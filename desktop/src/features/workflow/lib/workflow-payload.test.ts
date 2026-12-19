import { describe, expect, test } from 'bun:test'

import { buildSummaryPayload, serializeWorkflowPayload } from './workflow-payload'

describe('buildSummaryPayload', () => {
  test('builds synthese payload with trimmed id', () => {
    expect(
      buildSummaryPayload({
        about_subject: 'locataire',
        identifiant: '  121284  ',
        year_from: 2000,
        year_to: 2029,
        context: '  Notes  '
      })
    ).toEqual({
      id_bail: '121284',
      year_from: 2000,
      year_to: 2029,
      context: 'Notes'
    })
  })

  test('omits empty context', () => {
    expect(
      buildSummaryPayload({
        about_subject: 'locataire',
        identifiant: '121284',
        year_from: 2000,
        year_to: 2029,
        context: '   '
      })
    ).toEqual({
      id_bail: '121284',
      year_from: 2000,
      year_to: 2029
    })
  })

  test('maps each subject to its id key', () => {
    expect(
      buildSummaryPayload({
        about_subject: 'client',
        identifiant: 'CLI-1',
        year_from: 2000,
        year_to: 2010,
        context: ''
      })
    ).toEqual({ id_client: 'CLI-1', year_from: 2000, year_to: 2010 })

    expect(
      buildSummaryPayload({
        about_subject: 'lot',
        identifiant: 'LOT-1',
        year_from: 2000,
        year_to: 2010,
        context: ''
      })
    ).toEqual({ id_lot: 'LOT-1', year_from: 2000, year_to: 2010 })

    expect(
      buildSummaryPayload({
        about_subject: 'batiment',
        identifiant: 'BAT-1',
        year_from: 2020,
        year_to: 2029,
        context: ''
      })
    ).toEqual({ batiment: 'BAT-1', year_from: 2020, year_to: 2029 })
  })
})

describe('serializeWorkflowPayload', () => {
  test('serializes synthese payloads as JSON', () => {
    const payload = buildSummaryPayload({
      about_subject: 'locataire',
      identifiant: '121284',
      year_from: 2000,
      year_to: 2029,
      context: ''
    })
    expect(serializeWorkflowPayload(payload)).toBe(JSON.stringify(payload))
  })
})
