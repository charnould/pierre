// Lecteur et écrivain ZIP natif zéro-dépendance sur les primitives C/Zig de Bun
// (`Bun.deflateSync`, `Bun.inflateSync`, `Bun.hash.crc32`). Décompression paresseuse à la demande.

const SIG_LOCAL = 0x04034b50
const SIG_CENTRAL = 0x02014b50
const SIG_EOCD = 0x06054b50
const SIG_ZIP64_LOCATOR = 0x07064b50
const SIG_ZIP64_EOCD = 0x06064b50
const METHOD_STORE = 0
const METHOD_DEFLATE = 8
const FLAG_UTF8 = 0x0800
const MAX_UNCOMPRESSED_ENTRY_BYTES = 512 * 1024 * 1024

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder('utf-8', { fatal: true })

export type ZipWriteEntry = {
  name: string
  data: string | Uint8Array
  mtimeMs?: number
  store?: boolean
}

export type ZipEntry = {
  readonly name: string
  readonly dir: boolean
  readonly compressionMethod: number
  readonly compressedSize: number
  readonly uncompressedSize: number
  readonly crc32: number
  readonly mtimeMs: number
  bytes: () => Uint8Array<ArrayBuffer>
  text: () => string
}

export type ZipArchive = {
  readonly entries: readonly ZipEntry[]
  get: (name: string) => ZipEntry | undefined
}

type ZipLayoutEntry = {
  readonly entry: ZipEntry
  readonly path: string
  readonly normalized: string
}

export type ZipLayout = {
  readonly wrapper: string | null
  readonly entries: readonly ZipLayoutEntry[]
}

const encodeDosDateTime = (mtimeMs: number): [dosTime: number, dosDate: number] => {
  const d = new Date(mtimeMs)
  const year = Math.min(2107, Math.max(1980, d.getFullYear()))
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
  const dosDate = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  return [dosTime, dosDate]
}

const decodeDosDateTime = (dosTime: number, dosDate: number): number => {
  if (dosDate === 0 && dosTime === 0) return 0
  const year = ((dosDate >>> 9) & 0x7f) + 1980
  const month = ((dosDate >>> 5) & 0x0f) - 1
  const day = dosDate & 0x1f
  const hours = (dosTime >>> 11) & 0x1f
  const minutes = (dosTime >>> 5) & 0x3f
  const seconds = (dosTime & 0x1f) * 2
  if (month < 0 || month > 11 || day < 1 || day > 31) return 0
  return new Date(year, month, day, hours, minutes, seconds).getTime()
}

