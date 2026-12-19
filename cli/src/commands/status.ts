import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isConfigured, readEnvValue } from '../lib/config.ts'
import { commandVersion, fetchProductChannel, releaseParts, versionGreater } from '../lib/github.ts'
import { renderStatus, type StatusLine } from '../lib/output.ts'
import { serverInstalled } from '../lib/server-bundle.ts'
import { isHealthyResponse } from '../lib/server-service.ts'
import { type Context, runCommand } from '../lib/system.ts'

export async function showStatus(ctx: Context): Promise<number> {
  const lines = await collectStatus(ctx)
  ctx.runtime.writeOut(renderStatus(ctx, lines))
  return lines.some((line) => line.level === 'bad') ? 1 : 0
}

export async function collectStatus(ctx: Context): Promise<StatusLine[]> {
  if (!serverInstalled(ctx)) return []
  const configured = isConfigured(ctx.runtime)
  const [cliChannel, serverChannel, carlChannel, speechChannel] = await Promise.all([
    fetchProductChannel(ctx, 'cli').catch(() => null),
    fetchProductChannel(ctx, 'server').catch(() => null),
    fetchProductChannel(ctx, 'carl').catch(() => null),
    fetchProductChannel(ctx, 'speech').catch(() => null)
  ])
  const serverVersion = await installedServer(ctx)
  const serverLatest = serverChannel?.tag ?? ''
  const carlVersion = installedCarl(ctx)
  const carlLatest = carlChannel?.tag ?? ''
  const speechVersion = installedSpeech(ctx)
  const speechLatest = speechChannel?.tag ?? ''
  const cliLatest = cliChannel?.tag ?? ''
  const lines: StatusLine[] = [versionLine('cli', ctx.version, cliLatest, true)]
  if (!configured) {
    lines.unshift({
      level: 'bad',
      label: 'configuration',
      value: 'absente'
    })
    lines.push(versionLine('server', serverVersion, serverLatest, null))
    lines.push(versionLine('carl', carlVersion, carlLatest, null))
    lines.push(versionLine('speech', speechVersion, speechLatest, null))
  } else {
    const host = readEnvValue(ctx.runtime.paths.envFile, 'HOST')
    const local = await serviceUp(ctx)
    const publicUp = host ? await endpointUp(ctx, `https://${host}/up`) : false
    const carlUp = local ? await carlUpNow(ctx) : false
    const speechUp = local ? await speechUpNow(ctx) : false
    lines.unshift({
      level: publicUp ? 'ok' : 'bad',
      label: 'www',
      value: host ? `https://${host}` : 'absent',
      hint: publicUp ? undefined : 'Vérifiez le DNS, les ports 80 et 443, puis relancez pierre.'
    })
    lines.push(versionLine('server', serverVersion, serverLatest, local))
    lines.push(versionLine('carl', carlVersion, carlLatest, carlUp))
    lines.push(versionLine('speech', speechVersion, speechLatest, speechUp))
  }
  return lines
}

function versionLine(
  label: string,
  installed: string,
  latest: string,
  up: boolean | null
): StatusLine {
  const value = !installed || installed === 'absent' ? 'absent' : installed
  const next =
    releaseParts(value) && releaseParts(latest) && versionGreater(latest, installed)
      ? latest
      : undefined
  if (up === null) return { level: installed === 'absent' ? 'warn' : 'ok', label, value, next }
  if (up) return { level: 'ok', label, value, next }
  return {
    level: 'bad',
    label,
    value: installed === 'absent' ? 'indisponible' : value,
    next,
    hint:
      label === 'carl' || label === 'speech'
        ? 'Relancer : pierre update'
        : 'Voir les journaux : pierre logs'
  }
}

async function installedServer(ctx: Context): Promise<string> {
  try {
    const version = await commandVersion(ctx, ctx.runtime.paths.bin)
    return version || 'absent'
  } catch {
    return 'absent'
  }
}

function installedCarl(ctx: Context): string {
  return installedStamp(ctx, 'carl')
}

function installedSpeech(ctx: Context): string {
  return installedStamp(ctx, 'speech')
}

function installedStamp(ctx: Context, name: 'carl' | 'speech'): string {
  const file = join(ctx.runtime.paths.home, 'models', name, 'version')
  if (!existsSync(file)) return 'absent'
  return readFileSync(file, 'utf8').replace(/\s+/g, '') || 'absent'
}

async function serviceUp(ctx: Context): Promise<boolean> {
  const active = await runCommand(ctx.runtime, 'systemctl', ['is-active', 'pierre'])
  if (active.stdout.trim() !== 'active') return false
  return endpointUp(ctx, 'http://127.0.0.1:3000/up')
}

async function endpointUp(ctx: Context, url: string): Promise<boolean> {
  const response = await ctx.runtime.request(url, { timeoutMs: 5000 })
  return isHealthyResponse(response.status, response.body)
}

async function carlUpNow(ctx: Context): Promise<boolean> {
  const response = await ctx.runtime.request('http://127.0.0.1:3000/carl', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"texte":"la chaudière est en panne"}',
    timeoutMs: 8000
  })
  return response.status === 200
}

async function speechUpNow(ctx: Context): Promise<boolean> {
  const response = await ctx.runtime.request('http://127.0.0.1:3000/speech', { timeoutMs: 5000 })
  return response.status === 200
}
