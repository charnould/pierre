import type { UserPrincipal } from '@pierre/shared/users'
import { type BrowserWindow, ipcMain, type Session, session } from 'electron'

import type { LoginResult } from '../../../src/shared/lib/login-errors'
import { assertHttpUrl } from '../../lib/assert-http-url'
import { assertConfiguredServerUrl } from '../../lib/assert-server-origin'
import { assertWindowMainFrameSender } from '../../lib/ipc-sender'
import { netFetch } from '../../lib/net-fetch'
import { logMainError } from '../../services/logging'
import type { SettingsStore } from '../../services/settings-store'
import { IPC_CHANNEL } from '../channels'
import {
  authRequestHeaders,
  isPierreAuthCookie,
  loginFailureFromStatus,
  principalFailureFromStatus
} from './login-result'

async function readPrincipal(ses: Session, baseUrl: string): Promise<LoginResult> {
  try {
    const safeUrl = assertHttpUrl(baseUrl)
    const response = await netFetch(`${safeUrl}/me`, { session: ses })
    if (!response.ok)
      return {
        ok: false,
        message: principalFailureFromStatus(response.status)
      }
    const body = (await response.json()) as { data?: UserPrincipal }
    return body.data ? { ok: true, user: body.data } : { ok: false, message: 'invalid_response' }
  } catch (error) {
    logMainError('auth.principal', error)
    return { ok: false, message: 'network_error' }
  }
}

async function signIn(
  ses: Session,
  baseUrl: string,
  email: string,
  password: string
): Promise<LoginResult> {
  try {
    const safeUrl = assertHttpUrl(baseUrl)
    const response = await netFetch(`${safeUrl}/auth/sign-in/email`, {
      method: 'POST',
      session: ses,
      headers: authRequestHeaders(safeUrl),
      body: JSON.stringify({ email, password })
    })
    if (!response.ok) return { ok: false, message: loginFailureFromStatus(response.status) }
    return readPrincipal(ses, safeUrl)
  } catch (error) {
    logMainError('auth.sign-in', error)
    return { ok: false, message: 'network_error' }
  }
}

async function clearAllPierreAuthCookies(ses: Session, fallbackUrl?: string): Promise<void> {
  const cookies = await ses.cookies.get({})
  await Promise.all(
    cookies
      .filter(({ name }) => isPierreAuthCookie(name))
      .map((cookie) => {
        const domain = cookie.domain?.replace(/^\./, '')
        const cookieUrl = domain
          ? `${cookie.secure ? 'https' : 'http'}://${domain}${cookie.path || '/'}`
          : fallbackUrl
        return cookieUrl ? ses.cookies.remove(cookieUrl, cookie.name) : Promise.resolve()
      })
  )
}

async function signOut(ses: Session, baseUrl: string): Promise<void> {
  let safeUrl: string | undefined
  try {
    safeUrl = assertHttpUrl(baseUrl)
    await netFetch(`${safeUrl}/auth/sign-out`, {
      method: 'POST',
      session: ses,
      headers: authRequestHeaders(safeUrl)
    })
  } catch (error) {
    logMainError('auth.sign-out', error)
  } finally {
    await clearAllPierreAuthCookies(ses, safeUrl)
  }
}

export function registerAuthHandlers(
  partition: string,
  store: SettingsStore,
  getWindow: () => BrowserWindow | null
): void {
  ipcMain.handle(
    IPC_CHANNEL.auth.login,
    async (event, { url, email, password }: { url: string; email: string; password: string }) => {
      assertWindowMainFrameSender(event, getWindow)
      const safeUrl = assertHttpUrl(url)
      const ses = session.fromPartition(partition)
      await signOut(ses, safeUrl)
      return signIn(ses, safeUrl, email, password)
    }
  )

  ipcMain.handle(IPC_CHANNEL.auth.restoreSession, async (event) => {
    assertWindowMainFrameSender(event, getWindow)
    const saved = store.readSettings()
    const url = typeof saved?.['url'] === 'string' ? saved['url'] : ''
    if (!url) return { ok: false, message: 'session_expired' }
    return readPrincipal(session.fromPartition(partition), url)
  })

  ipcMain.handle(IPC_CHANNEL.auth.logout, async (event) => {
    assertWindowMainFrameSender(event, getWindow)
    const saved = store.readSettings()
    const ses = session.fromPartition(partition)
    if (typeof saved?.['url'] === 'string' && saved['url'].trim()) {
      await signOut(ses, saved['url'])
    } else {
      await clearAllPierreAuthCookies(ses)
    }
    return true
  })

  ipcMain.handle(
    IPC_CHANNEL.auth.getChatBoot,
    async (event, { url, config }: { url: string; config?: string }) => {
      const params = new URLSearchParams()
      if (config) params.set('configId', config)
      const qs = params.toString()
      try {
        assertWindowMainFrameSender(event, getWindow)
        const safeUrl = assertConfiguredServerUrl(store, url)
        const response = await netFetch(`${safeUrl}/chat/config${qs ? `?${qs}` : ''}`, {
          session: session.fromPartition(partition)
        })
        if (!response.ok) return null
        const body = (await response.json()) as { data?: unknown }
        return body.data ?? null
      } catch (error) {
        logMainError('get-chat-boot', error)
        return null
      }
    }
  )
}
