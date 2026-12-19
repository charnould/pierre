import {
  DEFAULT_MASCOT_BADGE_COLOR,
  DEFAULT_MASCOT_COLOR,
  DEFAULT_MASCOT_SHAPE,
  type MascotColor,
  type MascotShape,
  parseMascotColor,
  parseMascotShape
} from '../../../mascot/look'
import { MASCOT_VIEWBOX_SIZE } from '../../../mascot/profiles'
import {
  type InsuranceUiSettingsInput,
  parseInsuranceSettings,
  resolveInsuranceSettings
} from './insurance'
import {
  parseRelocationSettings,
  type RelocationUiSettingsInput,
  resolveRelocationSettings
} from './relocation'
import {
  type ColumnValueBadgeDefaults,
  type ColumnValuesConfig,
  parseColumnFilters,
  parseColumnOrder,
  parseColumnValueBadgeDefaults,
  parseColumnValues,
  parseColumnWidths,
  parseHiddenColumns,
  parsePinnedColumns,
  resolveColumnValueBadgeDefaults
} from './tickets-table'
import {
  parseWorkflowTicketsOutputSplit,
  WORKFLOW_SPLIT_DEFAULT_CONTEXTE,
  type WorkflowTicketsOutputSplit
} from './workflow-output'

export type { WorkflowOutputSplitKey } from './workflow-output'
export {
  WORKFLOW_PANEL_CONTEXTE,
  WORKFLOW_PANEL_OUTPUT,
  WORKFLOW_SPLIT_DEFAULT_CONTEXTE,
  defaultWorkflowPanelLayout,
  parseWorkflowTicketsOutputSplit,
  resolveWorkflowOutputSplit,
  splitFromLayout
} from './workflow-output'

export { resolveInsuranceSettings } from './insurance'
export { resolveRelocationSettings } from './relocation'

export type { ColumnValuesConfig } from './tickets-table'

export type TicketsTableSettings = {
  columnValueBadge?: ColumnValueBadgeDefaults
  columnValues?: ColumnValuesConfig
  columnOrder?: string[]
  hiddenColumns?: string[]
  pinnedColumns?: string[]
  columnWidths?: Record<string, number>
  columnFilters?: Record<string, string[]>
}

export type WorkflowSettings = {
  ticketsOutputSplit?: WorkflowTicketsOutputSplit
  aboutOutputSplit?: WorkflowTicketsOutputSplit
}

export type WindowSettings = {
  width?: number
  height?: number
  x?: number
  y?: number
}

export type MascotSettings = {
  enabled?: boolean
  /** Diamètre du corps, en pixels. */
  size?: number
  x?: number
  y?: number
  shape?: MascotShape
  color?: MascotColor
  badgeColor?: MascotColor
}

export const DEFAULT_WINDOW_BOUNDS = { width: 1190, height: 840 } as const
/**
 * Compact centered shell fitted to the resting login stack: titlebar, px-6 py-6,
 * icon equation, fields, conditions, button, plus 16px so the Windows frame
 * does not clip the page. FieldError is not reserved.
 * Do not stretch the form with flex-1.
 */
export const LOGIN_WINDOW_BOUNDS = { width: 400, height: 543 } as const
export const SESSION_WINDOW_MIN_SIZE = { width: 1100, height: 720 } as const
export const MASCOT_SIZE_RANGE = { min: 80, max: 240, step: 10 } as const
/** Diamètre du corps dans le viewBox (unités). */
const MASCOT_BODY_DIAMETER = 100
export const DEFAULT_MASCOT_SETTINGS: MascotSettings = {
  enabled: true,
  size: 120,
  shape: DEFAULT_MASCOT_SHAPE,
  color: DEFAULT_MASCOT_COLOR,
  badgeColor: DEFAULT_MASCOT_BADGE_COLOR
}

export type UiSettings = {
  window?: WindowSettings
  mascot?: MascotSettings
  insurance?: InsuranceUiSettingsInput
  relocation?: RelocationUiSettingsInput
  tickets?: {
    table?: TicketsTableSettings
  }
  workflow?: WorkflowSettings
}

