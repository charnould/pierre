import { afterEach, describe, expect, test } from 'bun:test'

import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { mockServerApi, setupDesktopTestDom } from '../../../../test/dom-harness'
import { OttoTokensDialog } from './otto-tokens-dialog'

setupDesktopTestDom()

let restoreApi: (() => void) | undefined

afterEach(() => {
  restoreApi?.()
  restoreApi = undefined
  document.body.innerHTML = ''
})

describe('OttoTokensDialog', () => {
  test('displays /otto URL, lists tokens, reveals newly created token once, and revokes via ConfirmDialog', async () => {
    const revokedIds: string[] = []
    restoreApi = mockServerApi({
      listOttoTokens: async () => ({
        data: [
          {
            id: 'tok-1',
            name: 'ERP quotidien',
            prefix: 'otto_1234567',
            createdAt: '2026-12-01T08:30:00.000Z',
            lastUsedAt: null
          }
        ]
      }),
      createOttoToken: async ({ name }) => ({
        data: {
          token: 'otto_new_secret_token_value_1234567890123456',
          summary: {
            id: 'tok-2',
            name,
            prefix: 'otto_new_sec',
            createdAt: '2026-12-19T12:00:00.000Z',
            lastUsedAt: null
          }
        }
      }),
      revokeOttoToken: async ({ id }) => {
        revokedIds.push(id)
        return true
      }
    })

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(<OttoTokensDialog url="https://ia.bailleur.fr/" onClose={() => undefined} />)
    })

    // Displays /otto endpoint URL and existing token
    const urlInput = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Adresse d’ingestion OTTO"]'
    )
    expect(urlInput?.value).toBe('https://ia.bailleur.fr/otto')
    expect(document.body.textContent).toContain('ERP quotidien')
    expect(document.body.textContent).toContain('otto_1234567…')

    // Create a new token and verify one-time secret display
    const nameInput = document.body.querySelector<HTMLInputElement>(
      'input[placeholder="Ex. Ordonnanceur ERP quotidien"]'
    )!
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(
        nameInput,
        'Scripts annexes'
      )
      nameInput.dispatchEvent(new Event('input', { bubbles: true }))
    })

    const form = nameInput.closest('form')!
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })

    const secretInput = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Jeton OTTO généré"]'
    )
    expect(secretInput?.value).toBe('otto_new_secret_token_value_1234567890123456')
    expect(document.body.textContent).toContain('Scripts annexes')

    // Click revoke -> ConfirmDialog -> confirm removes row
    const revokeBtn = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Révoquer ERP quotidien"]'
    )!
    await act(async () => {
      revokeBtn.click()
    })
    expect(document.body.textContent).toContain('Révoquer le jeton OTTO')

    const confirmBtn = Array.from(document.body.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Révoquer'
    )!
    await act(async () => {
      confirmBtn.click()
    })

    expect(revokedIds).toEqual(['tok-1'])
    expect(document.body.textContent).not.toContain('ERP quotidien')

    await act(async () => {
      root.unmount()
    })
  })
})
