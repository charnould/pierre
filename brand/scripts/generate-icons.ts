import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  BRAND_SPRITES,
  PIERRE_SPRITE,
  renderSpriteSvg,
  validateSprite
} from '../../shared/sprites.ts'

const BRAND_DIR = join(import.meta.dir, '..')
const REPO_ROOT = join(BRAND_DIR, '..')
const ICONS_DIR = join(REPO_ROOT, 'desktop', 'src', 'assets', 'icons')
const MACOS_DIR = join(ICONS_DIR, 'macos')
const WINDOWS_DIR = join(ICONS_DIR, 'windows')
const LINUX_DIR = join(ICONS_DIR, 'linux', 'icons')
const SERVER_ICONS_DIR = join(REPO_ROOT, 'server', 'assets', 'icons')
const DOCS_PUBLIC_DIR = join(REPO_ROOT, 'docs', 'public')
const DOCS_BRAND_DIR = join(DOCS_PUBLIC_DIR, 'brand')

const MACOS_SIZES = [16, 32, 64, 128, 256, 512, 1024] as const
const WINDOWS_SIZES = [16, 32, 48, 64, 128, 256] as const
const LINUX_SIZES = [16, 32, 48, 64, 128, 256, 512] as const

const LIMESTONE_TILE_FILL = '#f8f1e5'
const LIMESTONE_TILE_BORDER = '#e2d7c3'
const MACOS_SQUIRCLE_PATH =
  'M335 100h354c170.5 0 235 64.5 235 235v354c0 170.5-64.5 235-235 235H335c-170.5 0-235-64.5-235-235V335c0-170.5 64.5-235 235-235z'
const MACOS_SQUIRCLE_INSET_PATH =
  'M335 103h354c168.5 0 232 63.5 232 232v354c0 168.5-63.5 232-232 232H335c-168.5 0-232-63.5-232-232V335c0-168.5 63.5-232 232-232z'

