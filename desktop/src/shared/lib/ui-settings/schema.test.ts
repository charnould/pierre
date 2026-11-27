import { describe, expect, it } from 'bun:test'

import { clearColumnValueStyles } from './column-value-palette'
import {
  AUTOMATIONS_SPLIT_DEFAULT_LIST,
  DEFAULT_HOME_SETTINGS,
  DEFAULT_MASCOT_SETTINGS,
  DEFAULT_WINDOW_BOUNDS,
  HOME_EXCERPT_RANGE,
  listDroppedUiSettingsKeys,
  LOGIN_WINDOW_BOUNDS,
  MASCOT_SIZE_RANGE,
  mergeUiSettings,
  parseUiSettings,
  resolveHomeSettings,
  resolveTicketColumnLabel,
  resolveUiSettingsFromRaw,
  SESSION_WINDOW_MIN_SIZE,
  TICKET_COLUMN_VALUES_DEFAULTS,
  UI_SETTINGS_DEFAULTS,
  UI_SETTINGS_EXAMPLE,
  UPDATES_SPLIT_DEFAULT_LIST,
  WORKFLOW_SPLIT_DEFAULT_CONTEXTE
} from './schema'

describe('parseUiSettings', () => {
  it.each<[string, unknown, Record<string, unknown>]>([
    ['null input', null, {}],
    ['string input', 'nope', {}],
    ['unknown top-level key with empty tickets', { sidebar: { collapsed: true }, tickets: {} }, {}],
    [
      'unknown top-level key alongside valid tickets',
      {
        markdown: { panelSplit: { listPercent: 36 } },
        tickets: { table: { columnOrder: ['id_reclamation'] } }
      },
      { tickets: { table: { columnOrder: ['id_reclamation'] } } }
    ],
    [
      'unknown nested keys and retired table fields',
      {
        tickets: { table: { columnOrder: ['motif'], pageSize: 50, legacyKey: 'drop-me' } },
        workflow: { ticketsOutputSplit: { contextePercent: 30 }, extra: true }
      },
      {
        tickets: { table: { columnOrder: ['motif'] } },
        workflow: { ticketsOutputSplit: { contextePercent: 30 } }
      }
    ],
    [
      'tickets.table.columnValues',
      {
        tickets: {
          table: {
            columnValues: {
              degre_urgence: {
                urgent: { bgColor: '#FF0033', textColor: '#991B1B' },
                ignored: 1
              }
            }
          }
        }
      },
      {
        tickets: {
          table: {
            columnValues: {
              degre_urgence: { urgent: { bgColor: '#FF0033', textColor: '#991B1B' } }
            }
          }
        }
      }
    ],
    [
      'workflow.ticketsOutputSplit invalid-only',
      { workflow: { ticketsOutputSplit: { extra: true } } },
      {}
    ],
    [
      'workflow.ticketsOutputSplit valid',
      { workflow: { ticketsOutputSplit: { contextePercent: 30, extra: true } } },
      { workflow: { ticketsOutputSplit: { contextePercent: 30 } } }
    ],
    [
      'workflow.aboutOutputSplit out of range',
      { workflow: { aboutOutputSplit: { contextePercent: 10 } } },
      {}
    ],
    [
      'workflow.aboutOutputSplit valid',
      { workflow: { aboutOutputSplit: { contextePercent: 35, extra: true } } },
      { workflow: { aboutOutputSplit: { contextePercent: 35 } } }
    ],
    [
      'tickets.table.columnLabels',
      { tickets: { table: { columnLabels: { id_reclamation: "N° d'affaire", ignored: 42 } } } },
      { tickets: { table: { columnLabels: { id_reclamation: "N° d'affaire" } } } }
    ],
    [
      'window bounds clamped to minimum',
      { window: { width: 200, height: 300, x: 10.5, y: -5, extra: true } },
      {
        window: {
          width: SESSION_WINDOW_MIN_SIZE.width,
          height: SESSION_WINDOW_MIN_SIZE.height,
          x: 11,
          y: -5
        }
      }
    ],
    ['invalid window values', { window: { width: 'wide', height: null } }, {}],
    [
      'mascot size clamped to max',
      { mascot: { size: 500 } },
      { mascot: { size: MASCOT_SIZE_RANGE.max } }
    ],
    [
      'mascot size clamped to min',
      { mascot: { size: 10 } },
      { mascot: { size: MASCOT_SIZE_RANGE.min } }
    ],
    [
      'invalid mascot shape with valid hex colour',
      { mascot: { shape: 'star', color: '#ff00ff' } },
      { mascot: { color: '#ff00ff' } }
    ],
    ['invalid mascot colour', { mascot: { color: 'magenta' } }, {}],
    [
      'retired mascot shape with valid hex colour',
      { mascot: { shape: 'blob', color: '#5b8c5a' } },
      { mascot: { color: '#5b8c5a' } }
    ],
    [
      'known mascot shape, body colour, and badge colour',
      { mascot: { shape: 'goutte', color: '#5b8c5a', badgeColor: '#2496e8' } },
      { mascot: { shape: 'goutte', color: '#5b8c5a', badgeColor: '#2496e8' } }
    ],
    ['valid home excerpt section', { home: { mine: 8, extra: true } }, { home: { mine: 8 } }],
    [
      'home excerpts clamped to 2–20',
      { home: { notifications: 4, mine: 30, delegated: 10.4, activities: 0 } },
      { home: { notifications: 4, mine: 20, delegated: 10, activities: 2 } }
    ],
    ['invalid home section', { home: { notifications: 'many' } }, {}]
  ])('normalizes %s', (_label, input, expected) => {
    expect(parseUiSettings(input)).toEqual(expected)
  })

  it('round-trips the typed example document', () => {
    const parsed = JSON.parse(UI_SETTINGS_EXAMPLE) as Record<string, unknown>
    expect(parseUiSettings(parsed)).toEqual(parsed)
  })
})

