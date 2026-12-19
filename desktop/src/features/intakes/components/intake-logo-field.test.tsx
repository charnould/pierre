import { afterEach, describe, expect, mock, test } from 'bun:test'

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { bytesToBase64 } from '@/shared/lib/base64'
import { INTAKE_MAX_LOGO_BYTES } from '@/shared/types/intakes'

import { IntakeLogoField } from './intake-logo-field'

function makePng(colorType: number): Uint8Array<ArrayBuffer> {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length)
    new DataView(out.buffer).setUint32(0, data.length, false)
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i)
    out.set(data, 8)
    return out
  }
  const ihdr = new Uint8Array(13)
  const view = new DataView(ihdr.buffer)
  view.setUint32(0, 1, false)
  view.setUint32(4, 1, false)
  ihdr[8] = 8
  ihdr[9] = colorType
  const parts = [
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', new Uint8Array([0x00])),
    chunk('IEND', new Uint8Array(0))
  ]
  const merged = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    merged.set(part, offset)
    offset += part.length
  }
  return merged
}

let container: HTMLDivElement | null = null
let root: Root | null = null

function mount(element: React.ReactNode) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root!.render(element)
  })
  return container
}

afterEach(() => {
  if (root) {
    act(() => {
      root!.unmount()
    })
    root = null
  }
  container?.remove()
  container = null
})

function selectFile(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('IntakeLogoField', () => {
  test('rejects oversized files before reading arrayBuffer and marks control aria-invalid', async () => {
    const onReplace = mock(() => {})
    const host = mount(
      <IntakeLogoField
        previewUrl={null}
        hasLogo={false}
        onReplace={onReplace}
        onRemove={() => {}}
      />
    )
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
    const arrayBufferSpy = mock(async () => new ArrayBuffer(0))
    const oversized = {
      name: 'huge.png',
      size: INTAKE_MAX_LOGO_BYTES + 1,
      arrayBuffer: arrayBufferSpy
    } as unknown as File

    await act(async () => {
      selectFile(input, oversized)
      await Promise.resolve()
    })

    expect(arrayBufferSpy).not.toHaveBeenCalled()
    expect(onReplace).not.toHaveBeenCalled()
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(host.querySelector('[data-slot="field"]')?.getAttribute('data-invalid')).toBe('true')
    expect(host.querySelector('[data-slot="field-error"]')?.textContent).toContain('512 Ko')
  })

  test('accepts a valid transparent PNG and clears prior error on replace or remove', async () => {
    const onReplace = mock(() => {})
    const onRemove = mock(() => {})
    const host = mount(
      <IntakeLogoField
        previewUrl="data:image/png;base64,AAAA"
        hasLogo
        onReplace={onReplace}
        onRemove={onRemove}
      />
    )
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
    const opaqueFile = new File([makePng(2)], 'opaque.png', { type: 'image/png' })
    const validBytes = makePng(6)
    const validFile = new File([validBytes], 'logo.png', { type: 'image/png' })

    await act(async () => {
      selectFile(input, opaqueFile)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(onReplace).not.toHaveBeenCalled()

    await act(async () => {
      selectFile(input, validFile)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(input.getAttribute('aria-invalid')).toBeNull()
    expect(onReplace).toHaveBeenCalledWith(bytesToBase64(validBytes))

    const removeButton = Array.from(host.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Retirer')
    )!
    act(() => {
      removeButton.click()
    })
    expect(onRemove).toHaveBeenCalledTimes(1)
  })
})
