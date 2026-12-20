import { rmSync, writeFileSync } from 'node:fs'

import { publishFile } from './fs.ts'
import { CommandFailed, type Context, must, runCommand, type Runtime } from './system.ts'

function serverUnit(ctx: Context): string {
  const { bin, envFile, home, keyFile, serverCurrent, smolvmCache, smolvmData, smolvmHome } =
    ctx.runtime.paths
  return `[Unit]
Description=PIERRE
After=network-online.target
Wants=network-online.target

[Service]
Environment=NODE_ENV=production
Environment=PIERRE_HOME=${home}
Environment=HOME=${smolvmHome}
Environment=XDG_CACHE_HOME=${smolvmCache}
Environment=XDG_DATA_HOME=${smolvmData}
Environment=LD_LIBRARY_PATH=${serverCurrent}
EnvironmentFile=${envFile}
LoadCredential=master_key:${keyFile}
ExecStart=${bin}
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
`
}

async function writeUnit(ctx: Context, content: string) {
  const path = ctx.runtime.paths.unitFile
  const temporary = `${path}.new`
  try {
    writeFileSync(temporary, content)
    publishFile(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
  await must(ctx.runtime, 'systemctl', ['daemon-reload'])
}

export async function writeServerUnit(ctx: Context) {
  await writeUnit(ctx, serverUnit(ctx))
}

export function isHealthyResponse(status: number, body: string): boolean {
  return status >= 200 && status < 300 && body.trim() === 'ok'
}

export async function waitForBody(
  runtime: Runtime,
  url: string,
  attempts: number,
  timeoutMs = 2000
): Promise<boolean> {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const response = await runtime.request(url, { timeoutMs })
    if (isHealthyResponse(response.status, response.body)) return true
    if (attempt < attempts) await runtime.sleep(1000)
  }
  return false
}

export async function printServiceFailure(ctx: Context, error?: unknown): Promise<void> {
  const message =
    error instanceof CommandFailed ? error.output : error instanceof Error ? error.message : ''
  if (message) ctx.runtime.writeErr(message.endsWith('\n') ? message : `${message}\n`)
  const journal = await runCommand(ctx.runtime, 'journalctl', [
    '-u',
    'pierre',
    '-n',
    '30',
    '--no-pager'
  ])
  if (journal.stdout) ctx.runtime.writeErr(journal.stdout)
  if (journal.stderr) ctx.runtime.writeErr(journal.stderr)
}
