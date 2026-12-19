import { INSURANCE_STATUS_LABELS, type InsuranceCaseRow } from '@pierre/shared/insurance'
import type { ColumnSizingState, ColumnVisibilityState, SortingState } from '@tanstack/react-table'
import { useCallback, useMemo, useState } from 'react'

import { readStoredPrefs, writeStoredPrefs } from '@/shared/lib/table-preferences'
import {
  type ColumnFilters,
  type ColumnValuesConfig,
  parseColumnValues
} from '@/shared/lib/ui-settings/tickets-table'

export const INSURANCE_DEFAULT_COLUMNS = [
  'id_bail',
  'noms_titulaires',
  'adresse_voie',
  'nom_commune',
  'echeance_assurance_habitation_le',
  'jours_expiration',
  'statut',
  'workflow',
  'assureur',
  'couverture_fin_le',
  'derniere_activite'
] as const

const INSURANCE_OPTIONAL_COLUMNS = [
  'id_client',
  'id_lot_principal',
  'gestion_hierarchie',
  'referents',
  'etiquettes'
] as const

export const INSURANCE_DEFAULT_COLUMN_SIZING: Record<string, number> = {
  selection: 44,
  id_bail: 112,
  noms_titulaires: 164,
  adresse_voie: 196,
  nom_commune: 132,
  echeance_assurance_habitation_le: 124,
  jours_expiration: 92,
  statut: 176,
  workflow: 256,
  assureur: 136,
  couverture_fin_le: 120,
  derniere_activite: 124,
  id_client: 112,
  id_lot_principal: 112,
  gestion_hierarchie: 200,
  referents: 156,
  etiquettes: 180
}

const DEFAULT_PINNED_COLUMNS = ['id_bail'] as const
const PREFS_STORAGE_KEY = 'pierre.insurance-table-prefs'
const RETIRED_COLUMN_IDS = new Set<string>(['jours_restants', 'etape_workflow', 'prochaine_etape'])

type StoredPrefs = {
  columnOrder?: string[]
  columnSizing?: ColumnSizingState
  columnVisibility?: ColumnVisibilityState
  pinnedColumns?: string[]
  columnValues?: ColumnValuesConfig
}

function omitRetiredKeys<T>(record: Record<string, T> | undefined): Record<string, T> | undefined {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return undefined
  const out: Record<string, T> = {}
  for (const [key, value] of Object.entries(record)) {
    if (!RETIRED_COLUMN_IDS.has(key)) out[key] = value
  }
  return out
}

function readInsuranceStoredPrefs(): StoredPrefs {
  return readStoredPrefs<StoredPrefs>(
    PREFS_STORAGE_KEY,
    (parsed) => {
      const record = parsed as StoredPrefs
      return {
        columnOrder: Array.isArray(record.columnOrder)
          ? record.columnOrder.filter((id) => !RETIRED_COLUMN_IDS.has(id))
          : undefined,
        columnSizing: omitRetiredKeys(record.columnSizing),
        columnVisibility: omitRetiredKeys(record.columnVisibility),
        pinnedColumns: Array.isArray(record.pinnedColumns)
          ? record.pinnedColumns.filter((id) => !RETIRED_COLUMN_IDS.has(id))
          : undefined,
        columnValues: parseColumnValues(record.columnValues)
      }
    },
    {}
  )
}

function buildDefaultVisibility(extraCols: readonly string[]): ColumnVisibilityState {
  const vis: ColumnVisibilityState = {}
  for (const col of INSURANCE_OPTIONAL_COLUMNS) vis[col] = false
  for (const col of extraCols) vis[col] = false
  return vis
}

export function extractInsuranceExtraColumns(rows: readonly InsuranceCaseRow[]): string[] {
  const extras = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (key.startsWith('extra_')) extras.add(key)
    }
  }
  return [...extras].sort()
}

function workflowFacetValues(row: InsuranceCaseRow): string[] {
  const facets: string[] = []
  if (row.workflow.derniere) facets.push(`Effectuée : ${row.workflow.derniere.code}`)
  if (row.workflow.en_pause && row.statut === 'en_cours') facets.push('En pause')
  else if (row.workflow.prochaine) facets.push(`Prochaine : ${row.workflow.prochaine.code}`)
  return facets.length > 0 ? facets : ['Aucune étape']
}

function filterValuesForRowColumn(row: InsuranceCaseRow, columnId: string): string[] {
  if (columnId === 'statut') return [INSURANCE_STATUS_LABELS[row.statut]]
  if (columnId === 'workflow') return workflowFacetValues(row)
  const raw = row[columnId as keyof InsuranceCaseRow]
  if (Array.isArray(raw)) {
    const items = raw.map((item) => String(item)).filter(Boolean)
    return items.length > 0 ? items : ['']
  }
  if (typeof raw === 'boolean') return [raw ? 'Oui' : 'Non']
  if (typeof raw === 'string' || typeof raw === 'number') return [String(raw)]
  return ['']
}

export function filterInsuranceRows(
  rows: readonly InsuranceCaseRow[],
  filters: ColumnFilters
): InsuranceCaseRow[] {
  const activeEntries = Object.entries(filters).filter(([, values]) => values.length > 0)
  if (activeEntries.length === 0) return [...rows]
  return rows.filter((row) =>
    activeEntries.every(([columnId, selected]) => {
      const selectedSet = new Set(selected)
      return filterValuesForRowColumn(row, columnId).some((value) => selectedSet.has(value))
    })
  )
}

