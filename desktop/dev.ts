import { watch } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { buildMain, buildPreloads, buildReportAssets } from './build'
import { DEV_ASSETS, devStylesheet } from './build-plugin'
import index from './index.html'
import mascot from './mascot.html'

const DESKTOP = import.meta.dir

export async function startRenderer(port = 0) {
  await mkdir(DEV_ASSETS, { recursive: true })
  const pdfWorker = Bun.resolveSync('pdfjs-dist/build/pdf.worker.min.mjs', DESKTOP)
  await Bun.write(join(DEV_ASSETS, 'pdf.worker.mjs'), Bun.file(pdfWorker))
  return Bun.serve({
    port,
    routes: {
      '/': index,
      '/mascot.html': mascot,
      '/assets/*': { dir: DEV_ASSETS },
      '/styles/*': (req) =>
        devStylesheet(decodeURIComponent(new URL(req.url).pathname.slice('/styles/'.length)))
    },
    development: {
      hmr: true,
      console: false
    }
  })
}

async function rebuildMain() {
  await buildMain({ outdir: join(DESKTOP, 'dist/main') })
  await buildPreloads({ outdir: join(DESKTOP, 'dist/preload') })
  await buildReportAssets({ outdir: join(DESKTOP, 'dist/report') })
}

function watchSources(onChange: () => void) {
  for (const dir of ['electron', 'preload', 'src/shared']) {
    const watcher = watch(join(DESKTOP, dir), { recursive: true }, () => onChange())
    watcher.on('error', (error) => console.error(`[dev] watch error in ${dir}:`, error))
  }
}

async function main() {
  const server = await startRenderer()
  const rendererUrl = server.url.origin
  let child: Bun.Subprocess | null = null
  let stopping = false
  let pending = false
  let queued = false
  let timer: ReturnType<typeof setTimeout> | undefined

  async function restart() {
    const previous = child
    child = null
    previous?.kill()
    await previous?.exited
    if (stopping) return
    child = Bun.spawn({
      cmd: [process.execPath, 'x', 'electron', '.'],
      cwd: DESKTOP,
      env: { ...process.env, ELECTRON_RENDERER_URL: rendererUrl },
      stdin: 'inherit',
      stdout: 'inherit',
      stderr: 'inherit'
    })
  }

  async function reload() {
    if (pending) {
      queued = true
      return
    }
    pending = true
    try {
      await rebuildMain()
      await restart()
    } catch (error) {
      console.error(error)
    } finally {
      pending = false
      if (queued) {
        queued = false
        timer = setTimeout(() => void reload(), 80)
      }
    }
  }

  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(() => void reload(), 80)
  }

  watchSources(schedule)
  await reload()
  console.log(rendererUrl)

  function shutdown() {
    stopping = true
    clearTimeout(timer)
    child?.kill()
    void server.stop(true)
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

if (import.meta.main) {
  await main()
}
