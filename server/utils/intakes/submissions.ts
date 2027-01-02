import { intakeFieldColumnName, type IntakeRecord, intakeTableName } from '../../../shared/intakes'
import { parseMentionsJson } from '../collaborator-access'
import { openDatastore } from '../datastore-db'
import { storeDocumentWithDb } from '../documents'
import { recordTelemetry } from '../telemetry'
import { IntakesError } from './errors'
import type { IntakeFileRef, IntakeSubmittedFile, IntakeUploadFile } from './files'
import { syncIntakeKnowledgeRowInDb } from './knowledge'
import { buildSubmissionActivityValues, notifyImmediateIntakeSubmission } from './notify'
import { parseStoredIntakeConfig } from './schemas'
import { INTAKE_META_COLUMNS, type IntakeDbRow } from './store'
import { intakeBusinessColumns, quoteSqlIdent } from './table'

export type RecordSubmissionResult = {
  id: string
  duplicate: boolean
}

/**
 * Atomically records a validated submission (data + `documents` rows), syncs the knowledge source
 * revision, and emits any immediate notification inside one SQLite write transaction.
 * Re-reads the active intake row inside the transaction (matching its token) so concurrent
 * edits, revocations or closures are honored, and handles idempotency on `submissionId`.
 */
export function recordIntakeSubmission(
  intake: Pick<IntakeRecord, 'id' | 'token'>,
  input: {
    submissionId: string
    columnValues: Record<string, string | number | null>
    files: readonly IntakeUploadFile[]
  }
): RecordSubmissionResult {
  if (!intake.token) {
    throw new IntakesError('Formulaire introuvable', 'not_found')
  }

  let duplicate = false

  using db = openDatastore()
  db.transaction(() => {
    const active = db
      .query<IntakeDbRow, [string, string]>(
        `SELECT ${INTAKE_META_COLUMNS} FROM intakes
         WHERE id = ? AND token = ? AND published_at IS NOT NULL AND closed_at IS NULL
         LIMIT 1`
      )
      .get(intake.id, intake.token!)
    if (!active) {
      throw new IntakesError('Formulaire introuvable', 'not_found')
    }

    const physical = quoteSqlIdent(intakeTableName(active.table_name))
    const already = db
      .query<{ id: string }, [string]>(`SELECT id FROM ${physical} WHERE id = ? LIMIT 1`)
      .get(input.submissionId)
    if (already) {
      duplicate = true
      return
    }

    const refsByField = new Map<string, IntakeFileRef[]>()
    const fileSummaries: IntakeSubmittedFile[] = []
    for (const file of input.files) {
      const stored = storeDocumentWithDb(db, {
        module: 'collectes',
        type: file.field,
        id_dossier: active.id,
        statut: 'valide',
        auteur: 'systeme',
        nom_fichier: file.filename,
        type_mime: file.mimeType,
        metadonnees: { id_soumission: input.submissionId, champ: file.field },
        contenu: file.bytes
      })
      const list = refsByField.get(file.field) ?? []
      list.push({ id_document: stored.id_document, nom_fichier: stored.nom_fichier })
      refsByField.set(file.field, list)
      fileSummaries.push({
        id_document: stored.id_document,
        champ: file.field,
        nom_fichier: stored.nom_fichier,
        type_mime: stored.type_mime,
        taille_octets: stored.taille_octets
      })
    }

    const activeConfig = parseStoredIntakeConfig(active.payload)
    const resolvedColumnValues: Record<string, string | number | null> = {
      ...input.columnValues
    }
    for (const field of activeConfig.form.fields) {
      if (field.type !== 'file') continue
      const col = intakeFieldColumnName(field.label)
      const refs = refsByField.get(col) ?? []
      resolvedColumnValues[col] = refs.length > 0 ? JSON.stringify(refs) : null
    }
    for (const [col, refs] of refsByField) {
      resolvedColumnValues[col] = JSON.stringify(refs)
    }

    const dateCreation = new Date().toISOString()
    const businessCols = intakeBusinessColumns(activeConfig.form.fields)
    const cols = [
      'id',
      'date_creation',
      'rattachement',
      'id_client',
      'id_bail',
      'id_lot',
      ...businessCols
    ]
    const placeholders = cols.map(() => '?').join(', ')
    const params: Array<string | number | null> = [
      input.submissionId,
      dateCreation,
      null,
      null,
      null,
      null,
      ...businessCols.map((col) => resolvedColumnValues[col] ?? null)
    ]

    db.run(
      `INSERT INTO ${physical} (${cols.map(quoteSqlIdent).join(', ')}) VALUES (${placeholders})`,
      params
    )
    recordTelemetry('operation.collecte', db)

    if (active.is_published === 1) {
      syncIntakeKnowledgeRowInDb(db, active)
    }

    notifyImmediateIntakeSubmission(
      {
        id: active.id,
        name: active.name,
        owner: active.created_by,
        mentions: parseMentionsJson(active.mentions),
        config: activeConfig
      },
      {
        id: input.submissionId,
        dateCreation,
        values: buildSubmissionActivityValues(
          input.submissionId,
          activeConfig.form.fields,
          resolvedColumnValues
        ),
        files: fileSummaries
      },
      db
    )
  }).immediate()

  if (duplicate) {
    return { id: input.submissionId, duplicate: true }
  }

  return { id: input.submissionId, duplicate: false }
}