export function collectInsuranceFacetValues(
  rows: readonly InsuranceCaseRow[],
  columnId: string
): string[] {
  const set = new Set<string>()
  for (const row of rows) {
    for (const value of filterValuesForRowColumn(row, columnId)) {
      set.add(value)
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'fr'))
}

export function useInsuranceTablePreferences(extraCols: readonly string[]) {
  const allDataColumnIds = useMemo(
    () => [...INSURANCE_DEFAULT_COLUMNS, ...INSURANCE_OPTIONAL_COLUMNS, ...extraCols],
    [extraCols]
  )
  const [stored, setStored] = useState<StoredPrefs>(() => readInsuranceStoredPrefs())
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>({})
  const [columnSorting, setColumnSorting] = useState<SortingState>([])

  const persist = useCallback((updater: (prev: StoredPrefs) => StoredPrefs) => {
    setStored((prev) => {
      const next = updater(prev)
      writeStoredPrefs(PREFS_STORAGE_KEY, next)
      return next
    })
  }, [])

  const columnOrder = useMemo(() => {
    const base = ['selection', ...allDataColumnIds]
    if (!stored.columnOrder?.length) return base
    const valid = new Set(base)
    const ordered = [
      'selection',
      ...stored.columnOrder.filter((id) => id !== 'selection' && valid.has(id))
    ]
    for (const id of base) {
      if (!ordered.includes(id)) ordered.push(id)
    }
    return ordered
  }, [allDataColumnIds, stored.columnOrder])

  const columnVisibility = useMemo<ColumnVisibilityState>(() => {
    const defaults = buildDefaultVisibility(extraCols)
    return { ...defaults, ...stored.columnVisibility }
  }, [extraCols, stored.columnVisibility])

  const columnSizing = useMemo<ColumnSizingState>(
    () => ({ ...INSURANCE_DEFAULT_COLUMN_SIZING, ...stored.columnSizing }),
    [stored.columnSizing]
  )

  const pinnedColumns = useMemo(() => {
    const source = stored.pinnedColumns ?? [...DEFAULT_PINNED_COLUMNS]
    return source.filter((id) => id !== 'selection' && columnVisibility[id] !== false)
  }, [columnVisibility, stored.pinnedColumns])

  const columnValues = stored.columnValues

  const setColumnOrder = useCallback(
    (updater: string[] | ((prev: string[]) => string[])) => {
      persist((prev) => ({
        ...prev,
        columnOrder: typeof updater === 'function' ? updater(columnOrder) : updater
      }))
    },
    [columnOrder, persist]
  )

  const setColumnVisibility = useCallback(
    (updater: ColumnVisibilityState | ((prev: ColumnVisibilityState) => ColumnVisibilityState)) => {
      persist((prev) => {
        const nextVis = typeof updater === 'function' ? updater(columnVisibility) : updater
        const currentPinned = prev.pinnedColumns ?? [...DEFAULT_PINNED_COLUMNS]
        const nextPinned = currentPinned.filter((id) => nextVis[id] !== false)
        return {
          ...prev,
          columnVisibility: nextVis,
          ...(prev.pinnedColumns !== undefined || nextPinned.length !== currentPinned.length
            ? { pinnedColumns: nextPinned }
            : {})
        }
      })
    },
    [columnVisibility, persist]
  )

  const toggleColumnVisibility = useCallback(
    (columnId: string, visible: boolean) => {
      setColumnVisibility((prev) => ({ ...prev, [columnId]: visible }))
    },
    [setColumnVisibility]
  )

  const setColumnSizing = useCallback(
    (updater: ColumnSizingState | ((prev: ColumnSizingState) => ColumnSizingState)) => {
      persist((prev) => ({
        ...prev,
        columnSizing: typeof updater === 'function' ? updater(columnSizing) : updater
      }))
    },
    [columnSizing, persist]
  )

  const setPinnedColumns = useCallback(
    (updater: string[] | ((prev: string[]) => string[])) => {
      persist((prev) => ({
        ...prev,
        pinnedColumns: typeof updater === 'function' ? updater(pinnedColumns) : updater
      }))
    },
    [persist, pinnedColumns]
  )

  const setColumnValues = useCallback(
    (
      updater: ColumnValuesConfig | ((prev: ColumnValuesConfig | undefined) => ColumnValuesConfig)
    ) => {
      persist((prev) => {
        const nextRaw = typeof updater === 'function' ? updater(prev.columnValues) : updater
        return {
          ...prev,
          columnValues: parseColumnValues(nextRaw) ?? nextRaw
        }
      })
    },
    [persist]
  )

  const hasActiveColumnFilters = useMemo(
    () => Object.values(columnFilters).some((values) => values.length > 0),
    [columnFilters]
  )

  const clearColumnFilters = useCallback(() => {
    setColumnFilters({})
  }, [])

  const hasActiveColumnSorting = columnSorting.length > 0
  const clearColumnSorting = useCallback(() => {
    setColumnSorting([])
  }, [])

  return {
    allDataColumnIds,
    columnOrder,
    setColumnOrder,
    columnVisibility,
    setColumnVisibility,
    toggleColumnVisibility,
    columnSizing,
    setColumnSizing,
    pinnedColumns,
    setPinnedColumns,
    columnValues,
    setColumnValues,
    columnFilters,
    setColumnFilters,
    hasActiveColumnFilters,
    clearColumnFilters,
    columnSorting,
    setColumnSorting,
    hasActiveColumnSorting,
    clearColumnSorting
  }
}
