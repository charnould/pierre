import { describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'

setupDesktopTestDom()

describe('LoginPanel', () => {
  test('uses a page title and an intrinsic form stack', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { LoginPanel } = await import('./login-panel')

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(<LoginPanel settings={{}} onLogin={() => {}} />)
    })

    const heading = host.querySelector('h1')
    expect(heading?.textContent).toBe('Connexion')
    expect(heading?.className.split(/\s+/)).toContain('sr-only')
    expect(heading?.className).not.toContain('text-xl leading-6 font-medium')
    expect(host.querySelector('p.text-xs.text-muted-foreground')).toBeNull()

    const mark = host.querySelector('[data-slot="login-mark"]')
    expect(mark?.getAttribute('aria-hidden')).toBe('true')
    expect(mark?.textContent).toContain('×')
    expect(mark?.textContent).toContain('=')
    const icons = [...(mark?.querySelectorAll('svg') ?? [])]
    expect(icons).toHaveLength(6)
    expect(icons.every((icon) => icon.getAttribute('class')?.split(/\s+/).includes('size-8'))).toBe(
      true
    )

    const form = host.querySelector('form')
    expect(form).toBeTruthy()
    expect(form?.className.split(/\s+/)).not.toContain('flex-1')
    expect(form?.className.split(/\s+/)).toContain('overflow-hidden')
    expect(form?.className.split(/\s+/)).not.toContain('overflow-y-auto')
    expect(form?.className.split(/\s+/)).not.toContain('max-w-2xl')

    const checks = [...host.querySelectorAll('[data-slot="checkbox"]')]
    expect(checks).toHaveLength(1)
    expect((checks[0]?.getAttribute('class') ?? '').includes('rounded-[4px]')).toBe(true)
    const labelText = [...host.querySelectorAll('[data-slot="field-label"]')].map(
      (el) => el.textContent ?? ''
    )
    expect(labelText).toContain("J'accepte les conditions d'utilisation")
    const descriptions = [...host.querySelectorAll('[data-slot="field-description"]')]
    expect(descriptions).toHaveLength(2)
    expect(
      descriptions.every((el) => {
        const classes = el.className.split(/\s+/)
        return (
          classes.includes('font-serif') &&
          classes.includes('text-balance') &&
          classes.includes('[font-size:12px]') &&
          classes.includes('leading-4')
        )
      })
    ).toBe(true)
    const descriptionText = descriptions.map((el) => el.textContent ?? '')
    expect(descriptionText.some((text) => text.includes('charte'))).toBe(true)
    expect(descriptionText.some((text) => text.includes('générées'))).toBe(true)

    expect(host.querySelector('#login-form-error')).toBeNull()
    expect(host.querySelectorAll('[data-slot="field-error"]').length).toBe(0)

    const fieldGroups = [...host.querySelectorAll('[data-slot="field-group"]')]
    expect(fieldGroups).toHaveLength(2)

    const submit = host.querySelector('button[type="submit"]')
    expect(submit?.textContent).toContain('Se connecter')
    expect(submit?.className.split(/\s+/)).toContain('w-fit')
    expect(submit?.className.split(/\s+/)).not.toContain('w-full')
    expect(submit?.hasAttribute('disabled')).toBe(false)

    await act(async () => {
      root.unmount()
    })
    host.remove()
  })
})
