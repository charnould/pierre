export const APP_RELEASES_URL = 'https://github.com/charnould/pierre/releases'

export const UPDATE_CHECK_TOAST = {
  triggered: 'Vérification des mises à jour lancée.',
  devOnly: 'Disponible uniquement dans l’application installée.'
} as const

export type UpdateCheckAction = 'triggered' | 'dev-only' | 'open-releases'

export function isWindowsPlatform(ua: string, platform: string) {
  return /Windows/i.test(ua) || /Win/i.test(platform)
}

export function resolveUpdateCheckAction(triggered: boolean, isWin: boolean): UpdateCheckAction {
  return triggered ? 'triggered' : isWin ? 'dev-only' : 'open-releases'
}

export async function runAppUpdateCheck(
  api: Pick<Window['api'], 'checkForAppUpdates' | 'openExternal'> | undefined,
  userAgent: string,
  platform: string,
  notify: (message: string) => void
): Promise<boolean> {
  if (!api?.checkForAppUpdates) return false
  const action = resolveUpdateCheckAction(
    await api.checkForAppUpdates(),
    isWindowsPlatform(userAgent, platform)
  )
  if (action === 'open-releases') await api.openExternal(APP_RELEASES_URL)
  else notify(action === 'triggered' ? UPDATE_CHECK_TOAST.triggered : UPDATE_CHECK_TOAST.devOnly)
  return true
}