/** Construit une archive ZIP standard (UTF-8, DEFLATE natif ou STORE) en un seul buffer contigu. */
export const writeZip = (input: Iterable<ZipWriteEntry>): Uint8Array<ArrayBuffer> => {
  const nowMs = Date.now()
  const prepared: Array<{
    nameBytes: Uint8Array
    payload: Uint8Array
    method: number
    crc: number
    uncompressedSize: number
    dosTime: number
    dosDate: number
    localOffset: number
  }> = []

  let localTotal = 0
  let centralTotal = 0

  for (const item of input) {
    const nameBytes = textEncoder.encode(item.name)
    const raw = typeof item.data === 'string' ? textEncoder.encode(item.data) : item.data
    const crc = Bun.hash.crc32(raw) >>> 0
    const uncompressedSize = raw.byteLength

    let method = METHOD_STORE
    let payload: Uint8Array = raw
    if (!item.store && uncompressedSize > 0) {
      const deflated = Bun.deflateSync(raw as Uint8Array<ArrayBuffer>)
      if (deflated.byteLength < uncompressedSize) {
        method = METHOD_DEFLATE
        payload = deflated
      }
    }

    const [dosTime, dosDate] = encodeDosDateTime(item.mtimeMs ?? nowMs)
    prepared.push({
      nameBytes,
      payload,
      method,
      crc,
      uncompressedSize,
      dosTime,
      dosDate,
      localOffset: localTotal
    })

    localTotal += 30 + nameBytes.byteLength + payload.byteLength
    centralTotal += 46 + nameBytes.byteLength
  }

  if (prepared.length > 0xffff) {
    throw new Error(`Archive ZIP trop volumineuse (${prepared.length} entrées > 65535).`)
  }
  if (
    localTotal > 0xffffffff ||
    centralTotal > 0xffffffff ||
    localTotal + centralTotal + 22 > 0xffffffff
  ) {
    throw new Error('Archive ZIP dépasse la limite 4 Gio du format ZIP classique.')
  }

  const out = new Uint8Array(localTotal + centralTotal + 22)
  const view = new DataView(out.buffer)
  let offset = 0

  for (const item of prepared) {
    view.setUint32(offset, SIG_LOCAL, true)
    view.setUint16(offset + 4, 20, true) // version needed: 2.0
    view.setUint16(offset + 6, FLAG_UTF8, true)
    view.setUint16(offset + 8, item.method, true)
    view.setUint16(offset + 10, item.dosTime, true)
    view.setUint16(offset + 12, item.dosDate, true)
    view.setUint32(offset + 14, item.crc, true)
    view.setUint32(offset + 18, item.payload.byteLength, true)
    view.setUint32(offset + 22, item.uncompressedSize, true)
    view.setUint16(offset + 26, item.nameBytes.byteLength, true)
    view.setUint16(offset + 28, 0, true) // extra length
    offset += 30
    out.set(item.nameBytes, offset)
    offset += item.nameBytes.byteLength
    out.set(item.payload, offset)
    offset += item.payload.byteLength
  }

  const centralStart = offset
  for (const item of prepared) {
    view.setUint32(offset, SIG_CENTRAL, true)
    view.setUint16(offset + 4, 20, true) // version made by
    view.setUint16(offset + 6, 20, true) // version needed
    view.setUint16(offset + 8, FLAG_UTF8, true)
    view.setUint16(offset + 10, item.method, true)
    view.setUint16(offset + 12, item.dosTime, true)
    view.setUint16(offset + 14, item.dosDate, true)
    view.setUint32(offset + 16, item.crc, true)
    view.setUint32(offset + 20, item.payload.byteLength, true)
    view.setUint32(offset + 24, item.uncompressedSize, true)
    view.setUint16(offset + 28, item.nameBytes.byteLength, true)
    view.setUint16(offset + 30, 0, true) // extra length
    view.setUint16(offset + 32, 0, true) // comment length
    view.setUint16(offset + 34, 0, true) // disk number
    view.setUint16(offset + 36, 0, true) // internal attrs
    view.setUint32(offset + 38, 0, true) // external attrs
    view.setUint32(offset + 42, item.localOffset, true)
    offset += 46
    out.set(item.nameBytes, offset)
    offset += item.nameBytes.byteLength
  }

  // End of Central Directory (EOCD)
  view.setUint32(offset, SIG_EOCD, true)
  view.setUint16(offset + 4, 0, true)
  view.setUint16(offset + 6, 0, true)
  view.setUint16(offset + 8, prepared.length, true)
  view.setUint16(offset + 10, prepared.length, true)
  view.setUint32(offset + 12, centralTotal, true)
  view.setUint32(offset + 16, centralStart, true)
  view.setUint16(offset + 20, 0, true)

  return out
}

const findEocd = (bytes: Uint8Array, view: DataView): number => {
  const minOffset = Math.max(0, bytes.byteLength - 65557)
  for (let i = bytes.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === SIG_EOCD) {
      const commentLen = view.getUint16(i + 20, true)
      if (i + 22 + commentLen === bytes.byteLength) return i
    }
  }
  return -1
}

const readUint64Safe = (view: DataView, offset: number): number => {
  const lo = view.getUint32(offset, true)
  const hi = view.getUint32(offset + 4, true)
  return hi * 4_294_967_296 + lo
}

const parseZip64Extra = (
  view: DataView,
  extraStart: number,
  extraLen: number,
  uncompressedSize: number,
  compressedSize: number,
  localHeaderOffset: number
): [uncompressedSize: number, compressedSize: number, localHeaderOffset: number] => {
  let pos = extraStart
  const end = extraStart + extraLen
  while (pos + 4 <= end) {
    const headerId = view.getUint16(pos, true)
    const dataSize = view.getUint16(pos + 2, true)
    pos += 4
    if (pos + dataSize > end) break
    if (headerId === 0x0001) {
      let cur = pos
      if (uncompressedSize === 0xffffffff && cur + 8 <= pos + dataSize) {
        uncompressedSize = readUint64Safe(view, cur)
        cur += 8
      }
      if (compressedSize === 0xffffffff && cur + 8 <= pos + dataSize) {
        compressedSize = readUint64Safe(view, cur)
        cur += 8
      }
      if (localHeaderOffset === 0xffffffff && cur + 8 <= pos + dataSize) {
        localHeaderOffset = readUint64Safe(view, cur)
      }
      break
    }
    pos += dataSize
  }
  return [uncompressedSize, compressedSize, localHeaderOffset]
}

