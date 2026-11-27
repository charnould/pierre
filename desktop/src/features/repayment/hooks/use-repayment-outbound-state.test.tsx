import { describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'

import { useRepaymentOutboundState } from './use-repayment-outbound-state'

setupDesktopTestDom()

const first = {
  action: 'Envoyer un RCS de relance',
  body: 'Relance',
  sms_fallback: 'SMS Relance',
  choices: []
}

const second = {
  action: 'Rappeler une échéance',
  body: 'Rappel',
  sms_fallback: 'SMS Rappel',
  choices: [{ type: 'reply' as const, label: 'OK' }]
}

describe('useRepaymentOutboundState', () => {
  test('préremplit le téléphone une fois et le garde d’un modèle à l’autre', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')

    const renders: ReturnType<typeof useRepaymentOutboundState>[] = []
    function Harness() {
      renders.push(useRepaymentOutboundState(() => {}))
      return null
    }

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(<Harness />)
    })

    await act(async () => {
      renders.at(-1)?.selectRcsTemplate(first, '0601020304')
    })
    expect(renders.at(-1)?.rcsCompose).toEqual({
      destinataire: '0601020304',
      body: 'Relance',
      sms_fallback: 'SMS Relance',
      choices: []
    })
    expect(renders.at(-1)?.pendingRcsAction).toBe('Envoyer un RCS de relance')

    await act(async () => {
      renders.at(-1)?.setRcsCompose({
        destinataire: '0700000000',
        body: 'Relance éditée',
        sms_fallback: 'SMS Relance',
        choices: []
      })
    })
    await act(async () => {
      renders.at(-1)?.selectRcsTemplate(second, '0601020304')
    })
    expect(renders.at(-1)?.rcsCompose).toEqual({
      destinataire: '0700000000',
      body: 'Rappel',
      sms_fallback: 'SMS Rappel',
      choices: [{ type: 'reply', label: 'OK' }]
    })
    expect(renders.at(-1)?.pendingRcsAction).toBe('Rappeler une échéance')

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
