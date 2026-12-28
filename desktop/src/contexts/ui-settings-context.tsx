import { createContext, use, useEffect, useMemo, useState } from 'react'

import { warnRenderer } from '@/shared/lib/renderer-log'
import type {
  TicketsTableSettings,
  UiSettings,
  WorkflowSettings
} from '@/shared/lib/ui-settings/schema'
import { UI_SETTINGS_DEFAULTS } from '@/shared/lib/ui-settings/schema'

type UiSettingsContextValue = {
  settings: UiSettings
  loading: boolean
  settingsEpoch: number
  reload: () => Promise<void>
  resetToFactory: () => Promise<void>
  save: (raw: unknown) => Promise<UiSettings>
  patchTicketsTable: (partial: Partial<TicketsTableSettings>) => Promise<UiSettings>
  patchWorkflow: (partial: Partial<WorkflowSettings>) => Promise<UiSettings>
}

const UiSettingsContext = createContext<UiSettingsContextValue | null>(null)

export function UiSettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<UiSettings>(UI_SETTINGS_DEFAULTS)
  const [hydrated, setHydrated] = useState(false)
  const [inFlight, setInFlight] = useState(false)
  const [settingsEpoch, setSettingsEpoch] = useState(0)
  const loading = (Boolean(window.api?.getUiSettings) && !hydrated) || inFlight

  useEffect(() => {
    if (!window.api?.getUiSettings) return
    let cancelled = false
    async function hydrate() {
      try {
        const next = await window.api.getUiSettings()
        if (cancelled) return
        setSettings(next)
        setSettingsEpoch((n) => n + 1)
      } catch (error) {
        if (cancelled) return
        warnRenderer('UiSettingsProvider.hydrate', error)
      } finally {
        if (!cancelled) setHydrated(true)
      }
    }
    void hydrate()
    return () => {
      cancelled = true
    }
  }, [])

  const contextValue = useMemo<UiSettingsContextValue>(() => {
    async function run(fn: (() => Promise<UiSettings>) | undefined, bumpEpoch: boolean) {
      if (!fn) {
        if (bumpEpoch) setSettingsEpoch((n) => n + 1)
        return UI_SETTINGS_DEFAULTS
      }
      const next = await fn()
      setSettings(next)
      if (bumpEpoch) setSettingsEpoch((n) => n + 1)
      return next
    }

    return {
      settings,
      loading,
      settingsEpoch,
      reload: async () => {
        if (!window.api?.getUiSettings) {
          setSettings(UI_SETTINGS_DEFAULTS)
          return
        }
        setInFlight(true)
        try {
          await run(() => window.api.getUiSettings(), true)
          setHydrated(true)
        } finally {
          setInFlight(false)
        }
      },
      resetToFactory: async () => {
        setInFlight(true)
        try {
          if (window.api?.resetUiSettings) await run(() => window.api.resetUiSettings(), true)
          else {
            setSettings(UI_SETTINGS_DEFAULTS)
            setSettingsEpoch((n) => n + 1)
          }
        } finally {
          setInFlight(false)
        }
      },
      save: (raw) =>
        run(window.api?.saveUiSettings ? () => window.api.saveUiSettings(raw) : undefined, true),
      patchTicketsTable: (partial) =>
        run(
          window.api?.patchUiSettingsTicketsTable
            ? () => window.api.patchUiSettingsTicketsTable(partial)
            : undefined,
          false
        ),
      patchWorkflow: (partial) =>
        run(
          window.api?.patchUiSettingsWorkflow
            ? () => window.api.patchUiSettingsWorkflow(partial)
            : undefined,
          false
        )
    }
  }, [settings, loading, settingsEpoch])

  return <UiSettingsContext value={contextValue}>{children}</UiSettingsContext>
}

export function useUiSettings() {
  const ctx = use(UiSettingsContext)
  if (!ctx) throw new Error('useUiSettings must be used within UiSettingsProvider')
  return ctx
}

export function useResolvedUiSettings(): UiSettings {
  const ctx = use(UiSettingsContext)
  return ctx?.settings ?? UI_SETTINGS_DEFAULTS
}
