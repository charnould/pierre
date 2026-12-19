import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO_ROOT = join(import.meta.dir, '..', '..')
const ICONS_DIR = join(REPO_ROOT, 'desktop', 'src', 'assets', 'icons')
const MASTER_SVG = join(ICONS_DIR, 'icon.svg')
const MACOS_DIR = join(ICONS_DIR, 'macos')
const WINDOWS_DIR = join(ICONS_DIR, 'windows')
const LINUX_DIR = join(ICONS_DIR, 'linux', 'icons')
const SERVER_ICONS_DIR = join(REPO_ROOT, 'server', 'assets', 'icons')
const DOCS_PUBLIC_DIR = join(REPO_ROOT, 'docs', 'public')

const MACOS_SIZES = [16, 32, 64, 128, 256, 512, 1024] as const
const WINDOWS_SIZES = [16, 32, 48, 64, 128, 256] as const
const LINUX_SIZES = [16, 32, 48, 64, 128, 256, 512] as const

const SERVER_PNGS: ReadonlyArray<readonly [string, number]> = [
  ['apple-touch-icon.png', 180],
  ['icon-192.png', 192],
  ['icon-512.png', 512]
]

const ICONSET_ENTRIES: ReadonlyArray<readonly [string, number]> = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024]
]

async function run(cmd: string[]): Promise<void> {
  const proc = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' })
  const [code, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()])
  if (code !== 0) {
    throw new Error(`${cmd.join(' ')} failed (${code}): ${stderr.trim()}`)
  }
}

function requireBinary(name: string): string {
  const bin = Bun.which(name)
  if (!bin) throw new Error(`Required binary not found in PATH: ${name}`)
  return bin
}

function buildMacosCanvasSvg(masterSvg: string): string {
  // Apple HIG macOS icon grid: 824x824 squircle centered on a 1024x1024 transparent canvas
  // with a subtle Dock drop shadow.
  const nestedSvg = masterSvg.replace(
    /<svg\b([^>]*)>/,
    '<svg x="100" y="100" width="824" height="824" viewBox="0 0 512 512" fill="none">'
  )

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" fill="none">
  <defs>
    <filter id="macos-dock-shadow" filterUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
      <feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000000" flood-opacity="0.30" />
    </filter>
  </defs>
  <g filter="url(#macos-dock-shadow)">
    ${nestedSvg}
  </g>
</svg>
`
}

async function rasterize(
  rsvg: string,
  svgPath: string,
  size: number,
  outPath: string
): Promise<void> {
  await run([rsvg, '-w', String(size), '-h', String(size), svgPath, '-o', outPath])
}

async function main(): Promise<void> {
  const rsvg = requireBinary('rsvg-convert')
  const magick = requireBinary('magick')
  const iconutil = process.platform === 'darwin' ? requireBinary('iconutil') : null

  const masterSvg = await Bun.file(MASTER_SVG).text()

  await Promise.all([
    mkdir(MACOS_DIR, { recursive: true }),
    mkdir(WINDOWS_DIR, { recursive: true }),
    mkdir(LINUX_DIR, { recursive: true }),
    mkdir(SERVER_ICONS_DIR, { recursive: true }),
    mkdir(DOCS_PUBLIC_DIR, { recursive: true })
  ])

  const workDir = await mkdtemp(join(tmpdir(), 'pierre-icons-'))
  try {
    const macosSvgPath = join(workDir, 'icon-macos.svg')
    await Bun.write(macosSvgPath, buildMacosCanvasSvg(masterSvg))

    // Root 1024x1024 full-bleed PNG
    await rasterize(rsvg, MASTER_SVG, 1024, join(ICONS_DIR, 'icon.png'))

    // Windows full-bleed PNGs + multi-resolution .ico
    const winPngs: string[] = []
    for (const size of WINDOWS_SIZES) {
      const out = join(WINDOWS_DIR, `${size}x${size}.png`)
      await rasterize(rsvg, MASTER_SVG, size, out)
      winPngs.push(out)
    }
    const windowsIco = join(WINDOWS_DIR, 'icon.ico')
    await run([magick, ...winPngs, windowsIco])

    // Linux full-bleed PNGs
    for (const size of LINUX_SIZES) {
      await rasterize(rsvg, MASTER_SVG, size, join(LINUX_DIR, `${size}x${size}.png`))
    }

    // macOS HIG-padded PNGs + .icns
    for (const size of MACOS_SIZES) {
      await rasterize(rsvg, macosSvgPath, size, join(MACOS_DIR, `${size}x${size}.png`))
    }

    if (iconutil) {
      const iconsetDir = join(workDir, 'icon.iconset')
      await mkdir(iconsetDir, { recursive: true })
      for (const [filename, size] of ICONSET_ENTRIES) {
        await rasterize(rsvg, macosSvgPath, size, join(iconsetDir, filename))
      }
      await run([iconutil, '-c', 'icns', iconsetDir, '-o', join(MACOS_DIR, 'icon.icns')])
    }

    // Server default branding & PWA icons (overridable via Admin > Agents conversationnels)
    await copyFile(MASTER_SVG, join(SERVER_ICONS_DIR, 'icon.svg'))
    await copyFile(windowsIco, join(SERVER_ICONS_DIR, 'favicon.ico'))
    for (const [filename, size] of SERVER_PNGS) {
      await rasterize(rsvg, MASTER_SVG, size, join(SERVER_ICONS_DIR, filename))
    }

    // Docs favicons
    await copyFile(MASTER_SVG, join(DOCS_PUBLIC_DIR, 'favicon.svg'))
    await copyFile(windowsIco, join(DOCS_PUBLIC_DIR, 'favicon.ico'))
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }

  console.log('Generated desktop, server, and docs icons from desktop/src/assets/icons/icon.svg')
}

await main()
