import { statSync, watch } from 'node:fs'
import { join } from 'node:path'

import { buildSite } from './build'
import { SITE } from './layout'

const DOCS_DIR = join(import.meta.dir, '..')
const DIST_DIR = join(DOCS_DIR, 'dist')
const PORT = Number(Bun.env['PORT'] ?? 4321)

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

await buildSite()

let rebuildTimer: ReturnType<typeof setTimeout> | undefined
function triggerRebuild() {
  if (rebuildTimer) clearTimeout(rebuildTimer)
  rebuildTimer = setTimeout(() => {
    buildSite().catch((err) => console.error('Erreur de build :', err))
  }, 80)
}

for (const dir of [join(DOCS_DIR, 'content'), join(DOCS_DIR, 'site')]) {
  const watcher = watch(dir, { recursive: true }, triggerRebuild)
  watcher.on('error', (error) => console.error('Erreur de surveillance :', error))
}

const server = Bun.serve({
  port: PORT,
  fetch(request) {
    const { pathname } = new URL(request.url)
    if (pathname === '/' || pathname === SITE.base) {
      return Response.redirect(`${SITE.base}/`, 302)
    }

    const decoded = decodeURIComponent(
      pathname.startsWith(SITE.base) ? pathname.slice(SITE.base.length) || '/' : pathname
    )

    const candidates = decoded.endsWith('/')
      ? [join(DIST_DIR, decoded, 'index.html')]
      : [join(DIST_DIR, decoded), join(DIST_DIR, decoded, 'index.html')]

    for (const candidate of candidates) {
      if (isFile(candidate)) {
        const file = Bun.file(candidate)
        if (candidate.endsWith('.md')) {
          return new Response(file, {
            headers: { 'Content-Type': 'text/markdown; charset=utf-8' }
          })
        }
        return new Response(file)
      }
    }

    const notFound = join(DIST_DIR, '404.html')
    return isFile(notFound)
      ? new Response(Bun.file(notFound), { status: 404 })
      : new Response('404 Not Found', { status: 404 })
  }
})

console.log(`→ Serveur docs prêt sur http://localhost:${server.port}${SITE.base}/`)
