const CHUNK_SIZE = 0x8000

export function bytesToBase64(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  for (let offset = 0; offset < view.byteLength; offset += CHUNK_SIZE) {
    binary += String.fromCharCode(...view.subarray(offset, offset + CHUNK_SIZE))
  }
  return btoa(binary)
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}