export const TICKET_COLUMN_VALUES_DEFAULTS: ColumnValuesConfig = {
  avancement: {
    'en cours': { bgColor: '#CAD8FE', textColor: '#1E3A8A' },
    terminé: { bgColor: '#BCEFD4', textColor: '#065F46' },
    'à faire': { bgColor: '#FDE5A8', textColor: '#78350F' },
    'en attente': { bgColor: '#FCD2D2', textColor: '#8F1818' },
    planifié: { bgColor: '#DAD0FE', textColor: '#3B218F' }
  },
  statut: {
    ouvert: { bgColor: '#CAD8FE', textColor: '#1E3A8A' },
    clos: { bgColor: '#BCEFD4', textColor: '#065F46' },
    annulé: { bgColor: '#FCCAE0', textColor: '#8D154B' },
    nouveau: { bgColor: '#B8EFEA', textColor: '#115E59' }
  },
  degre_urgence: {
    urgent: { bgColor: '#FCD2D2', textColor: '#8F1818' },
    élevé: { bgColor: '#FDD8BC', textColor: '#9A3412' },
    moyen: { bgColor: '#FDE5A8', textColor: '#78350F' },
    faible: { bgColor: '#BCEFD4', textColor: '#065F46' },
    normal: { bgColor: '#DFDDD8', textColor: '#33302D' }
  },
  type_affaire: {
    réclamation: { bgColor: '#FCD2D2', textColor: '#8F1818' },
    demande: { bgColor: '#CAD8FE', textColor: '#1E3A8A' },
    incident: { bgColor: '#FDD8BC', textColor: '#9A3412' }
  }
}

export const UI_SETTINGS_DEFAULTS: UiSettings = {
  window: { ...DEFAULT_WINDOW_BOUNDS },
  mascot: { ...DEFAULT_MASCOT_SETTINGS },
  insurance: resolveInsuranceSettings(),
  relocation: resolveRelocationSettings(),
  workflow: {
    ticketsOutputSplit: { contextePercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE },
    aboutOutputSplit: { contextePercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE }
  },
  tickets: {
    table: {
      columnValueBadge: resolveColumnValueBadgeDefaults(),
      columnValues: TICKET_COLUMN_VALUES_DEFAULTS,
      columnOrder: undefined,
      hiddenColumns: undefined,
      columnFilters: undefined
    }
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function isUiSettingsFileObject(value: unknown): value is Record<string, unknown> {
  return isRecord(value)
}

function collectDroppedKeys(raw: unknown, parsed: unknown, prefix = ''): string[] {
  if (!isRecord(raw)) return []
  const parsedRecord = isRecord(parsed) ? parsed : {}
  const dropped: string[] = []
  for (const key of Object.keys(raw)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (!(key in parsedRecord)) {
      dropped.push(path)
      continue
    }
    if (isRecord(raw[key])) {
      dropped.push(...collectDroppedKeys(raw[key], parsedRecord[key], path))
    }
  }
  return dropped
}

/** Dotted paths dropped by `parseUiSettings` (unknown keys and values that fail validation). */
export function listDroppedUiSettingsKeys(raw: unknown): string[] {
  return collectDroppedKeys(raw, parseUiSettings(raw))
}

const assignIfNonEmpty = (
  target: Record<string, unknown>,
  key: string,
  value: Record<string, unknown> | undefined
): void => {
  if (value && Object.keys(value).length > 0) target[key] = value
}

const pickParsed = (
  source: Record<string, unknown>,
  parsers: Record<string, (value: unknown) => unknown>
): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const [key, parse] of Object.entries(parsers)) {
    if (!(key in source)) continue
    const parsed = parse(source[key])
    if (parsed !== undefined) out[key] = parsed
  }
  return out
}

const TABLE_PARSERS = {
  columnOrder: parseColumnOrder,
  hiddenColumns: parseHiddenColumns,
  pinnedColumns: parsePinnedColumns,
  columnWidths: parseColumnWidths,
  columnFilters: parseColumnFilters,
  columnValueBadge: parseColumnValueBadgeDefaults,
  // `parseColumnValues` collapses an empty map to `undefined`. Dropping the key
  // here would make "the user cleared every badge colour" read back as a fresh
  // install, and the defaults would return.
  columnValues: (value: unknown) => parseColumnValues(value) ?? (isRecord(value) ? {} : undefined)
}

const WORKFLOW_PARSERS = {
  ticketsOutputSplit: parseWorkflowTicketsOutputSplit,
  aboutOutputSplit: parseWorkflowTicketsOutputSplit
}

const parseFiniteInt = (value: unknown): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return Math.round(value)
}

export function clampMascotSize(size: number): number {
  return Math.min(Math.max(Math.round(size), MASCOT_SIZE_RANGE.min), MASCOT_SIZE_RANGE.max)
}

export function mascotWindowExtent(size: number): number {
  return Math.round((clampMascotSize(size) * MASCOT_VIEWBOX_SIZE) / MASCOT_BODY_DIAMETER)
}

export function clampSessionWindowSize(
  width: number,
  height: number
): { width: number; height: number } {
  return {
    width: Math.max(SESSION_WINDOW_MIN_SIZE.width, width),
    height: Math.max(SESSION_WINDOW_MIN_SIZE.height, height)
  }
}