describe('listDroppedUiSettingsKeys', () => {
  it('reports unknown and invalid paths', () => {
    expect(
      listDroppedUiSettingsKeys({
        sidebar: { collapsed: true },
        tickets: { table: { columnOrder: ['motif'], pageSize: 50 } },
        workflow: { ticketsOutputSplit: { contextePercent: 30, extra: true } }
      })
    ).toEqual(['sidebar', 'tickets.table.pageSize', 'workflow.ticketsOutputSplit.extra'])
  })

  it('is empty for a valid document', () => {
    expect(listDroppedUiSettingsKeys(JSON.parse(UI_SETTINGS_EXAMPLE) as unknown)).toEqual([])
  })
})

describe('mergeUiSettings', () => {
  it('falls back to default window size when window section is missing', () => {
    expect(mergeUiSettings({})).toMatchObject({
      window: { ...DEFAULT_WINDOW_BOUNDS }
    })
  })

  it('falls back to default mascot settings when the section is missing', () => {
    expect(mergeUiSettings({})).toMatchObject({
      mascot: { ...DEFAULT_MASCOT_SETTINGS }
    })
  })

  it('falls back to default home excerpts when the section is missing', () => {
    expect(mergeUiSettings({})).toMatchObject({
      home: { ...DEFAULT_HOME_SETTINGS }
    })
    expect(resolveHomeSettings(undefined)).toEqual(DEFAULT_HOME_SETTINGS)
    expect(HOME_EXCERPT_RANGE).toEqual({ min: 2, max: 20, default: 10 })
  })

  it('merges a partial home section onto the defaults', () => {
    expect(mergeUiSettings({ home: { mine: 12 } }).home).toEqual({
      notifications: 10,
      mine: 12,
      delegated: 10,
      activities: 10
    })
  })

  it('preserves mascot enabled and position', () => {
    expect(
      mergeUiSettings({
        mascot: { enabled: false, x: 40, y: 80 }
      })
    ).toMatchObject({
      mascot: { enabled: false, x: 40, y: 80 }
    })
  })

  it('falls back to default panel splits when sections are missing', () => {
    expect(mergeUiSettings({})).toMatchObject({
      workflow: {
        ticketsOutputSplit: { contextePercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE },
        aboutOutputSplit: { contextePercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE }
      },
      automations: { panelSplit: { listPercent: AUTOMATIONS_SPLIT_DEFAULT_LIST } },
      updates: { panelSplit: { listPercent: UPDATES_SPLIT_DEFAULT_LIST } }
    })
  })

  it('merges tickets and about workflow splits independently', () => {
    expect(
      mergeUiSettings({
        workflow: {
          ticketsOutputSplit: { contextePercent: 40 },
          aboutOutputSplit: { contextePercent: 55 }
        }
      }).workflow
    ).toEqual({
      ticketsOutputSplit: { contextePercent: 40 },
      aboutOutputSplit: { contextePercent: 55 }
    })
  })

  it('merges defaults with user overrides', () => {
    expect(
      mergeUiSettings({
        tickets: {
          table: {
            columnLabels: {
              motif: 'Motif'
            }
          }
        }
      })
    ).toMatchObject({
      tickets: {
        table: {
          columnLabels: {
            motif: 'Motif'
          }
        }
      }
    })
  })

  it('drops unknown keys while filling known defaults', () => {
    const merged = mergeUiSettings({ chat: { fontSize: 14 } })
    expect((merged as Record<string, unknown>).chat).toBeUndefined()
    expect(merged.tickets?.table?.columnLabels).toEqual(
      UI_SETTINGS_DEFAULTS.tickets!.table!.columnLabels
    )
  })
})

