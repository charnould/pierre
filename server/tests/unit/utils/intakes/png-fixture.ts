export function makeTestPng(
  colorType: number,
  extraChunks: Array<{ type: string; data: Uint8Array }> = [],
  dimensions: { width?: number; height?: number } = {}
): Uint8Array {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length)
    new DataView(out.buffer).setUint32(0, data.length, false)
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i)
    out.set(data, 8)
    return out
  }
  const ihdr = new Uint8Array(13)
  const view = new DataView(ihdr.buffer)
  view.setUint32(0, dimensions.width ?? 1, false)
  view.setUint32(4, dimensions.height ?? 1, false)
  ihdr[8] = 8
  ihdr[9] = colorType
  const parts = [
    signature,
    chunk('IHDR', ihdr),
    ...extraChunks.map((entry) => chunk(entry.type, entry.data)),
    chunk('IDAT', new Uint8Array([0x00])),
    chunk('IEND', new Uint8Array(0))
  ]
  const merged = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    merged.set(part, offset)
    offset += part.length
  }
  return merged
}
