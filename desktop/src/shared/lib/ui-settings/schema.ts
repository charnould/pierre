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
import { COLUMN_VALUE_COLOR_GROUPS } from './column-value-palette'
import {
  type InsuranceUiSettingsInput,
  isUiSettingsRecord,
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
  size?: number
  x?: number
  y?: number
  shape?: MascotShape
  color?: MascotColor
  badgeColor?: MascotColor
}
export type UiSettings = {
  window?: WindowSettings
  mascot?: MascotSettings
  insurance?: InsuranceUiSettingsInput
  relocation?: RelocationUiSettingsInput
  tickets?: { table?: TicketsTableSettings }
  workflow?: WorkflowSettings
}

export const DEFAULT_WINDOW_BOUNDS = { width: 1190, height: 840 } as const
export const LOGIN_WINDOW_BOUNDS = { width: 400, height: 543 } as const
export const SESSION_WINDOW_MIN_SIZE = { width: 1100, height: 720 } as const
export const MASCOT_SIZE_RANGE = { min: 80, max: 240, step: 10 } as const
export const DEFAULT_MASCOT_SETTINGS: MascotSettings = {
  enabled: true,
  size: 120,
  shape: DEFAULT_MASCOT_SHAPE,
  color: DEFAULT_MASCOT_COLOR,
  badgeColor: DEFAULT_MASCOT_BADGE_COLOR
}

function anchor(id: string) {
  return COLUMN_VALUE_COLOR_GROUPS.find((g) => g.id === id)!.variants[0]!
}
export const TICKET_COLUMN_VALUES_DEFAULTS: ColumnValuesConfig = {
  avancement: {
    'en cours': anchor('cobalt'),
    terminé: anchor('emerald'),
    'à faire': anchor('amber'),
    'en attente': anchor('crimson'),
    planifié: anchor('indigo')
  },
  statut: {
    ouvert: anchor('cobalt'),
    clos: anchor('emerald'),
    annulé: anchor('rose'),
    nouveau: anchor('teal')
  },
  degre_urgence: {
    urgent: anchor('crimson'),
    élevé: anchor('vermilion'),
    moyen: anchor('amber'),
    faible: anchor('emerald'),
    normal: anchor('stone')
  },
  type_affaire: {
    réclamation: anchor('crimson'),
    demande: anchor('cobalt'),
    incident: anchor('vermilion')
  }
}

const DEFAULT_SPLIT = { contextePercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE }
export const UI_SETTINGS_DEFAULTS: UiSettings = {
  window: { ...DEFAULT_WINDOW_BOUNDS },
  mascot: { ...DEFAULT_MASCOT_SETTINGS },
  insurance: resolveInsuranceSettings(),
  relocation: resolveRelocationSettings(),
  workflow: {
    ticketsOutputSplit: DEFAULT_SPLIT,
    aboutOutputSplit: DEFAULT_SPLIT
  },
  tickets: {
    table: {
      columnValueBadge: resolveColumnValueBadgeDefaults(),
      columnValues: TICKET_COLUMN_VALUES_DEFAULTS
    }
  }
}

export const isUiSettingsFileObject = isUiSettingsRecord

function collectDroppedKeys(raw: unknown, parsed: unknown, prefix = ''): string[] {
  if (!isUiSettingsRecord(raw)) return []
  const rec = isUiSettingsRecord(parsed) ? parsed : {}
  return Object.keys(raw).flatMap((k) => {
    const p = prefix ? `${prefix}.${k}` : k
    if (!(k in rec)) return [p]
    return isUiSettingsRecord(raw[k]) ? collectDroppedKeys(raw[k], rec[k], p) : []
  })
}
export function listDroppedUiSettingsKeys(raw: unknown): string[] {
  return collectDroppedKeys(raw, parseUiSettings(raw))
}

function pickParsed(
  source: Record<string, unknown>,
  parsers: Record<string, (v: unknown) => unknown>
) {
  return Object.fromEntries(
    Object.entries(parsers).flatMap(([k, fn]) => {
      if (!(k in source)) return []
      const parsed = fn(source[k])
      return parsed !== undefined ? [[k, parsed]] : []
    })
  )
}

function int(v: unknown) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined
}
function posInt(v: unknown) {
  const n = int(v)
  return n !== undefined && n > 0 ? n : undefined
}
export function clampMascotSize(size: number): number {
  return Math.min(Math.max(Math.round(size), MASCOT_SIZE_RANGE.min), MASCOT_SIZE_RANGE.max)
}
export function mascotWindowExtent(size: number): number {
  return Math.round((clampMascotSize(size) * MASCOT_VIEWBOX_SIZE) / 100)
}
export function clampSessionWindowSize(width: number, height: number) {
  return {
    width: Math.max(SESSION_WINDOW_MIN_SIZE.width, width),
    height: Math.max(SESSION_WINDOW_MIN_SIZE.height, height)
  }
}

