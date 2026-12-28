import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isModelName, type ModelName } from '../../../shared/models.ts'
import { caddyGoVersion, isCaddyPqReady } from '../lib/caddy.ts'
import { isConfigured, readEnvValue } from '../lib/config.ts'
import { commandVersion, fetchProductChannel, releaseParts, versionGreater } from '../lib/github.ts'
import { CLI_MODELS } from '../lib/models.ts'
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
  const [cliChannel, serverChannel, ...modelChannels] = await Promise.all([
    fetchProductChannel(ctx, 'cli').catch(() => null),
    fetchProductChannel(ctx, 'server').catch(() => null),
    ...CLI_MODELS.map((name) => fetchProductChannel(ctx, name).catch(() => null))
  ])
  const serverVersion = await installedServer(ctx)
  const serverLatest = serverChannel?.tag ?? ''
  const cliLatest = cliChannel?.tag ?? ''
  const modelVersions = CLI_MODELS.map((name, index) => ({
    name,
    installed: installedStamp(ctx, name),
    latest: modelChannels[index]?.tag ?? ''
  }))

  const lines: StatusLine[] = [versionLine('cli', ctx.version, cliLatest, true)]
  if (!configured) {
    lines.unshift({
      level: 'bad',
      label: 'configuration',
      value: 'absente'
    })
    lines.push(versionLine('server', serverVersion, serverLatest, null))
    for (const model of modelVersions) {
      lines.push(versionLine(model.name, model.installed, model.latest, null))
    }
  } else {
    const host = readEnvValue(ctx.runtime.paths.envFile, 'HOST')
    const [local, caddyGo, publicUp] = await Promise.all([
      serviceUp(ctx),
      caddyGoVersion(ctx),
      host ? endpointUp(ctx, `https://${host}/up`) : Promise.resolve(false)
    ])
    const modelsUp = local
      ? await Promise.all(CLI_MODELS.map((name) => modelUpNow(ctx, name)))
      : CLI_MODELS.map(() => false)
    lines.unshift({
      level: publicUp ? 'ok' : 'bad',
      label: 'www',
      value: host ? `https://${host}` : 'absent',
      hint: publicUp ? undefined : 'Vérifiez le DNS, les ports 80 et 443, puis relancez pierre.'
    })
    if (caddyGo && !isCaddyPqReady(caddyGo)) {
      lines.push({
        level: 'warn',
        label: 'tls',
        value: caddyGo.raw,
        hint: 'Caddy compilé avec Go < 1.24 : mettez à jour Caddy pour activer TLS 1.3 X25519MLKEM768.'
      })
    }
    lines.push(versionLine('server', serverVersion, serverLatest, local))
    for (const [index, model] of modelVersions.entries()) {
      lines.push(versionLine(model.name, model.installed, model.latest, modelsUp[index] ?? false))
    }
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
  if (up === null)
    return {
      level: installed === 'absent' ? 'warn' : 'ok',
      label,
      value,
      next
    }
  if (up) return { level: 'ok', label, value, next }
  return {
    level: 'bad',
    label,
    value: installed === 'absent' ? 'indisponible' : value,
    next,
    hint: isModelName(label) ? 'Relancer : pierre update' : 'Voir les journaux : pierre logs'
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

function installedStamp(ctx: Context, name: ModelName): string {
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

const MODEL_PROBES: Record<ModelName, { url: string; body?: string; timeoutMs: number }> = {
  carl: {
    url: 'http://127.0.0.1:3000/carl',
    body: '{"texte":"la chaudière est en panne"}',
    timeoutMs: 8000
  },
  mario: {
    url: 'http://127.0.0.1:3000/mario',
    body: '{"texte":"Remplacement mitigeur douche"}',
    timeoutMs: 8000
  },
  speech: {
    url: 'http://127.0.0.1:3000/speech',
    timeoutMs: 5000
  }
}

async function modelUpNow(ctx: Context, name: ModelName): Promise<boolean> {
  const probe = MODEL_PROBES[name]
  const response = await ctx.runtime.request(
    probe.url,
    probe.body
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: probe.body,
          timeoutMs: probe.timeoutMs
        }
      : { timeoutMs: probe.timeoutMs }
  )
  return response.status === 200
}