const SERVER_TRANSPARENT_PNGS: ReadonlyArray<readonly [string, number]> = [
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

function nestMasterSvg(masterSvg: string, x: number, y: number, size: number): string {
  return masterSvg.replace(
    /<svg\b[^>]*>/,
    `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" shape-rendering="crispEdges">`
  )
}

function buildMacosCanvasSvg(masterSvg: string): string {
  // Apple HIG macOS icon grid: 824x824 limestone squircle centered on a 1024x1024
  // transparent canvas with a subtle Dock drop shadow (avoids macOS 26 Tahoe squircle jail).
  // 640x640 = 16 * 40px exact integer pixel blocks.
  const nestedSvg = nestMasterSvg(masterSvg, 192, 192, 640)

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" fill="none">
  <defs>
    <filter id="macos-dock-shadow" filterUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
      <feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000000" flood-opacity="0.28" />
    </filter>
    <clipPath id="macos-squircle">
      <path d="${MACOS_SQUIRCLE_PATH}" />
    </clipPath>
  </defs>
  <g filter="url(#macos-dock-shadow)">
    <g clip-path="url(#macos-squircle)">
      <rect x="100" y="100" width="824" height="824" fill="${LIMESTONE_TILE_FILL}" />
      ${nestedSvg}
    </g>
    <path d="${MACOS_SQUIRCLE_INSET_PATH}" stroke="${LIMESTONE_TILE_BORDER}" stroke-width="6" />
  </g>
</svg>
`
}

function buildTouchIconSvg(masterSvg: string): string {
  // iOS / Safari apple-touch-icon fills transparency with black and applies its own mask,
  // so render directly at 180x180 on a full-bleed limestone square:
  // 144x144 = 16 * 9px exact integer pixel blocks with 18px (10%) padding on all sides.
  const nestedSvg = nestMasterSvg(masterSvg, 18, 18, 144)

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="180" height="180" fill="none">
  <rect width="180" height="180" fill="${LIMESTONE_TILE_FILL}" />
  ${nestedSvg}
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
  const checkOnly = Bun.argv.includes('--check')
  const renderedSvgs = new Map<string, string>()

  for (const [name, sprite] of Object.entries(BRAND_SPRITES)) {
    validateSprite(name, sprite)
    renderedSvgs.set(name, renderSpriteSvg(sprite))
  }

  const masterSvg = renderSpriteSvg(PIERRE_SPRITE)
  const expectedSvgOutputs: Array<[string, string]> = [
    [join(ICONS_DIR, 'icon.svg'), masterSvg],
    [join(SERVER_ICONS_DIR, 'icon.svg'), masterSvg],
    [join(DOCS_PUBLIC_DIR, 'favicon.svg'), masterSvg],
    ...[...renderedSvgs.entries()].map(([name, svg]): [string, string] => [
      join(DOCS_BRAND_DIR, `${name}.svg`),
      svg
    ])
  ]

  if (checkOnly) {
    for (const [outPath, expected] of expectedSvgOutputs) {
      const file = Bun.file(outPath)
      const current = (await file.exists()) ? await file.text() : ''
      if (current !== expected) {
        throw new Error(`${outPath} is out of date; run "bun run --cwd brand icons"`)
      }
    }
    console.log(
      `Validated ${renderedSvgs.size} sprites in shared/sprites.ts + ${expectedSvgOutputs.length} emitted SVGs`
    )
    return
  }

  const rsvg = requireBinary('rsvg-convert')
  const magick = requireBinary('magick')
  const iconutil = process.platform === 'darwin' ? requireBinary('iconutil') : null

  await Promise.all([
    mkdir(MACOS_DIR, { recursive: true }),
    mkdir(WINDOWS_DIR, { recursive: true }),
    mkdir(LINUX_DIR, { recursive: true }),
    mkdir(SERVER_ICONS_DIR, { recursive: true }),
    mkdir(DOCS_PUBLIC_DIR, { recursive: true }),
    mkdir(DOCS_BRAND_DIR, { recursive: true })
  ])

  await Promise.all(expectedSvgOutputs.map(([outPath, svg]) => Bun.write(outPath, svg)))

  const workDir = await mkdtemp(join(tmpdir(), 'pierre-icons-'))
  try {
    const masterSvgPath = join(ICONS_DIR, 'icon.svg')
    const macosSvgPath = join(workDir, 'icon-macos.svg')
    const touchSvgPath = join(workDir, 'icon-touch.svg')
    await Promise.all([
      Bun.write(macosSvgPath, buildMacosCanvasSvg(masterSvg)),
      Bun.write(touchSvgPath, buildTouchIconSvg(masterSvg))
    ])

    // Desktop root 1024x1024 transparent PNG
    await rasterize(rsvg, masterSvgPath, 1024, join(ICONS_DIR, 'icon.png'))

    // Windows transparent PNGs + multi-resolution .ico
    const winPngs: string[] = []
    for (const size of WINDOWS_SIZES) {
      const out = join(WINDOWS_DIR, `${size}x${size}.png`)
      await rasterize(rsvg, masterSvgPath, size, out)
      winPngs.push(out)
    }
    const windowsIco = join(WINDOWS_DIR, 'icon.ico')
    await run([magick, ...winPngs, windowsIco])

    // Linux transparent PNGs
    for (const size of LINUX_SIZES) {
      await rasterize(rsvg, masterSvgPath, size, join(LINUX_DIR, `${size}x${size}.png`))
    }

    // macOS HIG-padded limestone squircle PNGs + .icns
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
    await copyFile(windowsIco, join(SERVER_ICONS_DIR, 'favicon.ico'))
    await rasterize(rsvg, touchSvgPath, 180, join(SERVER_ICONS_DIR, 'apple-touch-icon.png'))
    for (const [filename, size] of SERVER_TRANSPARENT_PNGS) {
      await rasterize(rsvg, masterSvgPath, size, join(SERVER_ICONS_DIR, filename))
    }

    // Docs favicons & canonical brand kit (512x512 transparent PNG)
    await copyFile(windowsIco, join(DOCS_PUBLIC_DIR, 'favicon.ico'))
    for (const name of renderedSvgs.keys()) {
      await rasterize(
        rsvg,
        join(DOCS_BRAND_DIR, `${name}.svg`),
        512,
        join(DOCS_BRAND_DIR, `${name}.png`)
      )
    }
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }

  console.log('Generated desktop, server, and docs icons from shared/sprites.ts')
}

await main()