export function parseWindowSettings(value: unknown): WindowSettings | undefined {
  if (!isUiSettingsRecord(value)) return undefined
  const res = pickParsed(value, {
    width: posInt,
    height: posInt,
    x: int,
    y: int
  }) as WindowSettings
  if (res.width !== undefined && res.height !== undefined) {
    Object.assign(res, clampSessionWindowSize(res.width, res.height))
  }
  return Object.keys(res).length > 0 ? res : undefined
}

const SECTION_PARSERS: Record<
  string,
  (v: Record<string, unknown>) => Record<string, unknown> | undefined
> = {
  window: parseWindowSettings,
  mascot: (v) =>
    pickParsed(v, {
      enabled: (x) => (typeof x === 'boolean' ? x : undefined),
      x: int,
      y: int,
      size: (x) => {
        const n = int(x)
        return n !== undefined ? clampMascotSize(n) : undefined
      },
      shape: parseMascotShape,
      color: parseMascotColor,
      badgeColor: parseMascotColor
    }),
  insurance: parseInsuranceSettings,
  relocation: parseRelocationSettings,
  workflow: (v) =>
    pickParsed(v, {
      ticketsOutputSplit: parseWorkflowTicketsOutputSplit,
      aboutOutputSplit: parseWorkflowTicketsOutputSplit
    }),
  tickets: (v) => {
    const table = isUiSettingsRecord(v['table'])
      ? pickParsed(v['table'], {
          columnOrder: parseColumnOrder,
          hiddenColumns: parseHiddenColumns,
          pinnedColumns: parsePinnedColumns,
          columnWidths: parseColumnWidths,
          columnFilters: parseColumnFilters,
          columnValueBadge: parseColumnValueBadgeDefaults,
          columnValues: (x) => parseColumnValues(x) ?? (isUiSettingsRecord(x) ? {} : undefined)
        })
      : undefined
    return table && Object.keys(table).length > 0 ? { table } : undefined
  }
}

export function resolveMascotSettings(
  settings?: UiSettings | null
): Required<Pick<MascotSettings, 'enabled' | 'size' | 'shape' | 'color' | 'badgeColor'>> &
  Pick<MascotSettings, 'x' | 'y'> {
  const m = settings?.mascot
  return {
    enabled: m?.enabled ?? DEFAULT_MASCOT_SETTINGS.enabled!,
    size: m?.size ?? DEFAULT_MASCOT_SETTINGS.size!,
    shape: m?.shape ?? DEFAULT_MASCOT_SETTINGS.shape!,
    color: m?.color ?? DEFAULT_MASCOT_SETTINGS.color!,
    badgeColor: m?.badgeColor ?? DEFAULT_MASCOT_SETTINGS.badgeColor!,
    x: m?.x,
    y: m?.y
  }
}

export function parseUiSettings(raw: unknown): Record<string, unknown> {
  if (!isUiSettingsRecord(raw)) return {}
  return Object.fromEntries(
    Object.entries(SECTION_PARSERS).flatMap(([k, fn]) => {
      const sec = isUiSettingsRecord(raw[k]) ? fn(raw[k]) : undefined
      return sec && Object.keys(sec).length > 0 ? [[k, sec]] : []
    })
  )
}

export function resolveUiSettingsFromRaw(raw: unknown): UiSettings {
  return mergeUiSettings(isUiSettingsRecord(raw) ? raw : {})
}

export function mergeUiSettings(user: Record<string, unknown>): UiSettings {
  const parsed = parseUiSettings(user) as UiSettings
  const table = parsed.tickets?.table
  return {
    window:
      parsed.window?.width !== undefined && parsed.window.height !== undefined
        ? parsed.window
        : { ...DEFAULT_WINDOW_BOUNDS },
    mascot: { ...DEFAULT_MASCOT_SETTINGS, ...parsed.mascot },
    tickets: {
      table: {
        ...table,
        columnValueBadge: resolveColumnValueBadgeDefaults(table?.columnValueBadge),
        columnValues: table?.columnValues ?? TICKET_COLUMN_VALUES_DEFAULTS
      }
    },
    workflow: {
      ticketsOutputSplit: parsed.workflow?.ticketsOutputSplit ?? DEFAULT_SPLIT,
      aboutOutputSplit: parsed.workflow?.aboutOutputSplit ?? DEFAULT_SPLIT
    },
    insurance: resolveInsuranceSettings(parsed.insurance),
    relocation: resolveRelocationSettings(parsed.relocation)
  }
}

export function buildFactoryUiSettingsDocument(): Record<string, unknown> {
  return {}
}
export function formatUiSettingsFileContent(doc: Record<string, unknown>): string {
  return `${JSON.stringify(doc, null, 2)}\n`
}
export const FACTORY_UI_SETTINGS_FILE_CONTENT = formatUiSettingsFileContent(
  buildFactoryUiSettingsDocument()
)
export const UI_SETTINGS_EXAMPLE = formatUiSettingsFileContent(UI_SETTINGS_DEFAULTS)
