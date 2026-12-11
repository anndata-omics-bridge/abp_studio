import type { Column, Field, Filter, Resource, Row, Table, TableView, Value } from '../types.js'

// Stored tables as the bundle holds them: schema.sql names the tables and describes their
// columns. Pure: rows in, view descriptors out.

// A column with at most this many distinct values filters by a value list, others by text.
const LIST_FILTER_LIMIT = 40

/** One CSV column of a table schema.sql declares: its description, the comment ending its first
 * line, and whether it is NOT NULL. */
export interface SqlColumn { name: string; description: string; required: boolean }

/** One table schema.sql declares: the comment lines right above its CREATE TABLE, its CSV columns
 * in order, generated columns left out, and its primary key. */
export interface SqlTable { name: string; description: string; columns: SqlColumn[]; primaryKey: string[] }

/** A name as SQL writes it, quoted or not. */
function unquoted (name: string): string {
  return name.replace(/^"(.*)"$/, '$1')
}

/** A line's SQL and its trailing `--` comment. */
function splitComment (line: string): { code: string; comment: string } {
  const at = line.indexOf('--')
  return at === -1 ? { code: line, comment: '' } : { code: line.slice(0, at), comment: line.slice(at + 2).trim() }
}

const CREATE = /^CREATE TABLE\s+("?\w+"?)\s*\($/
const COLUMN = /^\s*("\w+"|\w+)\s+(TEXT|INTEGER|REAL|BLOB|ANY)\b/i
const PRIMARY_KEY = /^\s*PRIMARY KEY\s*\(([^)]*)\)/

/** The tables schema.sql declares, in its order. A line that starts with a name and a type starts a
 * column; a generated column is no CSV column. */
export function parseSchemaSql (sql: string): SqlTable[] {
  const tables: SqlTable[] = []
  const lines = sql.split('\n')
  for (const [at, line] of lines.entries()) {
    const created = CREATE.exec(line.trim())
    if (created === null) continue
    const above: string[] = []
    for (let back = at - 1; back >= 0 && (lines[back] ?? '').startsWith('--'); back -= 1) above.unshift(splitComment(lines[back] ?? '').comment)
    const table: SqlTable = { name: unquoted(created[1] ?? ''), description: above.join(' '), columns: [], primaryKey: [] }
    for (const body of lines.slice(at + 1)) {
      if (body.startsWith(')')) break
      const { code, comment } = splitComment(body)
      const key = PRIMARY_KEY.exec(code)
      if (key !== null) {
        table.primaryKey = (key[1] ?? '').split(',').map(name => unquoted(name.trim()))
        continue
      }
      const column = COLUMN.exec(code)
      if (column === null || /\bGENERATED\b/i.test(code)) continue
      const name = unquoted(column[1] ?? '')
      table.columns.push({ name, description: comment, required: /\bNOT NULL\b/i.test(code) })
      if (/\bPRIMARY KEY\b/i.test(code)) table.primaryKey = [name]
    }
    tables.push(table)
  }
  if (tables.length === 0) throw new Error('schema.sql declares no tables')
  return tables
}

/** Each primary-key column's mark: `[PK]` for a one-column primary key, `[K]` for a column of a
 * primary key of several; none for other columns. */
export function keyMarks (primaryKey: string[]): Map<string, string> {
  return new Map(primaryKey.map(column => [column, primaryKey.length === 1 ? '[PK]' : '[K]']))
}

/** The stored tables schema.sql declares, in its order, each a CSV file of its name, with each
 * column's description and key mark. */
export function parseResources (sql: string): Resource[] {
  return parseSchemaSql(sql).map(({ name, description, columns, primaryKey }) => {
    const marks = keyMarks(primaryKey)
    return {
      name,
      path: `${name}.csv`,
      description,
      fields: columns.map(column => {
        const mark = marks.get(column.name)
        return { name: column.name, description: column.description, ...(mark === undefined ? {} : { mark }) }
      })
    }
  })
}

/** The slots a field of a level lives in, as entry ids name them. */
export const LOCATIONS = ['obs', 'var', 'layers', 'varm']

// APB's levels from protein down; a level not listed follows them in first-seen order.
const LEVEL_ORDER = ['protein', 'peptide', 'peptidoform', 'peptidoform_ion', 'peptidoform_fragment']

/** The levels the rows name, protein first; `*`, every level, is no level of its own. */
export function levelsOf (rows: Row[]): string[] {
  const named = [...new Set(rows.map(row => cellText(row.level)))].filter(level => level !== '' && level !== '*')
  const rank = (level: string): number => {
    const at = LEVEL_ORDER.indexOf(level)
    return at === -1 ? LEVEL_ORDER.length : at
  }
  return named.sort((one, other) => rank(one) - rank(other))
}

/** A row's level and slot: its own `level` and `slot` columns, or for a fields.csv or
 * key_locations.csv row the two halves of its location, `<level>/<slot>`. */
function placeOf (row: Row): { level: string; location: string } {
  if ('level' in row) return { level: cellText(row.level), location: cellText(row.slot) }
  const [level = '', location = ''] = cellText(row.location).split('/')
  return { level, location }
}

/** The rows a filter chooses: of its set, on its level or on every level (`*`), in its
 * slot; an empty choice keeps every row. */
export function chosen (rows: Row[], filter: Filter): Row[] {
  return rows.filter(row => {
    const { level, location } = placeOf(row)
    return (filter.set === '' || row.set === filter.set) &&
      (filter.level === '' || level === filter.level || level === '*') &&
      (filter.location === '' || location === filter.location)
  })
}

/** One cell as text: lists joined by `; `, missing values empty. */
export function cellText (value: Value | undefined): string {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return value.map(cellText).join('; ')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** Rows as apb-catalog-ts returns them, with their columns in first-seen order. */
export function tableOf (rows: Row[]): Table {
  const columns: string[] = []
  for (const row of rows) {
    for (const column of Object.keys(row)) if (!columns.includes(column)) columns.push(column)
  }
  return { columns, rows }
}

function columnsOf (table: Table, fields: Field[]): Column[] {
  const descriptions = new Map(fields.map(field => [field.name, field.description]))
  const marks = new Map(fields.map(field => [field.name, field.mark]))
  return table.columns.map(field => {
    const distinct = new Set(table.rows.map(row => cellText(row[field])))
    const mark = marks.get(field)
    return {
      field,
      title: mark === undefined ? field : `${field} ${mark}`,
      tooltip: descriptions.get(field) ?? '',
      filter: distinct.size <= LIST_FILTER_LIMIT ? 'list' : 'input'
    }
  })
}

/** One table to show, its header tooltips from the column descriptions given. */
export function tableView (key: string, title: string, description: string, table: Table, fields: Field[] = []): TableView {
  const legend = fields.filter(field => field.description !== '' && table.columns.includes(field.name))
  return { key, title, description, columns: columnsOf(table, fields), rows: table.rows, legend }
}

/** One stored table, the rows the filter chooses, columns as stored; the filter chooses only
 * what the table's columns hold. */
export function storedView (resource: Resource, table: Table, filter: Filter): TableView {
  const has = (column: string): boolean => table.columns.includes(column)
  const rows = chosen(table.rows, {
    set: has('set') ? filter.set : '',
    level: has('level') || has('location') ? filter.level : '',
    location: has('location') ? filter.location : ''
  })
  return tableView(resource.name, resource.path, resource.description, { columns: table.columns, rows }, resource.fields)
}
