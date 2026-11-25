import { bytesToBase64 } from '@/shared/lib/base64'

export function bytesToDataUri(bytes: ArrayBuffer | Uint8Array, mime: string): string {
  return `data:${mime};base64,${bytesToBase64(bytes)}`
}
