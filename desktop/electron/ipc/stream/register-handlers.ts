import { openAsBlob } from 'node:fs'

import type { ChatTurn, WorkflowRequest } from '@pierre/shared/chat'
import { type BrowserWindow, ipcMain, type IpcMainInvokeEvent, session } from 'electron'

import { assertConfiguredServerUrl } from '../../lib/assert-server-origin'
import { assertWindowMainFrameSender } from '../../lib/ipc-sender'
import { netFetch } from '../../lib/net-fetch'
import { logMainError } from '../../services/logging'
import type { SettingsStore } from '../../services/settings-store'
import { aiChunkEventChannel, IPC_CHANNEL } from '../channels'
import { createStreamBatcher } from './batcher'
import { beginStream, cancelStream, endStream } from './lifecycle'

type NativeFile = { name: string; type: string; path: string }
type StreamStartParams = {
  requestId: string
  url: string
  config: string
  message: string
  conv_id: string
  files?: NativeFile[]
  history: ChatTurn[]
}
type StreamRequest = Pick<RequestInit, 'body' | 'headers'>
type GenerateAnswerParams = { requestId: string; url: string; body: WorkflowRequest }
type UiResponseParams = {
  url: string
  conv_id: string
  request_id: string
  response_secret: string
  answers: Array<{ question: string; answer: string }>
}

const activeStreams = new Map<
  string,
  { requestId: string; controller: AbortController; senderId?: number }
>()

export function abortStreamsForSender(senderId: number): void {
  for (const [requestId, entry] of activeStreams.entries()) {
    if (entry.senderId === senderId) {
      cancelStream(activeStreams, requestId)
    }
  }
}

export function abortAllStreams(): void {
  for (const requestId of activeStreams.keys()) {
    cancelStream(activeStreams, requestId)
  }
}

function emitChunk(event: IpcMainInvokeEvent, requestId: string, chunk: string): void {
  if (!event.sender.isDestroyed()) event.sender.send(aiChunkEventChannel(requestId), chunk)
}

async function streamNdjson(
  partition: string,
  store: SettingsStore | null,
  event: IpcMainInvokeEvent,
  requestId: string,
  url: string,
  endpoint: string,
  buildRequest: () => StreamRequest | Promise<StreamRequest>
): Promise<boolean> {
  const baseUrl = assertConfiguredServerUrl(store, url)
  const controller = beginStream(activeStreams, requestId)
  const entry = activeStreams.get(requestId)
  if (entry) entry.senderId = event.sender.id
  const batcher = createStreamBatcher((chunk) => emitChunk(event, requestId, chunk))

  try {
    const response = await netFetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      ...(await buildRequest()),
      signal: controller.signal,
      timeoutMs: 0,
      session: session.fromPartition(partition)
    })
    if (!response.ok || !response.body) {
      batcher.flush()
      emitChunk(event, requestId, `${JSON.stringify({ type: 'error' })}\n`)
      return false
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8')
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (controller.signal.aborted) {
          batcher.flush()
          await reader.cancel().catch(() => {})
          return false
        }
        if (value) batcher.push(decoder.decode(value, { stream: true }))
      }
      const tail = decoder.decode()
      if (tail) batcher.push(tail)
      batcher.flush()
      return true
    } finally {
      if (controller.signal.aborted) {
        void reader.cancel().catch(() => {})
      }
    }
  } catch (error) {
    batcher.flush()
    if (error instanceof Error && error.name === 'AbortError') return false
    logMainError('stream-response', error)
    emitChunk(event, requestId, `${JSON.stringify({ type: 'error' })}\n`)
    return false
  } finally {
    endStream(activeStreams, requestId, controller)
  }
}

export function registerStreamHandlers(
  partition: string,
  deps: {
    getStore: () => SettingsStore | null
    getWindow: () => BrowserWindow | null
  }
): void {
  ipcMain.handle(IPC_CHANNEL.stream.start, (event, p: StreamStartParams) => {
    assertWindowMainFrameSender(event, deps.getWindow)
    return streamNdjson(
      partition,
      deps.getStore(),
      event,
      p.requestId,
      p.url,
      '/chat',
      async () => {
        const body = new FormData()
        body.set('configId', p.config)
        body.set('message', p.message)
        body.set('conversationId', p.conv_id)
        body.set('history', JSON.stringify(p.history))
        for (const file of p.files ?? []) {
          body.append('files', await openAsBlob(file.path, { type: file.type }), file.name)
        }
        return { body }
      }
    )
  })

  ipcMain.handle(IPC_CHANNEL.stream.generateAnswer, (event, p: GenerateAnswerParams) => {
    assertWindowMainFrameSender(event, deps.getWindow)
    return streamNdjson(
      partition,
      deps.getStore(),
      event,
      p.requestId,
      p.url,
      '/workflows',
      () => ({
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(p.body)
      })
    )
  })

  ipcMain.handle(IPC_CHANNEL.stream.postUiResponse, async (event, p: UiResponseParams) => {
    try {
      assertWindowMainFrameSender(event, deps.getWindow)
      const baseUrl = assertConfiguredServerUrl(deps.getStore(), p.url)
      const response = await netFetch(`${baseUrl}/chat/responses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: p.conv_id,
          requestId: p.request_id,
          responseSecret: p.response_secret,
          answers: p.answers
        }),
        session: session.fromPartition(partition)
      })
      return response.ok
    } catch (error) {
      logMainError('post-ai-ui-response', error)
      return false
    }
  })

  ipcMain.handle(IPC_CHANNEL.stream.cancel, (event, requestId: string) => {
    assertWindowMainFrameSender(event, deps.getWindow)
    cancelStream(activeStreams, requestId)
  })

  ipcMain.handle(
    IPC_CHANNEL.stream.releaseConversationVm,
    async (event, p: { url: string; conv_id: string }) => {
      try {
        assertWindowMainFrameSender(event, deps.getWindow)
        const baseUrl = assertConfiguredServerUrl(deps.getStore(), p.url)
        const response = await netFetch(
          `${baseUrl}/chat/sessions/${encodeURIComponent(p.conv_id)}`,
          { method: 'DELETE', session: session.fromPartition(partition) }
        )
        return response.ok || response.status === 204
      } catch (error) {
        logMainError('release-conversation-vm', error)
        return false
      }
    }
  )
}
