import type { KnowledgeVisibility } from '@pierre/shared/access'
import { intakeTableNameFromOriginalName } from '@pierre/shared/intakes'
import {
  type KnowledgeSource,
  normalizeKnowledgeName,
  type SpreadsheetValidationResult,
  validateSpreadsheetHeaders,
  type WorkbookInspectSheet
} from '@pierre/shared/knowledge'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'

import { serverApi } from '@/shared/api'
import { SelectField } from '@/shared/components/form-fields'
import type { SelectOption } from '@/shared/components/select-items'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet
} from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Spinner } from '@/shared/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/shared/components/ui/table'
import { ipcErrorMessage, isIpcData } from '@/shared/lib/ipc-error'

import { AdminFormDialog } from './admin-document-layout'

export type SheetDraft = { headerRow: number; title: string }
export type SheetDraftCheck =
  | {
      kind: 'ok'
      validation: Extract<SpreadsheetValidationResult, { ok: true }>
    }
  | { kind: 'error'; message: string; needsMoreRows?: boolean }

export function officialEncyclopediaTitle(
  s: Pick<KnowledgeSource, 'fileType' | 'originalName' | 'sheetName'>
) {
  return s.fileType === 'xlsx'
    ? (s.sheetName ?? s.originalName.replace(/\.[^.]+$/, ''))
    : s.originalName.replace(/\.[^.]+$/, '')
}

export function encyclopediaTitleForSave(
  title: string,
  s: Pick<KnowledgeSource, 'fileType' | 'originalName' | 'sheetName'>
) {
  return title.trim() || officialEncyclopediaTitle(s)
}

export function detectHeaderRow(sheet: WorkbookInspectSheet) {
  return (
    sheet.rows.find(
      (row) => validateSpreadsheetHeaders(row.cells, sheet.columnStats, row.rowNumber).ok
    )?.rowNumber ?? null
  )
}

export function evaluateSheetDraft(
  sheet: WorkbookInspectSheet,
  draft: SheetDraft
): SheetDraftCheck {
  if (
    !Number.isInteger(draft.headerRow) ||
    draft.headerRow < 1 ||
    draft.headerRow > sheet.totalRows
  ) {
    return {
      kind: 'error',
      message: `La ligne d’en-tête doit être comprise entre 1 et ${sheet.totalRows}.`
    }
  }
  const row = sheet.rows.find((c) => c.rowNumber === draft.headerRow)
  if (!row) {
    return {
      kind: 'error',
      needsMoreRows: true,
      message: `Chargez l’aperçu jusqu’à la ligne ${draft.headerRow} pour vérifier les en-têtes.`
    }
  }
  const validation = validateSpreadsheetHeaders(row.cells, sheet.columnStats, draft.headerRow)
  return validation.ok ? { kind: 'ok', validation } : { kind: 'error', message: validation.message }
}

export function createInitialSheetDraft(
  sheet: WorkbookInspectSheet,
  existing: KnowledgeSource | null
): SheetDraft {
  if (!existing) return { headerRow: detectHeaderRow(sheet) ?? 1, title: sheet.name }
  const prevRow = Math.min(existing.headerRow ?? 1, sheet.totalRows)
  const valid =
    existing.headerRow !== null &&
    evaluateSheetDraft(sheet, { headerRow: prevRow, title: existing.title }).kind === 'ok'
  return {
    headerRow: valid ? prevRow : (detectHeaderRow(sheet) ?? prevRow),
    title: existing.title
  }
}

const VISIBILITY_OPTIONS: readonly SelectOption<KnowledgeVisibility>[] = [
  {
    value: 'public',
    label: 'Public',
    description:
      'Accessible aux assistants disposant de « Sources publiques », y compris l’agent public.'
  },
  {
    value: 'internal',
    label: 'Interne',
    description:
      'Accessible aux assistants internes, modules métier et automatisations disposant de « Sources internes ».'
  },
  {
    value: 'restricted',
    label: 'Restreint',
    description:
      'Masqué par défaut. Accessible uniquement lorsque cette source est cochée explicitement.'
  }
]

