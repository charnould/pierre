import { describe, expect, it } from 'bun:test'

import { handleSquirrelStartup } from './squirrel-startup'

const WIN_EXEC_PATH = 'C:\\Users\\agent\\AppData\\Local\\pierre\\app-0.40.19\\pierre.exe'
const EXPECTED_UPDATE_EXE = 'C:\\Users\\agent\\AppData\\Local\\pierre\\Update.exe'

describe('handleSquirrelStartup', () => {
  it('returns false on non-win32 platforms', () => {
    let quitCalls = 0
    let updateCalls = 0

    const handled = handleSquirrelStartup({
      platform: 'darwin',
      argv: [WIN_EXEC_PATH, '--squirrel-install'],
      execPath: WIN_EXEC_PATH,
      quit: () => {
        quitCalls++
      },
      runUpdate: () => {
        updateCalls++
      }
    })

    expect(handled).toBe(false)
    expect(quitCalls).toBe(0)
    expect(updateCalls).toBe(0)
  })

  it('returns false for normal launches and --squirrel-firstrun', () => {
    for (const argv of [[WIN_EXEC_PATH], [WIN_EXEC_PATH, '--squirrel-firstrun']]) {
      let quitCalls = 0
      let updateCalls = 0

      const handled = handleSquirrelStartup({
        platform: 'win32',
        argv,
        execPath: WIN_EXEC_PATH,
        quit: () => {
          quitCalls++
        },
        runUpdate: () => {
          updateCalls++
        }
      })

      expect(handled).toBe(false)
      expect(quitCalls).toBe(0)
      expect(updateCalls).toBe(0)
    }
  })

  it('creates shortcuts and quits on --squirrel-install and --squirrel-updated', () => {
    for (const flag of ['--squirrel-install', '--squirrel-updated']) {
      const calls: Array<{ updateExe: string; args: string[] }> = []
      let quitCalls = 0

      const handled = handleSquirrelStartup({
        platform: 'win32',
        argv: [WIN_EXEC_PATH, flag],
        execPath: WIN_EXEC_PATH,
        quit: () => {
          quitCalls++
        },
        runUpdate: (updateExe, args, done) => {
          calls.push({ updateExe, args })
          done()
        }
      })

      expect(handled).toBe(true)
      expect(calls).toEqual([
        {
          updateExe: EXPECTED_UPDATE_EXE,
          args: ['--createShortcut=pierre.exe']
        }
      ])
      expect(quitCalls).toBe(1)
    }
  })

  it('removes shortcuts and quits on --squirrel-uninstall', () => {
    const calls: Array<{ updateExe: string; args: string[] }> = []
    let quitCalls = 0

    const handled = handleSquirrelStartup({
      platform: 'win32',
      argv: [WIN_EXEC_PATH, '--squirrel-uninstall'],
      execPath: WIN_EXEC_PATH,
      quit: () => {
        quitCalls++
      },
      runUpdate: (updateExe, args, done) => {
        calls.push({ updateExe, args })
        done()
      }
    })

    expect(handled).toBe(true)
    expect(calls).toEqual([
      {
        updateExe: EXPECTED_UPDATE_EXE,
        args: ['--removeShortcut=pierre.exe']
      }
    ])
    expect(quitCalls).toBe(1)
  })

  it('quits immediately without spawning Update.exe on --squirrel-obsolete', () => {
    let quitCalls = 0
    let updateCalls = 0

    const handled = handleSquirrelStartup({
      platform: 'win32',
      argv: [WIN_EXEC_PATH, '--squirrel-obsolete'],
      execPath: WIN_EXEC_PATH,
      quit: () => {
        quitCalls++
      },
      runUpdate: () => {
        updateCalls++
      }
    })

    expect(handled).toBe(true)
    expect(updateCalls).toBe(0)
    expect(quitCalls).toBe(1)
  })

  it('invokes quit only once even if done is called multiple times', () => {
    let quitCalls = 0

    handleSquirrelStartup({
      platform: 'win32',
      argv: [WIN_EXEC_PATH, '--squirrel-install'],
      execPath: WIN_EXEC_PATH,
      quit: () => {
        quitCalls++
      },
      runUpdate: (_updateExe, _args, done) => {
        done()
        done()
      }
    })

    expect(quitCalls).toBe(1)
  })
})
