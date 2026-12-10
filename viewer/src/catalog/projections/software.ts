import type { Row, Table } from '../types.js'
import { cellText } from './tables.js'

// The software versions APB2 supports: each row of versions.csv with every level the
// catalog_table rows name for it, as the catalog derives them, joined with the rows that
// name the same software, pattern and level.

// What the chosen software version and level already say about each of its entries.
const CHOSEN = ['source', 'version', 'software_version_pattern', 'level']

function names (entry: Row, level: Row): boolean {
  return entry.source === level.software &&
    entry.software_version_pattern === level.software_version_pattern &&
    entry.level === level.level
}

/** How many distinct fields the entries name: a layer or column several sets catalog counts once. */
export function fieldCount (entries: Row[]): number {
  return new Set(entries.map(entry => [entry.slot, entry.table, entry.name].map(cellText).join('/'))).size
}

/** Each software version's levels, as every set's entries name them, with the number of
 * distinct fields the chosen entries name on each. */
export function softwareList (versions: Table, every: Row[], chosen: Row[]): Table {
  const rows: Row[] = []
  for (const version of versions.rows) {
    const named = every.filter(entry => entry.source === version.software && entry.software_version_pattern === version.software_version_pattern)
    for (const level of new Set(named.map(entry => entry.level))) {
      const row = { ...version, level }
      rows.push({ ...row, fields: fieldCount(chosen.filter(entry => names(entry, row))) })
    }
  }
  return { columns: [...versions.columns, 'level', 'fields'], rows }
}

/** The entries behind one software version and level's field count, one row per set and field,
 * without the columns the version and level fix or none of them fills. */
export function versionEntries (entries: Table, level: Row): Table {
  const rows = entries.rows.filter(entry => names(entry, level))
  const columns = entries.columns.filter(column => !CHOSEN.includes(column) && rows.some(row => cellText(row[column]) !== ''))
  return { columns, rows }
}
