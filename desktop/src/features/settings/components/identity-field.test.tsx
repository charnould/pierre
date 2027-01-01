import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test'

import { installDesktopTestDom, mockServerApi } from '@test/dom-harness'

import { clearOrgUsersCache } from '@/shared/lib/org-users-cache'

let restoreDom: (() => void) | undefined
let restoreApi: (() => void) | undefined

beforeAll(() => {
  restoreDom = installDesktopTestDom()
})

afterAll(async () => {
  await Bun.sleep(0)
  restoreDom?.()
})

afterEach(() => {
  clearOrgUsersCache()
  mock.restore()
  restoreApi?.()
  restoreApi = undefined
  document.body.replaceChildren()
})

const ME = {
  login: 'alice.martin',
  email: 'alice.martin@exemple.fr',
  hasAvatar: true,
  avatarBytes: 12,
  displayName: 'alice.martin'
}

describe('IdentityField', () => {
  test('opens the editor, cancel discards, dialog is a photo cropper', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IdentityField } = await import('./identity-field')

    const patchMyPreferences = mock(() =>
      Promise.resolve({
        data: { hasAvatar: true, displayName: 'alice.martin' }
      })
    )
    const getUsers = mock(() => Promise.resolve({ data: [ME] }))
    restoreApi = mockServerApi({
      getUsers: getUsers as never,
      patchMyPreferences: patchMyPreferences as never
    })

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(
        <IdentityField
          url="https://pierre.test"
          email="alice.martin@exemple.fr"
          agentName="Pierre"
          preferredName={null}
          onPreferredNameChange={() => {}}
        />
      )
    })
    await act(async () => {
      await Promise.resolve()
    })

    expect(host.textContent).toContain('Identité')
    expect(host.querySelector('[data-slot="avatar"]')).toBeNull()

    const open = [...host.querySelectorAll('button')].find((button) =>
      (button.textContent ?? '').includes('Modifier votre avatar')
    )
    expect(open).toBeTruthy()
    await act(async () => {
      open!.click()
    })

    expect(
      document.querySelector('[data-slot="dialog-content"] [data-slot="avatar-fallback"]')
        ?.textContent
    ).toContain('AM')
    expect(
      [...document.querySelectorAll('button')].some((button) => button.textContent === 'Aléatoire')
    ).toBe(false)
    expect(document.querySelector('button[aria-label="Lunettes"]')).toBeNull()
    expect(document.querySelectorAll('input[type="color"]').length).toBe(0)
    expect(document.querySelector('[data-slot="dialog-content"]')?.className).toContain(
      'sm:max-w-md'
    )
    expect(document.querySelector('input[type="file"]')).toBeNull()
    expect([...document.querySelectorAll('button')].map((button) => button.textContent)).toEqual(
      expect.arrayContaining(['Choisir une photo', 'Réinitialiser', 'Annuler', 'Enregistrer'])
    )

    const cancel = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Annuler'
    )
    await act(async () => {
      cancel!.click()
    })
    expect(patchMyPreferences).not.toHaveBeenCalled()

    await act(async () => {
      root.unmount()
    })
  })

  test('rejects the reserved AI name without calling the API', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IdentityField } = await import('./identity-field')

    const patchMyPreferences = mock(() =>
      Promise.resolve({
        data: { hasAvatar: true, displayName: 'alice.martin' }
      })
    )
    const getUsers = mock(() => Promise.resolve({ data: [ME] }))
    restoreApi = mockServerApi({
      getUsers: getUsers as never,
      patchMyPreferences: patchMyPreferences as never
    })

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(
        <IdentityField
          url="https://pierre.test"
          email="alice.martin@exemple.fr"
          agentName="Pierre"
          preferredName={null}
          onPreferredNameChange={() => {}}
        />
      )
    })
    await act(async () => {
      await Promise.resolve()
    })

    const nameLabel = [...host.querySelectorAll('label')].find((node) =>
      node.textContent?.includes('Nom d’affichage')
    )
    const input = nameLabel?.htmlFor
      ? host.querySelector<HTMLInputElement>(`[id="${nameLabel.htmlFor}"]`)
      : null
    expect(input).toBeTruthy()
    await act(async () => {
      const native = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')
      native?.set?.call(input, '  pIeRrE  ')
      input?.dispatchEvent(new Event('input', { bubbles: true }))
      input?.focus()
      input?.blur()
    })

    expect(patchMyPreferences).not.toHaveBeenCalled()
    expect(input?.getAttribute('aria-invalid')).toBe('true')
    expect(host.textContent).toContain('Ce nom est réservé à Pierre.')

    await act(async () => {
      root.unmount()
    })
  })

  test('saves how the configured agent should address the current user', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IdentityField } = await import('./identity-field')

    const patchMyPreferences = mock((body: { preferredName?: string | null }) =>
      Promise.resolve({
        data: {
          hasAvatar: true,
          displayName: 'alice.martin',
          preferredName: body.preferredName ?? null
        }
      })
    )
    const onPreferredNameChange = mock()
    const getUsers = mock(() => Promise.resolve({ data: [ME] }))
    restoreApi = mockServerApi({
      getUsers: getUsers as never,
      patchMyPreferences: patchMyPreferences
    })

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(
        <IdentityField
          url="https://pierre.test"
          email="alice.martin@exemple.fr"
          agentName="Gustave"
          preferredName={null}
          onPreferredNameChange={onPreferredNameChange}
        />
      )
    })
    await act(async () => {
      await Promise.resolve()
    })

    const label = [...host.querySelectorAll('label')].find((node) =>
      node.textContent?.includes('Comment souhaitez-vous que Gustave vous appelle ?')
    )
    expect(label?.querySelector('[data-slot="kbd"]')?.textContent).toBe('Gustave')
    const input = label?.htmlFor
      ? host.querySelector<HTMLInputElement>(`[id="${label.htmlFor}"]`)
      : null
    expect(input).toBeTruthy()

    await act(async () => {
      const native = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')
      native?.set?.call(input, '  Alice  ')
      input?.dispatchEvent(new Event('input', { bubbles: true }))
      input?.focus()
      input?.blur()
    })
    await act(async () => {
      await Promise.resolve()
    })

    expect(patchMyPreferences).toHaveBeenCalledWith({
      url: 'https://pierre.test',
      preferredName: 'Alice'
    })
    expect(onPreferredNameChange).toHaveBeenCalledWith('Alice')

    await act(async () => {
      root.unmount()
    })
  })

  test('Choisir une photo uses the native picker when available', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IdentityField } = await import('./identity-field')

    const bytes = new Uint8Array([1, 2, 3, 4])
    const pickAvatarImage = mock(() =>
      Promise.resolve({
        name: 'avatar.png',
        type: 'image/png',
        buffer: bytes.buffer,
        width: 428,
        height: 640
      })
    )
    const getUsers = mock(() => Promise.resolve({ data: [ME] }))
    restoreApi = mockServerApi({ getUsers: getUsers as never })
    globalThis.window.api = { pickAvatarImage } as unknown as typeof window.api

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(
        <IdentityField
          url="https://pierre.test"
          email="alice.martin@exemple.fr"
          agentName="Pierre"
          preferredName={null}
          onPreferredNameChange={() => {}}
        />
      )
    })
    await act(async () => {
      await Promise.resolve()
    })

    const open = [...host.querySelectorAll('button')].find((button) =>
      (button.textContent ?? '').includes('Modifier votre avatar')
    )
    await act(async () => {
      open!.click()
    })
    const choose = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Choisir une photo'
    )
    await act(async () => {
      choose!.click()
    })
    await act(async () => {
      await Promise.resolve()
    })

    expect(pickAvatarImage).toHaveBeenCalledTimes(1)
    const preview = document.querySelector('[data-slot="dialog-content"] img')
    expect(preview?.getAttribute('src')?.startsWith('data:image/png;base64,')).toBe(true)
    expect(document.querySelector('[data-slot="dialog-content"] [data-slot="slider"]')).toBeTruthy()
    expect(
      document.querySelector('[data-slot="dialog-content"] [data-slot="field-label"]')?.textContent
    ).toBe('Zoom')

    await act(async () => {
      root.unmount()
    })
  })

  test('reset + save clears the stored photo', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IdentityField } = await import('./identity-field')

    const patchMyPreferences = mock((body: { avatar?: null }) =>
      Promise.resolve({
        data: { hasAvatar: body.avatar !== null, displayName: 'alice.martin' }
      })
    )
    const getUsers = mock(() => Promise.resolve({ data: [ME] }))
    restoreApi = mockServerApi({
      getUsers: getUsers as never,
      patchMyPreferences: patchMyPreferences as never
    })

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(
        <IdentityField
          url="https://pierre.test"
          email="alice.martin@exemple.fr"
          agentName="Pierre"
          preferredName={null}
          onPreferredNameChange={() => {}}
        />
      )
    })
    await act(async () => {
      await Promise.resolve()
    })

    const open = [...host.querySelectorAll('button')].find((button) =>
      (button.textContent ?? '').includes('Modifier votre avatar')
    )
    await act(async () => {
      open!.click()
    })

    const reset = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Réinitialiser'
    )
    const save = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Enregistrer'
    )
    expect(reset).toBeTruthy()
    await act(async () => {
      reset!.click()
    })
    await act(async () => {
      save!.click()
    })
    await act(async () => {
      await Promise.resolve()
    })

    expect(patchMyPreferences).toHaveBeenCalledTimes(1)
    expect(patchMyPreferences.mock.calls[0]![0]).toMatchObject({
      url: 'https://pierre.test',
      avatar: null
    })

    await act(async () => {
      root.unmount()
    })
  })

  test('Enregistrer after pick uploads the cropped photo', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IdentityField } = await import('./identity-field')

    const bytes = new Uint8Array([1, 2, 3, 4])
    const pickAvatarImage = mock(() =>
      Promise.resolve({
        name: 'avatar.png',
        type: 'image/png',
        buffer: bytes.buffer,
        width: 428,
        height: 640
      })
    )
    const uploadMyAvatar = mock(() =>
      Promise.resolve({
        data: { hasAvatar: true, displayName: 'alice.martin' }
      })
    )
    const getUsers = mock(() => Promise.resolve({ data: [ME] }))
    restoreApi = mockServerApi({ getUsers: getUsers as never })
    globalThis.window.api = {
      pickAvatarImage,
      uploadMyAvatar
    } as unknown as typeof window.api

    const originalGetContext: typeof HTMLCanvasElement.prototype.getContext = Reflect.get(
      HTMLCanvasElement.prototype,
      'getContext'
    )
    const originalToBlob: typeof HTMLCanvasElement.prototype.toBlob = Reflect.get(
      HTMLCanvasElement.prototype,
      'toBlob'
    )
    HTMLCanvasElement.prototype.getContext = (() => ({
      drawImage() {}
    })) as unknown as typeof originalGetContext
    HTMLCanvasElement.prototype.toBlob = function (callback, type) {
      callback(new Blob([new Uint8Array([9, 9, 9])], { type: type || 'image/webp' }))
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(
          <IdentityField
            url="https://pierre.test"
            email="alice.martin@exemple.fr"
            agentName="Pierre"
            preferredName={null}
            onPreferredNameChange={() => {}}
          />
        )
      })
      await act(async () => {
        await Promise.resolve()
      })

      const open = [...host.querySelectorAll('button')].find((button) =>
        (button.textContent ?? '').includes('Modifier votre avatar')
      )
      await act(async () => {
        open!.click()
      })
      const choose = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Choisir une photo'
      )
      await act(async () => {
        choose!.click()
      })
      await act(async () => {
        await Promise.resolve()
      })

      const img = document.querySelector('[data-slot="dialog-content"] img') as HTMLImageElement
      Object.defineProperty(img, 'naturalWidth', {
        configurable: true,
        value: 428
      })
      Object.defineProperty(img, 'naturalHeight', {
        configurable: true,
        value: 640
      })

      const save = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Enregistrer'
      )
      await act(async () => {
        save!.click()
      })
      await act(async () => {
        await Promise.resolve()
      })

      expect(uploadMyAvatar).toHaveBeenCalledTimes(1)
      const firstCall = uploadMyAvatar.mock.calls[0] as unknown as [
        { url: string; name: string; type: string; buffer: ArrayBuffer }
      ]
      expect(firstCall).toBeDefined()
      const payload = firstCall[0]
      expect(payload).toMatchObject({
        url: 'https://pierre.test',
        name: 'avatar.webp',
        type: 'image/webp'
      })
      expect(payload.buffer.byteLength).toBeGreaterThan(0)
    } finally {
      HTMLCanvasElement.prototype.getContext = originalGetContext
      HTMLCanvasElement.prototype.toBlob = originalToBlob
      await act(async () => {
        root.unmount()
      })
    }
  })

  test.each(['UNREADABLE_AVATAR', 'ETIMEDOUT'])(
    'picker failure %s explains copying to the desktop',
    async (message) => {
      const { act } = await import('react')
      const { createRoot } = await import('react-dom/client')
      const { toast } = await import('@/shared/components/ui/toast')
      const { IdentityField } = await import('./identity-field')

      const add = mock()
      const previousAdd = toast.add
      toast.add = add as typeof toast.add

      const pickAvatarImage = mock(() => Promise.reject(new Error(message)))
      const getUsers = mock(() => Promise.resolve({ data: [ME] }))
      restoreApi = mockServerApi({ getUsers: getUsers as never })
      globalThis.window.api = {
        pickAvatarImage
      } as unknown as typeof window.api

      const host = document.createElement('div')
      document.body.appendChild(host)
      const root = createRoot(host)

      try {
        await act(async () => {
          root.render(
            <IdentityField
              url="https://pierre.test"
              email="alice.martin@exemple.fr"
              agentName="Pierre"
              preferredName={null}
              onPreferredNameChange={() => {}}
            />
          )
        })
        await act(async () => {
          await Promise.resolve()
        })

        const open = [...host.querySelectorAll('button')].find((button) =>
          (button.textContent ?? '').includes('Modifier votre avatar')
        )
        await act(async () => {
          open!.click()
        })
        const choose = [...document.querySelectorAll('button')].find(
          (button) => button.textContent === 'Choisir une photo'
        )
        await act(async () => {
          choose!.click()
        })
        await act(async () => {
          await Promise.resolve()
        })

        expect(pickAvatarImage).toHaveBeenCalledTimes(1)
        expect(add).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'error',
            title:
              'Ce fichier n’est pas disponible en local (Drive, iCloud…). Copiez-le sur le Bureau, puis réessayez.'
          })
        )
      } finally {
        toast.add = previousAdd
        await act(async () => {
          root.unmount()
        })
      }
    }
  )
})