export function parseWindowSettings(value: unknown): WindowSettings | undefined {
  if (!isRecord(value)) return undefined

  const result: WindowSettings = {}
  const width = parseFiniteInt(value.width)
  const height = parseFiniteInt(value.height)
  const x = parseFiniteInt(value.x)
  const y = parseFiniteInt(value.y)

  if (width !== undefined && width > 0) result.width = width
  if (height !== undefined && height > 0) result.height = height
  if (x !== undefined) result.x = x
  if (y !== undefined) result.y = y

  if (result.width !== undefined && result.height !== undefined) {
    const clamped = clampSessionWindowSize(result.width, result.height)
    result.width = clamped.width
    result.height = clamped.height
  }

  return Object.keys(result).length > 0 ? result : undefined
}

function parseMascotSettings(value: unknown): MascotSettings | undefined {
  if (!isRecord(value)) return undefined

  const result: MascotSettings = {}
  if (typeof value.enabled === 'boolean') result.enabled = value.enabled
  const x = parseFiniteInt(value.x)
  const y = parseFiniteInt(value.y)
  const size = parseFiniteInt(value.size)
  if (x !== undefined) result.x = x
  if (y !== undefined) result.y = y
  if (size !== undefined) result.size = clampMascotSize(size)
  const shape = parseMascotShape(value.shape)
  const color = parseMascotColor(value.color)
  const badgeColor = parseMascotColor(value.badgeColor)
  if (shape) result.shape = shape
  if (color) result.color = color
  if (badgeColor) result.badgeColor = badgeColor

  return Object.keys(result).length > 0 ? result : undefined
}

export function resolveMascotSettings(
  settings?: UiSettings | null
): Required<Pick<MascotSettings, 'enabled' | 'size' | 'shape' | 'color' | 'badgeColor'>> &
  Pick<MascotSettings, 'x' | 'y'> {
  return {
    enabled: settings?.mascot?.enabled ?? DEFAULT_MASCOT_SETTINGS.enabled!,
    size: settings?.mascot?.size ?? DEFAULT_MASCOT_SETTINGS.size!,
    shape: settings?.mascot?.shape ?? DEFAULT_MASCOT_SETTINGS.shape!,
    color: settings?.mascot?.color ?? DEFAULT_MASCOT_SETTINGS.color!,
    badgeColor: settings?.mascot?.badgeColor ?? DEFAULT_MASCOT_SETTINGS.badgeColor!,
    x: settings?.mascot?.x,
    y: settings?.mascot?.y
  }
}

/** Validates known sections; drops keys outside the `UiSettings` contract. */
export function parseUiSettings(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) return {}

  const result: Record<string, unknown> = {}
  if (isRecord(raw.window)) assignIfNonEmpty(result, 'window', parseWindowSettings(raw.window))
  if (isRecord(raw.mascot)) assignIfNonEmpty(result, 'mascot', parseMascotSettings(raw.mascot))
  if (isRecord(raw.insurance)) {
    assignIfNonEmpty(result, 'insurance', parseInsuranceSettings(raw.insurance))
  }
  if (isRecord(raw.relocation)) {
    assignIfNonEmpty(result, 'relocation', parseRelocationSettings(raw.relocation))
  }
  if (isRecord(raw.tickets) && isRecord(raw.tickets.table)) {
    const tickets: Record<string, unknown> = {}
    assignIfNonEmpty(tickets, 'table', pickParsed(raw.tickets.table, TABLE_PARSERS))
    assignIfNonEmpty(result, 'tickets', tickets)
  }
  if (isRecord(raw.workflow)) {
    assignIfNonEmpty(result, 'workflow', pickParsed(raw.workflow, WORKFLOW_PARSERS))
  }
  return result
}

/** Runtime settings: known keys from `raw`, with factory defaults filled in. */
export function resolveUiSettingsFromRaw(raw: unknown): UiSettings {
  return mergeUiSettings(isRecord(raw) ? raw : {})
}