export function KnowledgeSourceDialog({
  url,
  source,
  onClose,
  onSaved
}: {
  url: string
  source: KnowledgeSource
  onClose: () => void
  onSaved: (source: KnowledgeSource) => void
}) {
  const fieldId = useId()
  const isWorkbook = source.fileType === 'xlsx'
  const isCoreData = source.coreDataTable !== null
  const [title, setTitle] = useState(source.title)
  const [visibility, setVisibility] = useState<KnowledgeVisibility>(source.visibility)
  const [headerRow, setHeaderRow] = useState(source.headerRow ?? 1)
  const [sheet, setSheet] = useState<WorkbookInspectSheet | null>(null)
  const [state, setState] = useState({
    loading: isWorkbook,
    loadingMore: false,
    saving: false,
    loadError: '',
    error: ''
  })

  const fetchPreview = useCallback(
    async (maxRows?: number) => {
      const res = await serverApi.getKnowledgeSourcePreview({
        url,
        id: source.id,
        ...(maxRows ? { maxRows } : {})
      })
      const err = ipcErrorMessage(res, 'Impossible de joindre le serveur.')
      return err || !isIpcData(res)
        ? { err: err ?? 'Impossible de joindre le serveur.' }
        : { sheet: res.data.sheet }
    },
    [source.id, url]
  )

  useEffect(() => {
    if (!isWorkbook) return
    let cancelled = false
    void fetchPreview().then((r) => {
      if (cancelled) return
      if ('err' in r)
        return setState((s) => ({
          ...s,
          loading: false,
          loadError: r.err ?? ''
        }))
      setSheet(r.sheet)
      const init = createInitialSheetDraft(r.sheet, source)
      setHeaderRow(init.headerRow)
      setTitle(init.title)
      setState((s) => ({ ...s, loading: false }))
    })
    return () => {
      cancelled = true
    }
  }, [fetchPreview, isWorkbook, source])

  const check = useMemo(
    () => (sheet ? evaluateSheetDraft(sheet, { headerRow, title }) : null),
    [headerRow, sheet, title]
  )
  const canSave =
    !isWorkbook ||
    (!state.loading && (sheet === null ? source.headerRow !== null : check?.kind === 'ok'))
  const nextLoadRows = sheet
    ? Math.min(sheet.totalRows, Math.max(sheet.rows.length + 60, headerRow + 15))
    : 60

  async function loadMore() {
    setState((s) => ({ ...s, loadingMore: true, error: '' }))
    const r = await fetchPreview(nextLoadRows)
    if ('err' in r)
      return setState((s) => ({
        ...s,
        loadingMore: false,
        error: r.err ?? ''
      }))
    setSheet(r.sheet)
    setState((s) => ({ ...s, loadingMore: false }))
  }

  async function save() {
    if (!canSave) return
    setState((s) => ({ ...s, saving: true, error: '' }))
    const res = await serverApi.patchKnowledgeSource({
      url,
      id: source.id,
      title: encyclopediaTitleForSave(title, source),
      ...(!isCoreData ? { visibility } : {}),
      ...(isWorkbook && sheet ? { headerRow } : {}),
      updatedAt: source.updatedAt
    })
    const err = ipcErrorMessage(res, 'Impossible de joindre le serveur.')
    if (err || !isIpcData(res))
      return setState((s) => ({
        ...s,
        saving: false,
        error: err ?? 'Impossible de joindre le serveur.'
      }))
    onSaved(res.data.source)
    onClose()
  }

  const intakeTableName =
    source.fileType === 'intake'
      ? (intakeTableNameFromOriginalName(source.originalName) ?? source.originalName)
      : null
  const isIntake = intakeTableName !== null
  const officialTitle = officialEncyclopediaTitle(source)
  const tableName = intakeTableName ?? normalizeKnowledgeName(title.trim() || officialTitle)

  return (
    <AdminFormDialog
      title={`Configurer ${isIntake ? source.title : isWorkbook ? (source.sheetName ?? source.title) : (source.sheetName ?? source.originalName)}`}
      description={
        isWorkbook
          ? `${source.originalName}${sheet ? ` · ${sheet.totalRows} ${sheet.totalRows > 1 ? 'lignes' : 'ligne'}` : ''}${source.headerRow === null ? ' · Choisissez la ligne d’en-tête pour activer cet onglet.' : ''}`
          : undefined
      }
      onClose={onClose}
      saving={state.saving}
      canSave={canSave}
      onSave={() => void save()}
    >
      {isWorkbook ? (
        <FieldSet>
          <FieldLegend>Structure du tableau</FieldLegend>
          {state.loading ? (
            <div className="flex items-center gap-2 py-4">
              <Spinner />
              <FieldDescription>Chargement de l’aperçu…</FieldDescription>
            </div>
          ) : state.loadError || !sheet ? (
            <FieldError>{state.loadError || 'Aperçu indisponible.'}</FieldError>
          ) : (
            <>
              <Field data-invalid={check?.kind === 'error' ? true : undefined}>
                <FieldLabel htmlFor={`${fieldId}-header-row`}>Ligne d’en-tête</FieldLabel>
                <Input
                  id={`${fieldId}-header-row`}
                  type="number"
                  min={1}
                  max={sheet.totalRows}
                  value={headerRow > 0 ? headerRow : ''}
                  aria-invalid={check?.kind === 'error' ? true : undefined}
                  onChange={(e) => {
                    setState((s) => ({ ...s, error: '' }))
                    const n = Number.parseInt(e.target.value, 10)
                    setHeaderRow(Number.isNaN(n) ? 0 : n)
                  }}
                />
              </Field>
              {check?.kind === 'ok' ? (
                <FieldDescription>
                  {check.validation.columns.length}{' '}
                  {check.validation.columns.length > 1 ? 'colonnes reconnues' : 'colonne reconnue'}{' '}
                  : {check.validation.columns.map((c) => `${c.colLetter} (${c.name})`).join(', ')}
                </FieldDescription>
              ) : check ? (
                <FieldError>{check.message}</FieldError>
              ) : null}
              <div className="max-h-56 min-w-0 overflow-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Ligne</TableHead>
                      {sheet.columnStats.map((c) => (
                        <TableHead key={c.colLetter}>{c.colLetter}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sheet.rows.map((row) => (
                      <TableRow
                        key={row.rowNumber}
                        data-state={row.rowNumber === headerRow ? 'selected' : undefined}
                        onClick={() => {
                          setState((s) => ({ ...s, error: '' }))
                          setHeaderRow(row.rowNumber)
                        }}
                      >
                        <TableCell>
                          <div className="flex items-center gap-1.5 whitespace-nowrap">
                            <span className="text-muted-foreground tabular-nums">
                              {row.rowNumber}
                            </span>
                            {row.rowNumber === headerRow ? (
                              <Badge variant="default">En-tête</Badge>
                            ) : row.rowNumber === headerRow + 1 ? (
                              <Badge variant="secondary">Données</Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        {sheet.columnStats.map((c) => {
                          const text = row.cells[c.colIndex]?.value ?? ''
                          return (
                            <TableCell key={c.colLetter}>
                              <span className="block max-w-44 truncate" title={text || undefined}>
                                {text}
                              </span>
                            </TableCell>
                          )
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {sheet.rows.length < sheet.totalRows ? (
                <div className="flex items-center justify-between gap-2">
                  <FieldDescription>
                    Aperçu des lignes 1 à {sheet.rows.length} sur {sheet.totalRows} (après défusion
                    automatique).
                  </FieldDescription>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={state.loadingMore}
                    onClick={() => void loadMore()}
                  >
                    {state.loadingMore ? <Spinner /> : null}
                    Charger jusqu’à la ligne {nextLoadRows}
                  </Button>
                </div>
              ) : (
                <FieldDescription>Aperçu complet après défusion automatique.</FieldDescription>
              )}
            </>
          )}
        </FieldSet>
      ) : (
        <FieldSet>
          <FieldLegend>{isIntake ? 'Collecte' : 'Document'}</FieldLegend>
          <FieldDescription>
            {intakeTableName ?? source.originalName}
            {source.headerRow !== null ? ` · En-têtes ligne ${source.headerRow}` : null}
          </FieldDescription>
        </FieldSet>
      )}
      <FieldSet>
        <FieldLegend>Contenu</FieldLegend>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={`${fieldId}-title`}>Titre dans l’encyclopédie</FieldLabel>
            <Input
              id={`${fieldId}-title`}
              value={title}
              placeholder={officialTitle}
              disabled={isCoreData || isIntake}
              onChange={(e) => {
                setState((s) => ({ ...s, error: '' }))
                setTitle(e.target.value)
              }}
            />
            <FieldDescription>
              {isIntake
                ? 'Le nom et la suppression d’une collecte se gèrent depuis le module Collectes.'
                : `Nom sous lequel les assistants citent ${isWorkbook ? 'cet onglet' : 'cette source'}.`}
              {tableName ? ` Table pour l’agent : ${tableName}.` : null}
            </FieldDescription>
          </Field>
          {!isCoreData ? (
            <Field>
              <FieldLabel htmlFor={`${fieldId}-visibility`}>Visibilité</FieldLabel>
              <FieldDescription>
                {isIntake
                  ? 'Les collectes démarrent en « Restreint » pour préserver le cloisonnement collaborateur.'
                  : 'Détermine quels assistants peuvent lire cette source dans leur projection SQLite.'}
              </FieldDescription>
              <SelectField
                id={`${fieldId}-visibility`}
                items={VISIBILITY_OPTIONS}
                value={visibility}
                onValueChange={(next) => {
                  setState((s) => ({ ...s, error: '' }))
                  setVisibility(next)
                }}
              />
            </Field>
          ) : null}
        </FieldGroup>
      </FieldSet>
      {state.error ? <FieldError>{state.error}</FieldError> : null}
    </AdminFormDialog>
  )
}
