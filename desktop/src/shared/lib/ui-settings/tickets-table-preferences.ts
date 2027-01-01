import type { TicketsTableSettings } from './schema'
import {
  type ColumnFilters,
  type ColumnVisibilityState,
  columnVisibilityToHiddenColumns,
  DEFAULT_PINNED_COLUMNS
} from './tickets-table'

export type TicketsTablePreferencesState = {
  columnOrder: string[]
  columnFilters: ColumnFilters
  hiddenColumns: string[]
  pinnedColumns: string[] | undefined
  columnWidths: Record<string, number>
}

export type TicketsTablePreferencesAction =
  | { type: 'sync_from_settings'; settings?: TicketsTableSettings }
  | { type: 'set_filters'; columnFilters: ColumnFilters }
  | { type: 'set_hidden'; hiddenColumns: string[] }
  | { type: 'set_pinned'; pinnedColumns: string[] }
  | { type: 'set_widths'; columnWidths: Record<string, number> }
  | { type: 'set_column_order'; columnOrder: string[] }
  | {
      type: 'set_visibility'
      schemaNames: string[]
      visibility: ColumnVisibilityState
    }

export function reconcilePinnedWithHidden(
  hiddenColumns: string[],
  pinnedColumns: string[] | undefined
) {
  const hiddenSet = new Set(hiddenColumns)
  const effective = pinnedColumns ?? [...DEFAULT_PINNED_COLUMNS]
  const nextPinned = effective.filter((name) => !hiddenSet.has(name))
  return {
    pinnedColumns: nextPinned,
    pinnedChanged: nextPinned.length !== effective.length
  }
}

export function buildHiddenColumnsPatch(
  hiddenColumns: string[],
  pinnedColumns: string[] | undefined
): Partial<TicketsTableSettings> {
  const { pinnedColumns: nextPinned, pinnedChanged } = reconcilePinnedWithHidden(
    hiddenColumns,
    pinnedColumns
  )
  return {
    hiddenColumns: hiddenColumns.length > 0 ? hiddenColumns : undefined,
    ...(pinnedChanged && { pinnedColumns: nextPinned })
  }
}

export function ticketsTablePreferencesReducer(
  state: TicketsTablePreferencesState,
  action: TicketsTablePreferencesAction
): TicketsTablePreferencesState {
  switch (action.type) {
    case 'sync_from_settings':
      return {
        columnOrder: action.settings?.columnOrder ?? [],
        columnFilters: action.settings?.columnFilters ?? {},
        hiddenColumns: action.settings?.hiddenColumns ?? [],
        pinnedColumns: action.settings?.pinnedColumns,
        columnWidths: action.settings?.columnWidths ?? {}
      }
    case 'set_filters':
      return { ...state, columnFilters: action.columnFilters }
    case 'set_pinned':
      return { ...state, pinnedColumns: action.pinnedColumns }
    case 'set_widths':
      return { ...state, columnWidths: action.columnWidths }
    case 'set_column_order':
      return { ...state, columnOrder: action.columnOrder }
    case 'set_hidden':
    case 'set_visibility': {
      const hiddenColumns =
        action.type === 'set_hidden'
          ? action.hiddenColumns
          : columnVisibilityToHiddenColumns(action.schemaNames, action.visibility)
      return {
        ...state,
        hiddenColumns,
        pinnedColumns: reconcilePinnedWithHidden(hiddenColumns, state.pinnedColumns).pinnedColumns
      }
    }
  }
}

export function patchForVisibilityChange(
  state: TicketsTablePreferencesState,
  schemaNames: string[],
  visibility: ColumnVisibilityState
) {
  const hiddenColumns = columnVisibilityToHiddenColumns(schemaNames, visibility)
  return {
    hiddenColumns,
    pinnedColumns: reconcilePinnedWithHidden(hiddenColumns, state.pinnedColumns).pinnedColumns,
    patch: buildHiddenColumnsPatch(hiddenColumns, state.pinnedColumns)
  }
}

export function preferencesToPatch(
  state: TicketsTablePreferencesState,
  overrides: Partial<TicketsTableSettings> = {}
): Partial<TicketsTableSettings> {
  return {
    columnOrder: state.columnOrder.length > 0 ? state.columnOrder : undefined,
    columnFilters: Object.keys(state.columnFilters).length > 0 ? state.columnFilters : undefined,
    hiddenColumns: state.hiddenColumns.length > 0 ? state.hiddenColumns : undefined,
    pinnedColumns: state.pinnedColumns,
    columnWidths: Object.keys(state.columnWidths).length > 0 ? state.columnWidths : undefined,
    ...overrides
  }
}
