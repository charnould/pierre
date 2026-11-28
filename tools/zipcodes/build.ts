// Builds the knowledge zipcodes.csv from the latest open official sources.
// bun tools/zipcodes/build.ts [--offline]

import { csvField } from '../../shared/csv'
import { type ZipcodeCsvRow, ZIPCODES_COLUMNS } from '../../shared/zipcodes'
import { buildRows } from './resolve'
import { downloadSources, INSTALLED, requireFile, SOURCE_PATHS, writeAtomic } from './sources'
import { validateRows } from './validate'

export const encodeRows = (rows: readonly ZipcodeCsvRow[]): Uint8Array => {
  const lines = [
    ZIPCODES_COLUMNS.join(';'),
    ...rows.map((row) => ZIPCODES_COLUMNS.map((column) => csvField(row[column])).join(';'))
  ]
  return new TextEncoder().encode(`\uFEFF${lines.join('\n')}\n`)
}

const main = async (): Promise<void> => {
  const offline = process.argv.includes('--offline')
  const unexpected = process.argv.slice(2).filter((argument) => argument !== '--offline')
  if (unexpected.length > 0) throw new Error(`unknown argument ${unexpected.join(' ')}`)

  if (offline) {
    await Promise.all(SOURCE_PATHS.map(requireFile))
    console.log('offline   sources/')
  } else {
    await downloadSources()
  }

  const rows = await buildRows()
  const { rowCount, postalCodeCount } = validateRows(rows)
  const bytes = encodeRows(rows)
  await writeAtomic(INSTALLED, bytes)
  console.log(`installed ${rowCount} rows, ${postalCodeCount} postal codes → ${INSTALLED}`)
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
