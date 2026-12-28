import { useEffect, useState } from 'react'

import { fetchUpdatesIndex } from '@/features/updates/lib/github-updates'
import * as upd from '@/features/updates/lib/updates-notification'
import type { UpdateEntry } from '@/features/updates/types'
import type { Settings } from '@/shared/types/settings'

export function useUpdatesNotification(opts: {
  settings: Settings
  onSettingsChange: (s: Settings) => void
}) {
  const [entries, setEntries] = useState<UpdateEntry[]>([])
  useEffect(() => {
    function load() {
      return void fetchUpdatesIndex().then(setEntries, () => setEntries([]))
    }
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [])
  return {
    entries,
    unreadCount: upd.countUnread(entries, opts.settings.updatesReadSlugs),
    refresh: () => fetchUpdatesIndex({ force: true }).then(setEntries, () => setEntries([])),
    markSeen: async () => {
      const slugs = upd.markAllUpdatesRead(entries, opts.settings.updatesReadSlugs)
      if (slugs.length === (opts.settings.updatesReadSlugs?.length ?? 0)) return
      const next = { ...opts.settings, updatesReadSlugs: slugs }
      opts.onSettingsChange(next)
      await window.api?.saveSettings?.(next)
    }
  }
}
