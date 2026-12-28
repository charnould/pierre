const encoder = new TextEncoder()
const decoder = new TextDecoder()

const KEY_LINE_RE = /^(k[1-9]\d*):([A-Za-z0-9_-]{86})$/
const KID_RE = /^k[1-9]\d*$/
const MASTER_KEY_BYTES = 64
const AES_GCM_IV_BYTES = 12

export type MasterKeyEntry = {
  kid: string
  raw: Uint8Array
}

export function randomToken(bytes = 32): string {
  return crypto.getRandomValues(new Uint8Array(bytes)).toBase64({
    alphabet: 'base64url',
    omitPadding: true
  })
}

export function sha512(input: string | Uint8Array): Uint8Array {
  return new Bun.CryptoHasher('sha512').update(input).digest()
}

export function sha512Hex(input: string | Uint8Array): string {
  return new Bun.CryptoHasher('sha512').update(input).digest('hex')
}

export async function fileSha256(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher('sha256')
  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk)
  return hasher.digest('hex')
}

export function hmacSha512(key: Uint8Array, data: string | Uint8Array): Uint8Array {
  return new Bun.CryptoHasher('sha512', key).update(data).digest()
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.byteLength === b.byteLength && crypto.timingSafeEqual(a, b)
}

export function constantTimeStringEqual(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha512(a), sha512(b))
}

export function generateMasterKeyEntry(kid = 'k1'): MasterKeyEntry {
  if (!KID_RE.test(kid)) throw new Error(`Identifiant de clé invalide : ${kid}`)
  return { kid, raw: crypto.getRandomValues(new Uint8Array(MASTER_KEY_BYTES)) }
}

export function nextKeyId(entries: readonly MasterKeyEntry[]): string {
  let max = 0
  for (const entry of entries) {
    const num = Number(entry.kid.slice(1))
    if (Number.isSafeInteger(num) && num > max) max = num
  }
  return `k${max + 1}`
}

export function formatMasterKeyFile(entries: readonly MasterKeyEntry[]): string {
  if (entries.length === 0) throw new Error('Le trousseau pierre.key ne peut pas être vide.')
  const seen = new Set<string>()
  const lines: string[] = []
  for (const entry of entries) {
    if (!KID_RE.test(entry.kid)) throw new Error(`Identifiant de clé invalide : ${entry.kid}`)
    if (seen.has(entry.kid)) throw new Error(`Identifiant de clé dupliqué : ${entry.kid}`)
    if (entry.raw.byteLength !== MASTER_KEY_BYTES) {
      throw new Error(`La clé « ${entry.kid} » doit faire exactement 64 octets.`)
    }
    seen.add(entry.kid)
    lines.push(`${entry.kid}:${entry.raw.toBase64({ alphabet: 'base64url', omitPadding: true })}`)
  }
  return `${lines.join('\n')}\n`
}

export function parseMasterKeyFile(input: Uint8Array | string): MasterKeyEntry[] {
  const text = typeof input === 'string' ? input : decoder.decode(input)
  const trimmed = text.replace(/\r?\n$/, '')
  if (!trimmed) throw new Error('Fichier pierre.key vide.')
  const seen = new Set<string>()
  const entries: MasterKeyEntry[] = []
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const match = KEY_LINE_RE.exec(rawLine)
    if (!match) throw new Error('Format pierre.key invalide.')
    const kid = match[1]
    const encoded = match[2]
    if (!kid || !encoded) throw new Error('Format pierre.key invalide.')
    if (seen.has(kid)) throw new Error(`Identifiant de clé dupliqué dans pierre.key : ${kid}`)
    const raw = Uint8Array.fromBase64(encoded, { alphabet: 'base64url' })
    if (raw.byteLength !== MASTER_KEY_BYTES) throw new Error('Format pierre.key invalide.')
    seen.add(kid)
    entries.push({ kid, raw })
  }
  return entries
}

async function importHkdfBase(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw as Uint8Array<ArrayBuffer>, 'HKDF', false, [
    'deriveKey',
    'deriveBits'
  ])
}

function hkdfParams(kid: string, domain: string) {
  return {
    name: 'HKDF' as const,
    hash: 'SHA-512' as const,
    salt: encoder.encode(`pierre-master-v2:${kid}`),
    info: encoder.encode(domain)
  }
}

export async function deriveAesGcmKey(
  raw: Uint8Array,
  kid: string,
  domain: string
): Promise<CryptoKey> {
  const base = await importHkdfBase(raw)
  return crypto.subtle.deriveKey(
    hkdfParams(kid, domain),
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

export async function deriveHmacKey(
  raw: Uint8Array,
  kid: string,
  domain: string
): Promise<Uint8Array> {
  const base = await importHkdfBase(raw)
  const bits = await crypto.subtle.deriveBits(hkdfParams(kid, domain), base, 512)
  return new Uint8Array(bits)
}

export async function sealAesGcm(
  key: CryptoKey,
  kid: string,
  plaintext: string,
  aadPrefix: string
): Promise<string> {
  if (!KID_RE.test(kid)) throw new Error(`Identifiant de clé invalide : ${kid}`)
  const iv = crypto.getRandomValues(new Uint8Array(AES_GCM_IV_BYTES))
  const encrypted = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: encoder.encode(`${aadPrefix}:${kid}`)
    },
    key,
    encoder.encode(plaintext)
  )
  return `v2.${kid}.${iv.toBase64()}.${new Uint8Array(encrypted).toBase64()}`
}

export async function openAesGcm(
  keysByKid: ReadonlyMap<string, CryptoKey>,
  payload: string,
  aadPrefix: string
): Promise<string> {
  const parts = payload.trim().split('.')
  const [version, kid, ivB64, ctB64] = parts
  if (parts.length !== 4 || version !== 'v2' || !kid || !KID_RE.test(kid) || !ivB64 || !ctB64) {
    throw new Error('Bloc chiffré invalide.')
  }
  const key = keysByKid.get(kid)
  if (!key) {
    throw new Error(`Clé maître « ${kid} » absente de pierre.key.`)
  }
  const iv = Uint8Array.fromBase64(ivB64)
  if (iv.byteLength !== AES_GCM_IV_BYTES) throw new Error('Bloc chiffré invalide.')
  const ciphertext = Uint8Array.fromBase64(ctB64)
  const clear = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: encoder.encode(`${aadPrefix}:${kid}`)
    },
    key,
    ciphertext
  )
  return decoder.decode(clear)
}
