import { describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { inspectZipLayout, readZip, writeZip } from './zip'

describe('zip : lecteur et écrivain natif Bun', () => {
  it('réalise un roundtrip complet (vide, UTF-8, STORE, DEFLATE, gros CSV, timestamp DOS)', () => {
    const fixedTime = new Date(2026, 10, 15, 14, 30, 12).getTime()
    const bigCsv = `id,val\n${Array.from({ length: 1000 }, (_, i) => `${i},Pierre Habitat`).join('\n')}\n`

    const bytes = writeZip([
      { name: 'vide.txt', data: '', mtimeMs: fixedTime },
      {
        name: 'éàç-utf8.txt',
        data: 'Bonjour Épinal €',
        mtimeMs: fixedTime,
        store: true
      },
      { name: 'gros.csv', data: bigCsv, mtimeMs: fixedTime }
    ])

    const archive = readZip(bytes)
    expect(archive.entries.map((e) => e.name)).toEqual(['vide.txt', 'éàç-utf8.txt', 'gros.csv'])

    expect(archive.get('vide.txt')?.text()).toBe('')
    expect(archive.get('vide.txt')?.compressionMethod).toBe(0)

    const utf8Entry = archive.get('éàç-utf8.txt')!
    expect(utf8Entry.compressionMethod).toBe(0)
    expect(utf8Entry.text()).toBe('Bonjour Épinal €')
    expect(utf8Entry.mtimeMs).toBe(fixedTime)

    const bigEntry = archive.get('gros.csv')!
    expect(bigEntry.compressionMethod).toBe(8)
    expect(bigEntry.compressedSize).toBeLessThan(bigEntry.uncompressedSize)
    expect(bigEntry.text()).toBe(bigCsv)
  })

  it('détecte les archives tronquées ou corrompues (CRC-32 invalide)', () => {
    expect(() => readZip(new Uint8Array(10))).toThrow(/tronquée/)
    expect(() => readZip(new Uint8Array(64))).toThrow(/EOCD/)

    const valid = writeZip([{ name: 'a.txt', data: 'hello world', store: true }])
    const corrupted = new Uint8Array(valid)
    // Altère le 1er octet du contenu stocké juste après le local header (30 + 5 = 35)
    corrupted[35] = corrupted[35]! ^ 0xff
    const archive = readZip(corrupted)
    expect(() => archive.get('a.txt')!.bytes()).toThrow(/CRC-32/)
  })

  it('inspecte la mise en page (filtre __MACOSX / .DS_Store et détecte le dossier racine unique)', () => {
    const flat = readZip(
      writeZip([
        { name: 'core.meta.json', data: '{}' },
        { name: 'core.patrimoine.csv', data: 'id_lot\n' },
        { name: '.DS_Store', data: 'junk' },
        { name: '__MACOSX/._core.meta.json', data: 'junk' }
      ])
    )
    const flatLayout = inspectZipLayout(flat)
    expect(flatLayout.wrapper).toBeNull()
    expect(flatLayout.entries.map((e) => e.normalized)).toEqual([
      'core.meta.json',
      'core.patrimoine.csv'
    ])

    const wrapped = readZip(
      writeZip([
        { name: 'export_2026/core.meta.json', data: '{}' },
        { name: 'export_2026/sub/core.baux.csv', data: 'id_bail\n' },
        { name: 'export_2026/.DS_Store', data: 'junk' }
      ])
    )
    const wrappedLayout = inspectZipLayout(wrapped)
    expect(wrappedLayout.wrapper).toBe('export_2026')
    expect(wrappedLayout.entries.map((e) => e.normalized)).toEqual([
      'core.meta.json',
      'sub/core.baux.csv'
    ])
  })

  it('produit une archive interopérable validée par unzip -t (si installé)', async () => {
    const unzipBin = Bun.which('unzip')
    if (!unzipBin) return
    const dir = await mkdtemp(join(tmpdir(), 'otto-zip-interop-'))
    try {
      const zipPath = join(dir, 'test.zip')
      await Bun.write(
        zipPath,
        writeZip([
          { name: 'core.meta.json', data: '{"ok":true}\n' },
          {
            name: 'core.patrimoine.csv',
            data: 'id_lot,nom\n1,"Dijon, Côte-d’Or"\n'.repeat(50)
          }
        ])
      )
      const proc = Bun.spawn([unzipBin, '-t', zipPath], {
        stdout: 'pipe',
        stderr: 'pipe'
      })
      expect(await proc.exited).toBe(0)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
