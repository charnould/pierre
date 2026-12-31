import { Database } from 'bun:sqlite'

import type { Context } from 'hono'

import { type ActivityModule, activityTimestamp, isValidActor } from '../../shared/activities'
import {
  DOCUMENT_STATUSES,
  DOCUMENTS_METADATA_COLUMNS,
  type DocumentStatus
} from '../../shared/documents'
import { openDatastore, readDatastore } from './datastore-db'

export type DocumentMetadata = {
  id_document: string
  module: string
  type: string
  id_dossier: string
  id_bail: string | null
  id_lot: string | null
  id_reclamation: string | null
  id_client: string | null
  id_activite: number | null
  statut: DocumentStatus
  auteur: string
  nom_fichier: string
  type_mime: string
  taille_octets: number
  sha256: string
  metadonnees: string
  date_heure: string
  modifie_le: string
}

export type StoreDocumentInput = {
  id_document?: string
  module: ActivityModule
  type: string
  id_dossier: string
  id_bail?: string | null
  id_lot?: string | null
  id_reclamation?: string | null
  id_client?: string | null
  id_activite?: number | null
  statut: DocumentStatus
  auteur: string
  nom_fichier: string
  type_mime: string
  metadonnees?: Record<string, unknown>
  date_heure?: string
  modifie_le?: string
  contenu: Uint8Array
}

export type StoredDocumentContent = {
  meta: DocumentMetadata
  bytes: Uint8Array
}

const METADATA_SELECT = DOCUMENTS_METADATA_COLUMNS.map((col) => `"${col}"`).join(', ')

function isDocumentStatus(value: string): value is DocumentStatus {
  return (DOCUMENT_STATUSES as readonly string[]).includes(value)
}

function sha256Hex(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
}

export function storeDocumentWithDb(db: Database, input: StoreDocumentInput): DocumentMetadata {
  if (!isDocumentStatus(input.statut)) {
    throw new Error(`Statut de document invalide : ${String(input.statut)}`)
  }
  if (!isValidActor(input.auteur)) {
    throw new Error(`Auteur de document invalide : ${input.auteur}`)
  }
  if (input.contenu.byteLength === 0) {
    throw new Error('Le contenu d’un document ne peut pas être vide')
  }

  const id = input.id_document?.trim() || Bun.randomUUIDv7()
  const now = activityTimestamp()
  const dateHeure = input.date_heure ?? now
  const modifieLe = input.modifie_le ?? dateHeure
  const sha256 = sha256Hex(input.contenu)
  const metadonnees = JSON.stringify(input.metadonnees ?? {})

  const row = db
    .query<DocumentMetadata, Array<string | number | Uint8Array | null>>(
      `INSERT INTO documents (
         id_document, module, type, id_dossier,
         id_bail, id_lot, id_reclamation, id_client, id_activite,
         statut, auteur, nom_fichier, type_mime,
         taille_octets, sha256, metadonnees, date_heure, modifie_le, contenu
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING ${METADATA_SELECT}`
    )
    .get(
      id,
      input.module,
      input.type.trim(),
      input.id_dossier.trim(),
      input.id_bail ?? null,
      input.id_lot ?? null,
      input.id_reclamation ?? null,
      input.id_client ?? null,
      input.id_activite ?? null,
      input.statut,
      input.auteur,
      input.nom_fichier.trim(),
      input.type_mime.trim(),
      input.contenu.byteLength,
      sha256,
      metadonnees,
      dateHeure,
      modifieLe,
      input.contenu
    )

  if (!row) throw new Error('Échec de l’enregistrement du document')
  return row
}

export function storeDocument(input: StoreDocumentInput): DocumentMetadata {
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    const meta = storeDocumentWithDb(db, input)
    db.run('COMMIT')
    return meta
  } catch (error) {
    if (db.inTransaction) db.run('ROLLBACK')
    throw error
  } finally {
    db.close()
  }
}