const decodeEntryName = (slice: Uint8Array, utf8: boolean): string => {
  if (utf8) {
    try {
      return textDecoder.decode(slice)
    } catch {
      // Fallback CP437/Latin-1 si un outil tiers marque UTF-8 abusivement
    }
  }
  let out = ''
  for (let i = 0; i < slice.byteLength; i++) out += String.fromCharCode(slice[i]!)
  return out
}

/** Ouvre une archive ZIP en mémoire sans décompresser les entrées tant qu’elles ne sont pas lues. */
export const readZip = (bytes: Uint8Array): ZipArchive => {
  if (bytes.byteLength < 22) throw new Error('Archive ZIP tronquée ou invalide.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const eocdOffset = findEocd(bytes, view)
  if (eocdOffset === -1) throw new Error('En-tête central ZIP (EOCD) introuvable.')

  let entryCount = view.getUint16(eocdOffset + 10, true)
  let cdSize = view.getUint32(eocdOffset + 12, true)
  let cdOffset = view.getUint32(eocdOffset + 16, true)

  if (
    (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) &&
    eocdOffset >= 20 &&
    view.getUint32(eocdOffset - 20, true) === SIG_ZIP64_LOCATOR
  ) {
    const zip64EocdOffset = readUint64Safe(view, eocdOffset - 12)
    if (
      zip64EocdOffset + 56 > bytes.byteLength ||
      view.getUint32(zip64EocdOffset, true) !== SIG_ZIP64_EOCD
    ) {
      throw new Error('En-tête ZIP64 invalide.')
    }
    entryCount = readUint64Safe(view, zip64EocdOffset + 32)
    cdSize = readUint64Safe(view, zip64EocdOffset + 40)
    cdOffset = readUint64Safe(view, zip64EocdOffset + 48)
  }

  if (cdOffset + cdSize > bytes.byteLength) {
    throw new Error('Répertoire central ZIP hors limites.')
  }

  const entries: ZipEntry[] = []
  const byName = new Map<string, ZipEntry>()
  let pos = cdOffset

  for (let i = 0; i < entryCount; i++) {
    if (pos + 46 > bytes.byteLength || view.getUint32(pos, true) !== SIG_CENTRAL) {
      throw new Error('Entrée du répertoire central ZIP corrompue.')
    }

    const flags = view.getUint16(pos + 8, true)
    const compressionMethod = view.getUint16(pos + 10, true)
    const dosTime = view.getUint16(pos + 12, true)
    const dosDate = view.getUint16(pos + 14, true)
    const crc32 = view.getUint32(pos + 16, true)
    let compressedSize = view.getUint32(pos + 20, true)
    let uncompressedSize = view.getUint32(pos + 24, true)
    const nameLen = view.getUint16(pos + 28, true)
    const extraLen = view.getUint16(pos + 30, true)
    const commentLen = view.getUint16(pos + 32, true)
    let localHeaderOffset = view.getUint32(pos + 42, true)

    const nameStart = pos + 46
    const extraStart = nameStart + nameLen
    const nextPos = extraStart + extraLen + commentLen
    if (nextPos > bytes.byteLength) {
      throw new Error('Entrée ZIP tronquée dans le répertoire central.')
    }

    const name = decodeEntryName(bytes.subarray(nameStart, extraStart), (flags & FLAG_UTF8) !== 0)
    if (
      uncompressedSize === 0xffffffff ||
      compressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      ;[uncompressedSize, compressedSize, localHeaderOffset] = parseZip64Extra(
        view,
        extraStart,
        extraLen,
        uncompressedSize,
        compressedSize,
        localHeaderOffset
      )
    }

    const dir = name.endsWith('/')
    const mtimeMs = decodeDosDateTime(dosTime, dosDate)
    const capturedCompSize = compressedSize
    const capturedUncompSize = uncompressedSize
    const capturedOffset = localHeaderOffset

    const readEntryBytes = (): Uint8Array<ArrayBuffer> => {
      if (capturedOffset + 30 > bytes.byteLength) {
        throw new Error(`En-tête local ZIP tronqué pour « ${name} ».`)
      }
      if (view.getUint32(capturedOffset, true) !== SIG_LOCAL) {
        throw new Error(`Signature locale ZIP invalide pour « ${name} ».`)
      }
      const localNameLen = view.getUint16(capturedOffset + 26, true)
      const localExtraLen = view.getUint16(capturedOffset + 28, true)
      const dataStart = capturedOffset + 30 + localNameLen + localExtraLen
      const dataEnd = dataStart + capturedCompSize
      if (dataEnd > bytes.byteLength) {
        throw new Error(`Données ZIP tronquées pour « ${name} ».`)
      }
      const compressed = bytes.subarray(dataStart, dataEnd)

      let raw: Uint8Array<ArrayBuffer>
      if (capturedUncompSize > MAX_UNCOMPRESSED_ENTRY_BYTES) {
        throw new Error(`Entrée ZIP trop volumineuse pour « ${name} ».`)
      }
      if (compressionMethod === METHOD_STORE) {
        raw = new Uint8Array(compressed.byteLength)
        raw.set(compressed)
      } else if (compressionMethod === METHOD_DEFLATE) {
        raw = Bun.inflateSync(compressed as Uint8Array<ArrayBuffer>)
        if (raw.byteLength > MAX_UNCOMPRESSED_ENTRY_BYTES) {
          throw new Error(`Entrée ZIP décompressée trop volumineuse pour « ${name} ».`)
        }
      } else {
        throw new Error(
          `Méthode de compression ZIP non prise en charge (${compressionMethod}) pour « ${name} ».`
        )
      }

      if (raw.byteLength !== capturedUncompSize) {
        throw new Error(`Taille décompressée incohérente pour « ${name} ».`)
      }
      const actualCrc = Bun.hash.crc32(raw) >>> 0
      if (actualCrc !== crc32) {
        throw new Error(`Somme de contrôle CRC-32 invalide pour « ${name} ».`)
      }
      return raw
    }

    const entry: ZipEntry = {
      name,
      dir,
      compressionMethod,
      compressedSize: capturedCompSize,
      uncompressedSize: capturedUncompSize,
      crc32,
      mtimeMs,
      bytes: readEntryBytes,
      text: () => textDecoder.decode(readEntryBytes())
    }
    entries.push(entry)
    byName.set(name, entry)
    pos = nextPos
  }

  return {
    entries,
    get: (name) => byName.get(name)
  }
}

/**
 * Filtre les artefacts macOS (`__MACOSX`, `.DS_Store`), détecte un éventuel dossier racine unique
 * enveloppant tous les fichiers et renvoie les chemins normalisés.
 */
export const inspectZipLayout = (archive: ZipArchive): ZipLayout => {
  const filtered: Array<{ entry: ZipEntry; path: string }> = []
  for (const entry of archive.entries) {
    if (entry.dir) continue
    const path = entry.name.replace(/^\/+/u, '')
    if (!path) continue
    if (path === '__MACOSX' || path.startsWith('__MACOSX/')) continue
    const slash = path.lastIndexOf('/')
    const leaf = slash === -1 ? path : path.slice(slash + 1)
    if (!leaf || leaf === '.DS_Store') continue
    filtered.push({ entry, path })
  }

  let wrapper: string | null = null
  if (filtered.length > 0) {
    let firstFolder: string | null = null
    let allInSameFolder = true
    for (const { path } of filtered) {
      const slash = path.indexOf('/')
      if (slash === -1) {
        allInSameFolder = false
        break
      }
      const folder = path.slice(0, slash)
      if (firstFolder === null) firstFolder = folder
      else if (folder !== firstFolder) {
        allInSameFolder = false
        break
      }
    }
    if (allInSameFolder && firstFolder) wrapper = firstFolder
  }

  const prefixLen = wrapper !== null ? wrapper.length + 1 : 0
  return {
    wrapper,
    entries: filtered.map(({ entry, path }) => ({
      entry,
      path,
      normalized: prefixLen > 0 ? path.slice(prefixLen) : path
    }))
  }
}
