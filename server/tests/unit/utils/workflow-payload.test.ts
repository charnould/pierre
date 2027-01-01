import { describe, expect, it } from 'bun:test'

import {
  injectWorkflowPayload,
  parseWorkflowPayload,
  WORKFLOW_USER_PROMPT
} from '../../../utils/workflow-payload'

describe('workflow-payload', () => {
  it('WORKFLOW_USER_PROMPT is a minimal trigger for all workflow skills', () => {
    expect(WORKFLOW_USER_PROMPT).toBe('Exécute la mission.')
  })

  it('accepts exactly one lease or one unit for about', () => {
    expect(parseWorkflowPayload({ id_bail: 'B-1' }, 'about')).toEqual({ id_bail: 'B-1' })
    expect(parseWorkflowPayload({ id_lot: 'L-1' }, 'about')).toEqual({ id_lot: 'L-1' })
    for (const payload of [
      {},
      null,
      'B-1',
      { id_bail: 'B-1', id_lot: 'L-1' },
      { id_client: 'C-1' },
      { batiment: 'A' },
      { id_bail: 'B-1', year_from: 2000, year_to: 2029 },
      { id_bail: 'B-1', context: 'x' }
    ]) {
      expect(parseWorkflowPayload(payload, 'about')).toBeNull()
    }
  })

  it('requires a context for every other mission', () => {
    const context = 'Rédige une synthèse.'
    expect(parseWorkflowPayload({ id_bail: 'B-1', context }, 'repayment')).toEqual({
      id_bail: 'B-1',
      context
    })
    expect(parseWorkflowPayload({ id_bail: 'B-1' }, 'repayment')).toBeNull()
    expect(parseWorkflowPayload({ id_reclamation: 'R-1', context }, 'replies')).toEqual({
      id_reclamation: 'R-1',
      context
    })
    expect(parseWorkflowPayload({ id_bail: 'B-1', context }, 'replies')).toBeNull()
    expect(parseWorkflowPayload({ id_bail: 'B-1' }, 'inconnu')).toBeNull()
  })

  it('injects the workflow payload once, through the marker or after the prompt', () => {
    expect(
      injectWorkflowPayload('Mission\n{{workflow-payload}}', {
        id_bail: 'LOC-1'
      })
    ).toBe('Mission\n{\n  "id_bail": "LOC-1"\n}')
    expect(injectWorkflowPayload('Mission', { id_bail: 'LOC-1', context: '' })).toBe(
      'Mission\n\n{\n  "id_bail": "LOC-1"\n}'
    )
  })
})
