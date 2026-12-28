import { describe, expect, it } from 'bun:test'

import {
  DEFAULT_RELOCATION_UI_SETTINGS,
  type RelocationUiSettings
} from '@pierre/shared/relocation'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { RelocationSettingsField } from './relocation-settings-field'

describe('RelocationSettingsField', () => {
  it('renders milestone switches and threshold inputs and persists valid changes immediately', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const persisted: RelocationUiSettings[] = []

    act(() => {
      root.render(
        <RelocationSettingsField
          value={DEFAULT_RELOCATION_UI_SETTINGS}
          onPersist={async (next) => {
            persisted.push(next)
          }}
        />
      )
    })

    const switches = [...container.querySelectorAll<HTMLButtonElement>('[role="switch"]')]
    expect(switches).toHaveLength(3)
    act(() => {
      switches[0]!.click()
    })
    expect(persisted).toHaveLength(1)
    expect(persisted[0]?.hiddenMilestones).toEqual(['VCO'])

    act(() => {
      switches[2]!.click()
    })
    expect(persisted[1]?.timelineDateFormat).toBe('dd/mm/yy')

    act(() => {
      switches[1]!.click()
    })
    expect(persisted[2]?.timelineDateFormat).toBe('none')

    const warningInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="vac/j — Alerte dès"]'
    )
    expect(warningInput).not.toBeNull()
    expect(warningInput!.value).toBe('15')

    act(() => {
      root.unmount()
    })
    container.remove()
  })
})
