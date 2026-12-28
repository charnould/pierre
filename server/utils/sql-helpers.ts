import { readDatastore } from './datastore-db'

export function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

export function asText(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

export function asNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export function resolveClientLeaseIds(clientId: string): string[] {
  const { db } = readDatastore()
  const cols = new Set(
    db
      .query<{ name: string }, []>('PRAGMA table_info("baux")')
      .all()
      .map((row) => row.name)
  )
  if (!cols.has('id_bail') || !cols.has('id_client')) return []
  return db
    .query<{ id_bail: string | null }, [string]>(
      'SELECT DISTINCT id_bail FROM baux WHERE id_client = ? AND id_bail IS NOT NULL'
    )
    .all(clientId)
    .map((row) => row.id_bail?.trim() ?? '')
    .filter((id) => id.length > 0)
}