describe('ticket columnValues defaults', () => {
  it('mergeUiSettings applies the default badge colours on a fresh install', () => {
    expect(mergeUiSettings({}).tickets?.table?.columnValues).toEqual(TICKET_COLUMN_VALUES_DEFAULTS)
  })

  it('mergeUiSettings keeps the user colours instead of the defaults', () => {
    const merged = mergeUiSettings({
      tickets: {
        table: {
          columnValues: {
            statut: { ouvert: { bgColor: '#111111', textColor: '#222222' } }
          }
        }
      }
    })
    expect(merged.tickets?.table?.columnValues).toEqual({
      statut: { ouvert: { bgColor: '#111111', textColor: '#222222' } }
    })
  })

  it('resolveUiSettingsFromRaw applies the defaults, so they reach the renderer', () => {
    expect(resolveUiSettingsFromRaw({}).tickets?.table?.columnValues).toEqual(
      TICKET_COLUMN_VALUES_DEFAULTS
    )
  })

  it('keeps a cleared column cleared while the other columns stay styled', () => {
    // `clearColumnValueStyles` drops the column's key and leaves the rest in place.
    const cleared = clearColumnValueStyles(TICKET_COLUMN_VALUES_DEFAULTS, 'statut')
    const columnValues = mergeUiSettings({ tickets: { table: { columnValues: cleared } } }).tickets
      ?.table?.columnValues

    expect(columnValues?.statut).toBeUndefined()
    expect(columnValues?.avancement).toEqual(TICKET_COLUMN_VALUES_DEFAULTS.avancement)
  })

  it('laisse le dernier badge effacé effacé au lieu de rappeler les défauts', () => {
    const columnValues = mergeUiSettings({ tickets: { table: { columnValues: {} } } }).tickets
      ?.table?.columnValues

    expect(columnValues).toEqual({})
  })

  it('distingue une carte vide explicite d’une installation neuve', () => {
    expect(
      resolveUiSettingsFromRaw({ tickets: { table: { columnValues: {} } } }).tickets?.table
        ?.columnValues
    ).toEqual({})
    expect(
      resolveUiSettingsFromRaw({ tickets: { table: {} } }).tickets?.table?.columnValues
    ).toEqual(TICKET_COLUMN_VALUES_DEFAULTS)
  })

  it('conserve la carte vide à l’écriture, sinon elle se relit en installation neuve', () => {
    // `parseUiSettings` est le normaliseur du chemin d'écriture : s'il supprime la
    // clé, le choix de l'utilisateur n'atteint jamais le disque.
    const written = parseUiSettings({ tickets: { table: { columnValues: {} } } })
    const writtenTickets = written['tickets'] as Record<string, Record<string, unknown>>

    expect(writtenTickets['table']?.['columnValues']).toEqual({})
    expect(resolveUiSettingsFromRaw(written).tickets?.table?.columnValues).toEqual({})
  })

  it('efface les quatre colonnes une à une sans que les défauts ne reviennent', () => {
    let columnValues = TICKET_COLUMN_VALUES_DEFAULTS
    for (const column of ['statut', 'avancement', 'degre_urgence', 'type_affaire']) {
      columnValues = clearColumnValueStyles(columnValues, column)
      const persisted = parseUiSettings({ tickets: { table: { columnValues } } })
      columnValues = resolveUiSettingsFromRaw(persisted).tickets?.table?.columnValues ?? {}
    }

    expect(columnValues).toEqual({})
  })
})

describe('resolveTicketColumnLabel', () => {
  it('uses the business dictionary then humanizes an unknown field', () => {
    expect(resolveTicketColumnLabel('motif')).toBe('Motif')
    expect(resolveTicketColumnLabel('champ_personnalise')).toBe('Champ personnalise')
  })

  it('returns a custom label when configured', () => {
    expect(
      resolveTicketColumnLabel('motif', {
        tickets: {
          table: {
            columnLabels: {
              motif: 'Motif de réclamation'
            }
          }
        }
      })
    ).toBe('Motif de réclamation')
  })
})

describe('LOGIN_WINDOW_BOUNDS', () => {
  it('stays compact and independent from the connected session minimum', () => {
    expect(LOGIN_WINDOW_BOUNDS.width).toBe(400)
    expect(LOGIN_WINDOW_BOUNDS.width).toBeLessThan(SESSION_WINDOW_MIN_SIZE.width)
    expect(LOGIN_WINDOW_BOUNDS.height).toBeLessThan(SESSION_WINDOW_MIN_SIZE.height)
    expect(LOGIN_WINDOW_BOUNDS.height).toBeLessThan(DEFAULT_WINDOW_BOUNDS.height)
    expect(LOGIN_WINDOW_BOUNDS.height).toBe(543)
  })
})
