import { describe, expect, test } from 'bun:test'

import { renderToStaticMarkup } from 'react-dom/server'

import { InsuranceWorkflowFlow } from './insurance-columns'

const PROGRESS = {
  derniere: {
    id: 'email_1',
    code: 'EMAIL 1',
    label: 'Email 1 — Demande initiale',
    date: '2026-12-08'
  },
  prochaine: {
    id: 'email_2',
    code: 'EMAIL 2',
    label: 'Email 2 — Première relance',
    date: '2026-12-23'
  },
  en_pause: false
}

describe('InsuranceWorkflowFlow', () => {
  test('renders emerald last step -> dashed next step with dd/mm, dd/mm/yy and none date formats', () => {
    const ddmm = renderToStaticMarkup(
      <InsuranceWorkflowFlow workflow={PROGRESS} statut="en_cours" timelineDateFormat="dd/mm" />
    )
    expect(ddmm).toContain('data-pill-tone="emerald"')
    expect(ddmm).toContain('EMAIL 1')
    expect(ddmm).toContain('08/12')
    expect(ddmm).toContain('data-timeline-arrow=""')
    expect(ddmm).toContain('border-dashed')
    expect(ddmm).toContain('EMAIL 2')
    expect(ddmm).toContain('23/12')

    const ddmmyy = renderToStaticMarkup(
      <InsuranceWorkflowFlow workflow={PROGRESS} statut="en_cours" timelineDateFormat="dd/mm/yy" />
    )
    expect(ddmmyy).toContain('08/12/26')
    expect(ddmmyy).toContain('23/12/26')

    const noDate = renderToStaticMarkup(
      <InsuranceWorkflowFlow workflow={PROGRESS} statut="en_cours" timelineDateFormat="none" />
    )
    expect(noDate).toContain('>EMAIL 1<')
    expect(noDate).toContain('>EMAIL 2<')
    expect(noDate).not.toContain('data-step-pill-date')
  })

  test('renders amber PAUSE pill when workflow is paused in en_cours', () => {
    const html = renderToStaticMarkup(
      <InsuranceWorkflowFlow
        workflow={{ ...PROGRESS, prochaine: null, en_pause: true }}
        statut="en_cours"
        timelineDateFormat="dd/mm"
      />
    )
    expect(html).toContain('EMAIL 1')
    expect(html).toContain('data-timeline-arrow=""')
    expect(html).toContain('data-pill-tone="amber"')
    expect(html).toContain('PAUSE')
  })
})