export function mergeUiSettings(user: Record<string, unknown>): UiSettings {
  const userTickets = isRecord(user.tickets) ? user.tickets : {}
  const userTable = isRecord(userTickets.table) ? userTickets.table : {}

  const userWorkflow = isRecord(user.workflow) ? user.workflow : {}
  const userWindow = isRecord(user.window) ? user.window : {}
  const parsedWindow = parseWindowSettings(userWindow)
  const userMascot = isRecord(user.mascot) ? user.mascot : {}
  const parsedMascot = parseMascotSettings(userMascot)

  return {
    window:
      parsedWindow?.width !== undefined && parsedWindow.height !== undefined
        ? parsedWindow
        : { ...DEFAULT_WINDOW_BOUNDS },
    mascot: {
      enabled: parsedMascot?.enabled ?? DEFAULT_MASCOT_SETTINGS.enabled,
      size: parsedMascot?.size ?? DEFAULT_MASCOT_SETTINGS.size,
      shape: parsedMascot?.shape ?? DEFAULT_MASCOT_SETTINGS.shape,
      color: parsedMascot?.color ?? DEFAULT_MASCOT_SETTINGS.color,
      badgeColor: parsedMascot?.badgeColor ?? DEFAULT_MASCOT_SETTINGS.badgeColor,
      ...(parsedMascot?.x !== undefined ? { x: parsedMascot.x } : {}),
      ...(parsedMascot?.y !== undefined ? { y: parsedMascot.y } : {})
    },
    tickets: {
      table: {
        columnValueBadge: resolveColumnValueBadgeDefaults(
          parseColumnValueBadgeDefaults(userTable.columnValueBadge)
        ),
        columnOrder: parseColumnOrder(userTable.columnOrder),
        hiddenColumns: parseHiddenColumns(userTable.hiddenColumns),
        pinnedColumns: parsePinnedColumns(userTable.pinnedColumns),
        columnWidths: parseColumnWidths(userTable.columnWidths),
        columnFilters: parseColumnFilters(userTable.columnFilters),
        columnValues: isRecord(userTable.columnValues)
          ? (parseColumnValues(userTable.columnValues) ?? {})
          : TICKET_COLUMN_VALUES_DEFAULTS
      }
    },
    workflow: {
      ticketsOutputSplit:
        parseWorkflowTicketsOutputSplit(userWorkflow.ticketsOutputSplit) ??
        UI_SETTINGS_DEFAULTS.workflow!.ticketsOutputSplit,
      aboutOutputSplit:
        parseWorkflowTicketsOutputSplit(userWorkflow.aboutOutputSplit) ??
        UI_SETTINGS_DEFAULTS.workflow!.aboutOutputSplit
    },
    insurance: resolveInsuranceSettings(parseInsuranceSettings(user.insurance)),
    relocation: resolveRelocationSettings(parseRelocationSettings(user.relocation))
  }
}

/** Raw `ui-settings.json` document on a fresh install (before runtime seeding). */
export function buildFactoryUiSettingsDocument(): Record<string, unknown> {
  return {}
}

export function formatUiSettingsFileContent(doc: Record<string, unknown>): string {
  return `${JSON.stringify(doc, null, 2)}\n`
}

/** Raw `ui-settings.json` content on a fresh install (before runtime seeding). */
export const FACTORY_UI_SETTINGS_FILE_CONTENT = formatUiSettingsFileContent(
  buildFactoryUiSettingsDocument()
)

const UI_SETTINGS_EXAMPLE_DOCUMENT: UiSettings = {
  window: { ...DEFAULT_WINDOW_BOUNDS },
  mascot: {
    enabled: DEFAULT_MASCOT_SETTINGS.enabled,
    size: DEFAULT_MASCOT_SETTINGS.size,
    shape: DEFAULT_MASCOT_SETTINGS.shape,
    color: DEFAULT_MASCOT_SETTINGS.color,
    badgeColor: DEFAULT_MASCOT_SETTINGS.badgeColor
  },
  workflow: {
    ticketsOutputSplit: { contextePercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE },
    aboutOutputSplit: { contextePercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE }
  },
  tickets: {
    table: {
      columnOrder: ['id_reclamation', 'motif', 'id_bail', 'id_lot'],
      pinnedColumns: ['id_reclamation'],
      columnWidths: {
        description: 320,
        motif: 240
      },
      columnFilters: {
        motif: ['fuite']
      },
      columnValueBadge: {
        fontWeight: 500
      },
      columnValues: {
        avancement: {
          'aucun traitement': { bgColor: '#FDE5A8', textColor: '#78350F' },
          'en cours': { bgColor: '#CAD8FE', textColor: '#1E3A8A' },
          terminé: { bgColor: '#BCEFD4', textColor: '#065F46' }
        },
        statut: {
          ouvert: { bgColor: '#CAD8FE', textColor: '#1E3A8A' },
          clos: { bgColor: '#BCEFD4', textColor: '#065F46' },
          annulé: { bgColor: '#FCCAE0', textColor: '#8D154B' },
          nouveau: { bgColor: '#B8EFEA', textColor: '#115E59' }
        },
        degre_urgence: {
          urgent: { bgColor: '#FCD2D2', textColor: '#8F1818' },
          normal: { bgColor: '#DFDDD8', textColor: '#33302D' }
        },
        type_affaire: {
          réclamation: { bgColor: '#FCD2D2', textColor: '#8F1818' },
          demande: { bgColor: '#CAD8FE', textColor: '#1E3A8A' },
          incident: { bgColor: '#FDD8BC', textColor: '#9A3412' }
        }
      }
    }
  }
}

export const UI_SETTINGS_EXAMPLE = formatUiSettingsFileContent(UI_SETTINGS_EXAMPLE_DOCUMENT)
