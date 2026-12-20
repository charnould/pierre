import { backup } from './commands/backup.ts'
import { initEnv, printEnv } from './commands/env.ts'
import { installCommand } from './commands/install.ts'
import { logs } from './commands/logs.ts'
import { remove } from './commands/remove.ts'
import { reset } from './commands/reset.ts'
import { restart } from './commands/restart.ts'
import { restore } from './commands/restore.ts'
import { rotateKey } from './commands/rotate-key.ts'
import { showStatus } from './commands/status.ts'
import { update } from './commands/update.ts'
import { withPierreLock } from './lib/file-lock.ts'
import { type Context, createRuntime, Exit, Interrupted, requireRoot } from './lib/system.ts'
import { sayError } from './lib/text.ts'
import { CLI_VERSION } from './version.ts'

function rejectExtraArgs(ctx: Context, rest: readonly string[]): boolean {
  if (rest.length === 0) return false
  sayError(ctx, `Argument inattendu : ${rest[0]}`)
  return true
}

export async function run(argv: string[], ctx: Context): Promise<number> {
  const [command = '', ...rest] = argv
  if (command === '--version' || command === '-v') {
    if (rejectExtraArgs(ctx, rest)) return 2
    ctx.runtime.writeOut(`${ctx.version}\n`)
    return 0
  }
  if (command === 'install') {
    return breathe(ctx, () => installCommand(ctx, rest))
  }
  if (command === 'env' && rest[0] === '--init') {
    if (rest.length !== 1) {
      sayError(ctx, 'Commande inconnue.')
      return 2
    }
    return initEnv(ctx)
  }
  requireRoot(ctx.runtime)
  switch (command) {
    case '':
      return showStatus(ctx)
    case 'update':
      return breathe(ctx, () => update(ctx, rest))
    case 'restart':
      if (rejectExtraArgs(ctx, rest)) return 2
      return breathe(ctx, () => locked(ctx, () => restart(ctx)))
    case 'backup':
      if (rejectExtraArgs(ctx, rest)) return 2
      return breathe(ctx, () => locked(ctx, () => backup(ctx)))
    case 'restore':
      return breathe(ctx, () => locked(ctx, () => restore(ctx, rest)))
    case 'reset':
      return breathe(ctx, () => locked(ctx, () => reset(ctx, rest)))
    case 'rotate-key':
      return breathe(ctx, () => locked(ctx, () => rotateKey(ctx, rest)))
    case 'logs':
      if (rejectExtraArgs(ctx, rest)) return 2
      return breathe(ctx, () => logs(ctx))
    case 'env':
      if (rejectExtraArgs(ctx, rest)) return 2
      return printEnv(ctx)
    case 'remove':
      if (rejectExtraArgs(ctx, rest)) return 2
      return breathe(ctx, () => locked(ctx, () => remove(ctx)))
    default:
      sayError(ctx, 'Commande inconnue.')
      return 2
  }
}

async function locked(ctx: Context, command: () => Promise<number>): Promise<number> {
  return (await withPierreLock(ctx, command)) ?? 1
}

async function breathe(ctx: Context, command: () => Promise<number>): Promise<number> {
  ctx.runtime.writeOut('\n')
  try {
    return await command()
  } finally {
    ctx.runtime.writeOut('\n')
  }
}

const entrypoint = import.meta.main

if (entrypoint) {
  const runtime = createRuntime()
  const ctx: Context = { runtime, version: CLI_VERSION }
  let interruptedCode: number | undefined
  const stop = (code: number) => {
    interruptedCode ??= code
    runtime.interrupt()
  }
  process.on('SIGINT', () => stop(130))
  process.on('SIGTERM', () => stop(143))
  run(Bun.argv.slice(2), ctx)
    .then((code) => {
      process.exitCode = interruptedCode ?? code
    })
    .catch((error: unknown) => {
      if (error instanceof Interrupted) {
        process.exitCode = interruptedCode ?? 1
        return
      }
      if (error instanceof Exit) {
        if (error.message) runtime.writeErr(`${error.message}\n`)
        process.exitCode = error.code
        return
      }
      const message = error instanceof Error ? error.message : 'Erreur inattendue.'
      runtime.writeErr(`${message}\n`)
      process.exitCode = 1
    })
}
