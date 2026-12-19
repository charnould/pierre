import type { RelocationRotation } from '@pierre/shared/relocation'
import type { ColumnSizingState, ColumnVisibilityState, SortingState } from '@tanstack/react-table'
import { useCallback, useMemo, useState } from 'react'

import { readStoredPrefs, writeStoredPrefs } from '@/shared/lib/table-preferences'
import {
  type ColumnFilters,
  type ColumnValuesConfig,
  parseColumnValues
} from '@/shared/lib/ui-settings/tickets-table'

import { RELOCATION_STATUS_LABELS } from '../lib/relocation-format'

export const RELOCATION_DEFAULT_COLUMNS = [
  'nom_commune',
  'batiment',
  'nombre_de_pieces',
  'locataire_sortant',
  'statut',
  'jours_de_vacance',
  'perte_vacance_en_euros',
  'travaux',
  'commercialisation'
] as const

export const RELOCATION_OPTIONAL_COLUMNS = [
  'disponibilite_du_logement_le',
  'mode_financement',
  'montant_travaux_ht_en_euros',
  'montant_travaux_ht_par_m2',
  'duree_travaux_en_jours',
  'derniere_activite',
  'nature_du_lot',
  'statut_patrimonial',
  'id_lot',
  'id_bail',
  'id_bail_occupant',
  'id_rpls',
  'code_commune_insee',
  'residence',
  'entree',
  'numero_etage',
  'adresse_voie',
  'gestion_hierarchie',
  'surface_en_m2',
  'loyer_mensuel_hors_charges_en_euros',
  'charges_mensuelles_en_euros',
  'classe_dpe',
  'dpe_realise_le',
  'annee_construction',
  'est_en_qpv',
  'est_avec_ascenseur',
  'accessibilite',
  'debut_bail_le',
  'locataire_entrant',
  'etiquettes',
  'referents'
] as const

export const RELOCATION_DEFAULT_COLUMN_SIZING: Record<string, number> = {
  selection: 44,
  nom_commune: 136,
  batiment: 136,
  nombre_de_pieces: 84,
  locataire_sortant: 156,
  statut: 132,
  jours_de_vacance: 88,
  perte_vacance_en_euros: 98,
  travaux: 320,
  disponibilite_du_logement_le: 112,
  commercialisation: 156
}

const DEFAULT_PINNED_COLUMNS = ['nom_commune'] as const

const FACET_COLUMN_SET = new Set<string>([
  'commercialisation',
  'travaux',
  'disponibilite_du_logement_le'
])

const PREFS_STORAGE_KEY = 'pierre.relocation-table-prefs'

type StoredPrefs = {
  columnOrder?: string[]
  columnSizing?: ColumnSizingState
  columnVisibility?: ColumnVisibilityState
  pinnedColumns?: string[]
  columnValues?: ColumnValuesConfig
}

const RETIRED_COLUMN_IDS = new Set<string>(['jalons', 'candidatures'])

function omitRetiredKeys<T>(record: Record<string, T> | undefined): Record<string, T> | undefined {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return undefined
  const out: Record<string, T> = {}
  for (const [key, value] of Object.entries(record)) {
    if (!RETIRED_COLUMN_IDS.has(key)) out[key] = value
  }
  return out
}

function readRelocationStoredPrefs(): StoredPrefs {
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
  for (const col of RELOCATION_OPTIONAL_COLUMNS) vis[col] = false
  for (const col of extraCols) vis[col] = false
  return vis
}

export function extractRelocationExtraColumns(rows: readonly RelocationRotation[]): string[] {
  const extras = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (key.startsWith('extra_')) extras.add(key)
    }
  }
  return [...extras].sort()
}

function filterValuesForRowColumn(row: RelocationRotation, columnId: string): string[] {
  if (FACET_COLUMN_SET.has(columnId)) {
    return row.facettes[columnId as keyof RelocationRotation['facettes']] ?? []
  }
  if (columnId === 'statut') {
    return [RELOCATION_STATUS_LABELS[row.statut]]
  }
  const raw = row[columnId as keyof RelocationRotation]
  if (Array.isArray(raw)) {
    const items = raw.map((item) => String(item)).filter(Boolean)
    return items.length > 0 ? items : ['']
  }
  if (typeof raw === 'boolean') return [raw ? 'Oui' : 'Non']
  if (typeof raw === 'string' || typeof raw === 'number') return [String(raw)]
  return ['']
}

export function filterRelocationRows(
  rows: readonly RelocationRotation[],
  filters: ColumnFilters
): RelocationRotation[] {
  const activeEntries = Object.entries(filters).filter(([, values]) => values.length > 0)
  if (activeEntries.length === 0) return [...rows]
  return rows.filter((row) =>
    activeEntries.every(([columnId, selected]) => {
      const selectedSet = new Set(selected)
      return filterValuesForRowColumn(row, columnId).some((value) => selectedSet.has(value))
    })
  )
}

export function collectRelocationFacetValues(
  rows: readonly RelocationRotation[],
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

export function useRelocationTablePreferences(extraCols: readonly string[]) {
  const allDataColumnIds = useMemo(
    () => [...RELOCATION_DEFAULT_COLUMNS, ...RELOCATION_OPTIONAL_COLUMNS, ...extraCols],
    [extraCols]
  )
  const [stored, setStored] = useState<StoredPrefs>(() => readRelocationStoredPrefs())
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
    () => ({ ...RELOCATION_DEFAULT_COLUMN_SIZING, ...stored.columnSizing }),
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
