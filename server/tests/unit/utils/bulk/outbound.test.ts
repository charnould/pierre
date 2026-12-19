import { describe, expect, it } from 'bun:test'

import type { PreviewRow, SimpleDeliveryStep } from '../../../../../shared/bulk-operations'
import { bulk_step_destination, render_fallback_step } from '../../../../utils/bulk/outbound'

const row = (): PreviewRow => ({
  id_bail: 'LOC-1',
  id_client: 'CLI-1',
  nom: 'Ada',
  email: 'ada@example.org',
  telephone: '0612345678',
  adresse: '1 rue A',
  gestionnaire: null,
  values: {},
  status: 'eligible',
  route: { kind: 'fallback', medium: 'courrier', stepIndex: 0 },
  skippedSteps: []
})

describe('bulk outbound rendering', () => {
  it('renders a Word step with filename and postal address destination', () => {
    const step: SimpleDeliveryStep = {
      medium: 'courrier',
      action: 'R1',
      filename: 'R1.docx',
      fileBase64: 'UEs=',
      placeholders: [],
      placeholderBindings: {},
      summary: 'Relance amiable du solde.'
    }
    const rendered = render_fallback_step(row(), '2026-08-29T08:00:00.000Z', step)
    expect(rendered).toEqual({ rendered: 'R1.docx', body: '' })
    expect(bulk_step_destination(row(), step)).toBe('1 rue A')
  })

  it('keeps rendered subject and body for a message step', () => {
    const step: SimpleDeliveryStep = {
      medium: 'email',
      action: 'Courriel',
      subject: 'Relance',
      body: 'Bonjour',
      placeholderBindings: {}
    }
    const rendered = render_fallback_step(row(), '2026-08-29T08:00:00.000Z', step)
    expect(rendered).toEqual({
      rendered: { subject: 'Relance', body: 'Bonjour' },
      subject: 'Relance',
      body: 'Bonjour'
    })
    expect(bulk_step_destination(row(), step)).toBe('ada@example.org')
  })
})
