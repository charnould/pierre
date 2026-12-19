import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { installDesktopTestDom } from '@test/dom-harness'

let restoreDom: (() => void) | undefined

beforeAll(() => {
  restoreDom = installDesktopTestDom()
})

afterAll(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0))
  restoreDom?.()
})

afterEach(() => {
  document.body.replaceChildren()
})

describe('UserAvatar', () => {
  test('renders initials from login when there is no photo', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { UserAvatar } = await import('./user-avatar')

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(<UserAvatar name="Alice Martin" login="alice.martin" />)
    })

    expect(host.querySelector('img')).toBeNull()
    expect(host.querySelector('[data-slot="avatar-fallback"]')?.textContent).toContain('AM')
    expect(host.querySelector('.sr-only')?.textContent).toBe('Alice Martin')
    expect(host.querySelector('[data-slot="avatar-fallback"]')?.getAttribute('style')).toBeNull()

    await act(async () => {
      root.unmount()
    })
  })

  test('shows the photo then falls back to initials on error', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { UserAvatar } = await import('./user-avatar')

    class LoadedImage {
      complete = true
      naturalWidth = 16
      src = ''
      referrerPolicy = ''
      crossOrigin: string | null = null
      sizes = ''
      srcset = ''
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
    }
    const previousImage = window.Image
    window.Image = LoadedImage as unknown as typeof Image

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <UserAvatar
            name="Alice Martin"
            login="alice.martin"
            photoUrl="data:image/png;base64,AAAA"
          />
        )
      })

      const img = host.querySelector('img')
      expect(img?.getAttribute('src')).toBe('data:image/png;base64,AAAA')

      await act(async () => {
        img!.dispatchEvent(new Event('error'))
      })

      expect(host.querySelector('img')).toBeNull()
      expect(host.querySelector('[data-slot="avatar-fallback"]')?.textContent).toContain('AM')
    } finally {
      window.Image = previousImage
      await act(async () => {
        root.unmount()
      })
    }
  })
})
