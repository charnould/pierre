import { withPierreLock } from '../lib/file-lock.ts'
import { type Context, runCommand } from '../lib/system.ts'
import { failed } from '../lib/text.ts'
import { stageCliUpdate } from './cli-release.ts'
import { updateServer } from './update-server.ts'

export async function update(ctx: Context, argv: string[] = []): Promise<number> {
  let serverOnly = false
  for (const arg of argv) {
    if (arg === '--server') {
      serverOnly = true
      continue
    }
    failed(ctx, 'Usage : pierre update [--server]')
    return 2
  }
  if (!serverOnly) {
    const cli = await withPierreLock(ctx, () => stageCliUpdate(ctx))
    if (cli === null || cli === 'failed') return 1
    if (cli === 'updated') {
      const result = await runCommand(ctx.runtime, ctx.runtime.paths.cmd, ['update', '--server'], {
        env: ctx.runtime.env,
        inherit: true
      })
      return result.code
    }
  }
  return (await withPierreLock(ctx, () => updateServer(ctx))) ?? 1
}
