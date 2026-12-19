import { spawn } from 'node:child_process'
import { win32 } from 'node:path'

type SquirrelStartupDeps = {
  platform?: NodeJS.Platform
  argv?: readonly string[]
  execPath?: string
  quit: () => void
  runUpdate?: (updateExe: string, args: string[], done: () => void) => void
}

function defaultRunUpdate(updateExe: string, args: string[], done: () => void) {
  const child = spawn(updateExe, args, { detached: true })
  child.once('close', done)
  child.once('error', done)
}

export function handleSquirrelStartup({
  platform = process.platform,
  argv = process.argv,
  execPath = process.execPath,
  quit,
  runUpdate = defaultRunUpdate
}: SquirrelStartupDeps): boolean {
  if (platform !== 'win32') return false

  const cmd = argv[1]
  const updateExe = win32.resolve(win32.dirname(execPath), '..', 'Update.exe')
  const target = win32.basename(execPath)

  let settled = false
  const done = () => {
    if (settled) return
    settled = true
    quit()
  }

  if (cmd === '--squirrel-install' || cmd === '--squirrel-updated') {
    runUpdate(updateExe, [`--createShortcut=${target}`], done)
    return true
  }

  if (cmd === '--squirrel-uninstall') {
    runUpdate(updateExe, [`--removeShortcut=${target}`], done)
    return true
  }

  if (cmd === '--squirrel-obsolete') {
    done()
    return true
  }

  return false
}
