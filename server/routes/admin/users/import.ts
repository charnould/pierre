import { z } from 'zod'

import { isValidUserLogin, loginFromEmail } from '../../../../shared/activities'
import { parseCsvStream } from '../../../../shared/csv'
import type { AuthContext } from '../../../utils/authenticate-user'
import { getUserProfiles, getUsers, importUserPasswords } from '../../../utils/handle-user'

const MAX_CSV_BYTES = 1024 * 1024
const EmailSchema = z.string().trim().toLowerCase().pipe(z.email())

type CsvUser = { email: string; password: string; profileId?: string; row: number }

export async function importUsers(c: AuthContext) {
  const form = await c.req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File) || file.size === 0 || file.size > MAX_CSV_BYTES) {
    return c.json(
      {
        error: {
          code: 'invalid_file',
          message: 'Sélectionnez un fichier CSV non vide de moins de 1 Mo.'
        }
      },
      400
    )
  }

  const rows: string[][] = []
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (bytes.includes(0)) throw new Error('Binary content')
    const firstLine =
      new TextDecoder('utf-8', { fatal: true })
        .decode(bytes.subarray(0, Math.min(bytes.byteLength, 2048)))
        .split(/\r?\n/)[0] ?? ''
    const delimiter: ',' | ';' = firstLine.includes(';') && !firstLine.includes(',') ? ';' : ','
    await parseCsvStream(
      bytes,
      (record) => {
        if (!record.blank) rows.push(record.fields)
      },
      delimiter
    )
  } catch {
    return c.json(
      {
        error: {
          code: 'invalid_csv',
          message: 'Le fichier CSV ne peut pas être lu.'
        }
      },
      400
    )
  }

  const hasHeader =
    rows.length > 0 &&
    typeof rows[0]?.[0] === 'string' &&
    rows[0][0].trim().toLowerCase() === 'email'
  const startIndex = hasHeader ? 1 : 0

  const profileByLowerName = new Map(
    (await getUserProfiles()).map((profile) => [profile.name.trim().toLowerCase(), profile.id])
  )

  const errors: Array<{ row: number; message: string }> = []
  const users: CsvUser[] = []
  const seen = new Set<string>()
  const seenLogins = new Set<string>()
  for (let index = startIndex; index < rows.length; index += 1) {
    const row = rows[index]!
    const rowNumber = index + 1
    if (!Array.isArray(row) || (row.length !== 2 && row.length !== 3)) {
      errors.push({ row: rowNumber, message: 'Deux ou trois colonnes sont attendues.' })
      continue
    }
    const email = EmailSchema.safeParse(typeof row[0] === 'string' ? row[0] : '')
    const password = typeof row[1] === 'string' ? row[1] : ''
    const profileName = row.length === 3 && typeof row[2] === 'string' ? row[2].trim() : ''
    let profileId: string | undefined
    let profileInvalid = false

    if (!email.success) errors.push({ row: rowNumber, message: 'Adresse e-mail invalide.' })
    else if (!isValidUserLogin(loginFromEmail(email.data))) {
      errors.push({
        row: rowNumber,
        message:
          'Identifiant avant @ invalide (caractères autorisés : a-z, 0-9, ., _, - ; "agent" interdit).'
      })
    }
    if (password.length < 8 || password.length > 128) {
      errors.push({
        row: rowNumber,
        message: 'Le mot de passe doit contenir entre 8 et 128 caractères.'
      })
    }
    if (profileName !== '') {
      profileId = profileByLowerName.get(profileName.toLowerCase())
      if (!profileId) {
        profileInvalid = true
        errors.push({
          row: rowNumber,
          message: `Profil introuvable : « ${profileName} ».`
        })
      }
    }
    if (
      !email.success ||
      !isValidUserLogin(loginFromEmail(email.data)) ||
      password.length < 8 ||
      password.length > 128 ||
      profileInvalid
    ) {
      continue
    }
    if (seen.has(email.data)) {
      errors.push({
        row: rowNumber,
        message: 'Adresse e-mail présente plusieurs fois.'
      })
      continue
    }
    const login = loginFromEmail(email.data)
    if (seenLogins.has(login)) {
      errors.push({
        row: rowNumber,
        message: 'Identifiant avant @ présent plusieurs fois.'
      })
      continue
    }
    seen.add(email.data)
    seenLogins.add(login)
    users.push({
      email: email.data,
      password,
      ...(profileId !== undefined ? { profileId } : {}),
      row: rowNumber
    })
  }

  if (rows.length - startIndex === 0) errors.push({ row: 1, message: 'Le fichier est vide.' })
  const actor = c.get('user')
  const ownRow = users.find(({ email }) => email === actor.email)
  if (ownRow) {
    errors.push({
      row: ownRow.row,
      message: 'Votre propre mot de passe doit être modifié depuis le formulaire.'
    })
  }
  if (users.length > 0) {
    const existingByLogin = new Map<string, string>()
    for (const existing of await getUsers()) {
      existingByLogin.set(loginFromEmail(existing.email), existing.email)
    }
    for (const candidate of users) {
      const owner = existingByLogin.get(loginFromEmail(candidate.email))
      if (owner && owner !== candidate.email) {
        errors.push({
          row: candidate.row,
          message: `L’identifiant avant @ est déjà utilisé par ${owner}.`
        })
      }
    }
  }
  if (errors.length > 0) {
    return c.json(
      {
        error: {
          code: 'invalid_csv',
          message: 'Le fichier CSV est invalide.',
          details: errors
        }
      },
      400
    )
  }

  const records = users.map(({ email, password, profileId }) => ({
    email,
    password,
    ...(profileId !== undefined ? { profileId } : {})
  }))
  const result = await importUserPasswords(records)

  return c.json({ data: result })
}
