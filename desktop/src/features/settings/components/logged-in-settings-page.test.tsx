import { describe, expect, test } from 'bun:test'

import type { UserPrincipal } from '@pierre/shared/users'
import { renderToStaticMarkup } from 'react-dom/server'

import { UiSettingsProvider } from '@/contexts/ui-settings-context'
import type { Settings } from '@/shared/types/settings'

import { LoggedInSettingsPage } from './logged-in-settings-page'

const settings: Settings = {
  url: 'https://pierre.test',
  email: 'ada@pierre.test'
}

const user: UserPrincipal = {
  email: 'ada@pierre.test',
  isAdministrator: false,
  moduleIds: [],
  profileId: null,
  preferredName: null
}

describe('LoggedInSettingsPage', () => {
  test('opens with the document title', () => {
    const html = renderToStaticMarkup(
      <UiSettingsProvider>
        <LoggedInSettingsPage
          settings={settings}
          user={user}
          agentName="Pierre"
          onHome={() => {}}
          onUserChange={() => {}}
          onLogout={() => {}}
        />
      </UiSettingsProvider>
    )
    expect(html).toContain(
      '<h1 class="font-serif text-4xl leading-tight font-normal">Paramètres</h1>'
    )
  })
})
