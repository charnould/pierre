import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { cleanHost, isConfigured, readEnvValue } from './config.ts'
import { publishFile } from './fs.ts'
import { type Context, must, runCommand } from './system.ts'

const CADDY_HEADER = '# Managed by PIERRE\n'

function caddyfile(host: string): string {
  return `${CADDY_HEADER}{
	key_type p256
}

${host} {
	tls {
		protocols tls1.3
	}
	reverse_proxy 127.0.0.1:3000 {
		flush_interval -1
		transport http {
			read_timeout 30m
			write_timeout 30m
			response_header_timeout 30m
		}
	}
}
`
}

export function writeCaddyFile(ctx: Context, content: string): void {
  const file = ctx.runtime.paths.caddyFile
  const temporary = `${file}.new`
  mkdirSync(dirname(file), { recursive: true })
  try {
    writeFileSync(temporary, content)
    publishFile(temporary, file)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

export async function reloadCaddy(ctx: Context): Promise<void> {
  await must(ctx.runtime, 'systemctl', ['enable', 'caddy'])
  const active = await runCommand(ctx.runtime, 'systemctl', ['is-active', '--quiet', 'caddy'])
  await must(ctx.runtime, 'systemctl', [active.code === 0 ? 'reload' : 'start', 'caddy'])
}

export async function writeCaddy(ctx: Context, host: string): Promise<void> {
  writeCaddyFile(ctx, caddyfile(host))
  await reloadCaddy(ctx)
}

export async function syncCaddy(ctx: Context): Promise<void> {
  if (!isConfigured(ctx.runtime)) return
  const { caddyFile, caddyOwnerFile, envFile } = ctx.runtime.paths
  if (!existsSync(caddyOwnerFile) || !existsSync(caddyFile)) return
  const current = readFileSync(caddyFile, 'utf8')
  if (!current.startsWith(CADDY_HEADER)) return
  const host = cleanHost(readEnvValue(envFile, 'HOST'))
  if (!host) return
  const next = caddyfile(host)
  if (current === next) return
  writeCaddyFile(ctx, next)
  try {
    await reloadCaddy(ctx)
  } catch (error) {
    try {
      writeCaddyFile(ctx, current)
      await reloadCaddy(ctx)
    } catch {
      // Original reload error takes precedence.
    }
    throw error
  }
}