export function updateDocumentWithDb(
  db: Database,
  idDocument: string,
  patch: {
    statut?: DocumentStatus
    id_activite?: number | null
    metadonnees?: Record<string, unknown>
    contenu?: Uint8Array
    modifie_le?: string
  }
): DocumentMetadata | null {
  const current = db
    .query<DocumentMetadata, [string]>(
      `SELECT ${METADATA_SELECT} FROM documents WHERE id_document = ? LIMIT 1`
    )
    .get(idDocument)
  if (!current) return null

  const nextStatut = patch.statut ?? current.statut
  if (!isDocumentStatus(nextStatut)) {
    throw new Error(`Statut de document invalide : ${String(nextStatut)}`)
  }
  const nextActivityId = patch.id_activite !== undefined ? patch.id_activite : current.id_activite
  const nextMeta = patch.metadonnees ? JSON.stringify(patch.metadonnees) : current.metadonnees
  const nextMod = patch.modifie_le ?? activityTimestamp()

  if (patch.contenu) {
    if (patch.contenu.byteLength === 0) {
      throw new Error('Le contenu d’un document ne peut pas être vide')
    }
    const sha256 = sha256Hex(patch.contenu)
    return (
      db
        .query<DocumentMetadata, Array<string | number | Uint8Array | null>>(
          `UPDATE documents
           SET statut = ?, id_activite = ?, metadonnees = ?, modifie_le = ?,
               taille_octets = ?, sha256 = ?, contenu = ?
           WHERE id_document = ?
           RETURNING ${METADATA_SELECT}`
        )
        .get(
          nextStatut,
          nextActivityId,
          nextMeta,
          nextMod,
          patch.contenu.byteLength,
          sha256,
          patch.contenu,
          idDocument
        ) ?? null
    )
  }

  return (
    db
      .query<DocumentMetadata, Array<string | number | null>>(
        `UPDATE documents
         SET statut = ?, id_activite = ?, metadonnees = ?, modifie_le = ?
         WHERE id_document = ?
         RETURNING ${METADATA_SELECT}`
      )
      .get(nextStatut, nextActivityId, nextMeta, nextMod, idDocument) ?? null
  )
}

export function getDocumentBytes(
  idDocument: string,
  options: { onlyValid?: boolean } = {}
): StoredDocumentContent | null {
  const { db } = readDatastore()
  const filter = options.onlyValid ? " AND statut = 'valide'" : ''
  const row = db
    .query<DocumentMetadata & { contenu: Uint8Array }, [string]>(
      `SELECT ${METADATA_SELECT}, contenu
       FROM documents
       WHERE id_document = ?${filter}
       LIMIT 1`
    )
    .get(idDocument)
  if (!row) return null
  const { contenu, ...meta } = row
  return { meta, bytes: new Uint8Array(contenu) }
}

function safeDispositionFilename(filename: string): string {
  const ascii = filename
    .replaceAll(/["\\\r\n]/g, '_')
    .replaceAll(/[^\x20-\x7E]/g, '_')
    .trim()
  return ascii || 'document'
}

export function streamDocumentResponse(c: Context, doc: StoredDocumentContent): Response {
  const etag = `"${doc.meta.sha256}"`
  const ifNoneMatch = c.req.header('If-None-Match')
  if (ifNoneMatch && ifNoneMatch.split(',').some((tag) => tag.trim() === etag)) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        'Cache-Control': 'private, no-cache'
      }
    })
  }

  const asciiName = safeDispositionFilename(doc.meta.nom_fichier)
  const encodedName = encodeURIComponent(doc.meta.nom_fichier)
  return new Response(new Uint8Array(doc.bytes), {
    status: 200,
    headers: {
      'Content-Type': doc.meta.type_mime,
      'Content-Length': String(doc.bytes.byteLength),
      'Content-Disposition': `inline; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
      ETag: etag,
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff'
    }
  })
}
