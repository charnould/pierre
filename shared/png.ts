export const PNG_MAX_DIMENSION = 4096

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const
const PNG_VALID_COLOR_TYPES = new Set([0, 2, 3, 4, 6])
const CHUNK_IHDR = 0x49484452
const CHUNK_TRNS = 0x74524e53
const CHUNK_IDAT = 0x49444154
const CHUNK_IEND = 0x49454e44

export function pngTooLargeMessage(maxBytes: number): string {
  return `Le fichier PNG ne doit pas dépasser ${Math.round(maxBytes / 1024)} Ko.`
}

const INVALID_PNG_MESSAGE = 'Le fichier doit être un PNG valide.'

export function validateTransparentPng(
  bytes: Uint8Array,
  options: { maxBytes: number; maxDimension?: number }
): { ok: true } | { ok: false; message: string } {
  const { maxBytes, maxDimension = PNG_MAX_DIMENSION } = options
  if (bytes.byteLength === 0) {
    return { ok: false, message: 'Le fichier PNG est vide.' }
  }
  if (bytes.byteLength > maxBytes) {
    return { ok: false, message: pngTooLargeMessage(maxBytes) }
  }
  if (bytes.byteLength < 33) {
    return { ok: false, message: INVALID_PNG_MESSAGE }
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      return { ok: false, message: INVALID_PNG_MESSAGE }
    }
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ihdrLength = view.getUint32(8, false)
  const ihdrType = view.getUint32(12, false)
  if (ihdrLength !== 13 || ihdrType !== CHUNK_IHDR) {
    return { ok: false, message: INVALID_PNG_MESSAGE }
  }

  const width = view.getUint32(16, false)
  const height = view.getUint32(20, false)
  const colorType = bytes[25]
  if (
    width === 0 ||
    height === 0 ||
    colorType === undefined ||
    !PNG_VALID_COLOR_TYPES.has(colorType)
  ) {
    return { ok: false, message: INVALID_PNG_MESSAGE }
  }
  if (width > maxDimension || height > maxDimension) {
    return {
      ok: false,
      message: `Les dimensions du PNG ne doivent pas dépasser ${maxDimension} × ${maxDimension} px.`
    }
  }

  let hasTrns = false
  let hasIdat = false
  let hasIend = false
  let offset = 33
  while (offset + 12 <= bytes.byteLength) {
    const chunkLen = view.getUint32(offset, false)
    const chunkType = view.getUint32(offset + 4, false)
    const nextOffset = offset + 12 + chunkLen
    if (nextOffset > bytes.byteLength) {
      return { ok: false, message: INVALID_PNG_MESSAGE }
    }
    if (chunkType === CHUNK_TRNS && !hasIdat && chunkLen > 0) {
      hasTrns = true
    } else if (chunkType === CHUNK_IDAT) {
      hasIdat = true
    } else if (chunkType === CHUNK_IEND) {
      if (chunkLen !== 0) {
        return { ok: false, message: INVALID_PNG_MESSAGE }
      }
      hasIend = true
      break
    }
    offset = nextOffset
  }

  if (!hasIdat || !hasIend) {
    return { ok: false, message: INVALID_PNG_MESSAGE }
  }
  if (colorType === 4 || colorType === 6 || hasTrns) {
    return { ok: true }
  }

  return {
    ok: false,
    message: 'Le fichier PNG doit contenir de la transparence.'
  }
}
