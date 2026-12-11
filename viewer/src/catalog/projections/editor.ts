// The catalog editor, a demo: the stored tables held as editable rows of text, checked against the
// primary keys and NOT NULL columns schema.sql declares, and written back as CSV files in a zip;
// apb-catalog's loader checks everything else. Pure: no DOM.

import type { TableState } from '../types.js'
import { keyMarks, parseSchemaSql } from './tables.js'

export type Cells = Record<string, string>

/** One row being edited; `id` stays the same while its cells change. */
export interface DraftRow { id: number; cells: Cells }

/** One stored table's shape, as schema.sql declares it. */
export interface Schema {
  name: string
  path: string
  columns: string[]
  primaryKey: string[]
  /** Columns schema.sql marks NOT NULL: a row must fill them. */
  required: string[]
  /** Each primary-key column's mark, as the stored tables show it: `[PK]`, `[K]`. */
  marks: Record<string, string>
  /** What each column holds. */
  descriptions: Record<string, string>
}

/** Something a cell lacks or breaks. `broken`: a repeated primary key or an empty primary-key
 * cell; the tables would not load. `incomplete`: an empty required cell that describes, or a basis
 * not yet saying what the value means; they load, but say too little. */
export interface Problem { table: string; id: number; column: string; message: string; level: 'broken' | 'incomplete' }

/** A file of a saved zip. */
export interface DraftFile { name: string; text: string }

/** The tables written from APB2's rules, shown but never edited. */
export const READ_ONLY = ['versions']

/** The columns one APB2 rule level writes, from the rules bundle's levels.json, and for each
 * name, as `<layer or table>/<column>`, the vendor column it is read from and the rule's note on it. */
export interface RuleColumns {
  software: string
  pattern: string
  level: string
  layers: string[]
  obs: string[]
  var: string[]
  details: Record<string, { source: string; note: string }>
}

/** Every rule level's columns: its layers, and its obs and var columns with their key columns. */
export function parseRuleLevels (bundle: unknown): RuleColumns[] {
  const levels = isRecord(bundle) && Array.isArray(bundle.levels) ? bundle.levels : []
  const named = (list: unknown): string[] => (Array.isArray(list) ? list : []).filter(isRecord).map(item => String(item.name))
  return levels.filter(isRecord).flatMap(level => (Array.isArray(level.declarations) ? level.declarations : []).filter(isRecord).map(entry => {
    const declared = isRecord(entry.declaration) ? entry.declaration : {}
    const columns = isRecord(declared.columns) ? declared.columns : {}
    const axis = isRecord(declared.axis) ? declared.axis : {}
    const measurements = isRecord(declared.measurements) ? declared.measurements : {}
    const details: Record<string, { source: string; note: string }> = {}
    const described = (list: unknown, name: (column: string) => string): void => {
      for (const item of (Array.isArray(list) ? list : []).filter(isRecord)) {
        details[name(String(item.name))] = {
          source: typeof item.source === 'string' ? item.source : '',
          note: typeof item.note === 'string' ? item.note : ''
        }
      }
    }
    described(measurements.layers, layer => `${layer}/-`)
    described(columns.obs, column => `-/${column}`)
    described(columns.var, column => `-/${column}`)
    return {
      software: String(declared.software_name),
      pattern: String(declared.software_version_pattern),
      level: String(declared.quantification_level),
      layers: named(measurements.layers),
      obs: [...names(axis.obs_keys), ...named(columns.obs)],
      var: [...names(axis.var_keys), ...named(columns.var)],
      details
    }
  }))
}

/** The start of a basis for a field read from a vendor column: the column and the rule's note,
 * ending in `:`, where the reviewer adds what the value means; empty for a column read by a
 * pattern, as wide tables' per-run columns are, with no note either. */
export function basisStart (detail: { source: string; note: string }): string {
  const source = detail.source.startsWith('^') ? '' : detail.source
  const text = [source, detail.note === '' ? '' : `(${detail.note})`].filter(part => part !== '').join(' ')
  return text === '' ? '' : `${text}:`
}

// A location is `<level>/<slot>`; `*` is every level, which app and annotation fields use.
const LEVELS = ['protein', 'peptide', 'peptidoform', 'peptidoform_ion', 'peptidoform_fragment', '*']
const ATTRIBUTES = ['layers', 'var', 'obs', 'varm']

// How strongly a set's consumers need a key at a location.
const REQUIREMENTS = ['required', 'recommended', 'optional']

function isRecord (value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function names (value: unknown): string[] {
  if (typeof value === 'string') return [value]
  return Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : []
}

/** Every stored table's shape, from schema.sql. */
export function parseSchemas (sql: string): Schema[] {
  return parseSchemaSql(sql).map(({ name, columns, primaryKey }) => ({
    name,
    path: `${name}.csv`,
    columns: columns.map(column => column.name),
    primaryKey,
    required: columns.filter(column => column.required).map(column => column.name),
    marks: Object.fromEntries(keyMarks(primaryKey)),
    descriptions: Object.fromEntries(columns.map(column => [column.name, column.description]))
  }))
}

const sortText = (values: Iterable<string>): string[] => [...new Set(values)].sort((one, other) => one.localeCompare(other))

/** The catalog's tables as rows being edited: added, changed and removed in memory, until saved. */
export class CatalogDraft {
  readonly schemas: Schema[]
  readonly #rows = new Map<string, DraftRow[]>()
  #next = 0
  /** Whether anything changed since the tables were loaded. */
  edited = false
  /** The columns APB2's rules write, for the names a fields.csv row may map; none until loaded. */
  rules: RuleColumns[] = []

  constructor (schemas: Schema[], tables: Map<string, Cells[]>) {
    this.schemas = schemas
    for (const schema of schemas) {
      this.#rows.set(schema.name, (tables.get(schema.name) ?? []).map(cells => this.#row(schema, cells)))
    }
  }

  #row (schema: Schema, cells: Cells): DraftRow {
    this.#next += 1
    return { id: this.#next, cells: Object.fromEntries(schema.columns.map(column => [column, cells[column] ?? ''])) }
  }

  schema (table: string): Schema {
    const found = this.schemas.find(schema => schema.name === table)
    if (!found) throw new Error(`No catalog table ${table}`)
    return found
  }

  /** A table's rows, of one set when it has a `set` column and a set is given. */
  rows (table: string, set = ''): DraftRow[] {
    const rows = this.#rows.get(table) ?? []
    return set === '' || !this.schema(table).columns.includes('set') ? rows : rows.filter(row => row.cells.set === set)
  }

  /** The sets `sets.csv` names now. */
  sets (): string[] {
    return this.rows('sets').map(row => row.cells.set ?? '').filter(set => set !== '')
  }

  /** A new empty row, in the set given where the table has a `set` column. */
  add (table: string, set = ''): DraftRow {
    const schema = this.schema(table)
    const row = this.#row(schema, schema.columns.includes('set') ? { set } : {})
    this.#rows.get(table)?.push(row)
    this.edited = true
    return row
  }

  /** One row, by its id. */
  row (table: string, id: number): DraftRow {
    const row = this.rows(table).find(found => found.id === id)
    if (!row) throw new Error(`No row ${id} in ${table}`)
    return row
  }

  /** Change one cell; a fields.csv row naming a field with an empty basis gets the start of one
   * from the rule. */
  update (table: string, id: number, column: string, value: string): void {
    const row = this.row(table, id)
    row.cells[column] = value
    if (table === 'fields' && column === 'name' && (row.cells.basis ?? '') === '') {
      const detail = this.#declared(row.cells).map(rule => rule.details[value]).find(found => found !== undefined)
      if (detail !== undefined) row.cells.basis = basisStart(detail)
    }
    this.edited = true
  }

  /** The rule levels a fields.csv row's source, version and level name; `*` names every one. */
  #declared (cells: Cells): RuleColumns[] {
    const [software = '', version = ''] = (cells.source ?? '').split('/')
    const level = (cells.location ?? '').split('/')[0] ?? ''
    const patterns = new Set(this.rows('versions')
      .filter(row => row.cells.software === software && (version === '*' || row.cells.version === version))
      .map(row => row.cells.software_version_pattern ?? ''))
    return this.rules.filter(rule => rule.software === software && patterns.has(rule.pattern) && (level === '*' || rule.level === level))
  }

  remove (table: string, id: number): void {
    this.#rows.set(table, this.rows(table).filter(row => row.id !== id))
    this.edited = true
  }

  /** Every editable table emptied, to start a catalog from nothing. */
  clear (): void {
    for (const schema of this.schemas) if (!READ_ONLY.includes(schema.name)) this.#rows.set(schema.name, [])
    this.edited = true
  }

  /** What a cell may hold, for a dropdown: the sets for a `set` cell; the set's keys for a `key`
   * cell; the requirements for a `requirement` cell; for a fields.csv `location` the locations
   * key_locations.csv gives the row's key, else every level and slot; a `source` offers each
   * `versions.csv` label, `*`, and the producer of the row's set; a fields.csv `name` the names
   * the rule writes there. Null for free text. */
  choices (table: string, cells: Cells, column: string): string[] | null {
    if (column === 'set' && table !== 'sets') return this.sets()
    if (column === 'key' && table !== 'keys') {
      return sortText(this.rows('keys', cells.set ?? '').map(row => row.cells.key ?? '').filter(key => key !== ''))
    }
    if (column === 'requirement') return REQUIREMENTS
    if (table === 'fields' && column === 'name') return this.#names(cells)
    if (table === 'fields' && column === 'evidence_url') {
      const source = (cells.source ?? '').split('/')[0] ?? ''
      return sortText(this.rows('fields')
        .filter(row => source === '' || (row.cells.source ?? '').split('/')[0] === source)
        .map(row => row.cells.evidence_url ?? '')
        .filter(url => url !== ''))
    }
    if (column === 'source') {
      const labels = this.rows('versions').flatMap(row => [`${row.cells.software ?? ''}/${row.cells.version ?? ''}`, `${row.cells.software ?? ''}/*`])
      const producers = this.rows('sets', cells.set ?? '').map(row => row.cells.producer ?? '').filter(producer => producer !== '').map(producer => `${producer}/*`)
      return sortText([...labels, ...producers, ...this.rows(table).map(row => row.cells.source ?? '')].filter(label => label !== ''))
    }
    if (column === 'location') {
      const placed = table === 'fields'
        ? this.rows('key_locations', cells.set ?? '').filter(row => (cells.key ?? '') === '' || row.cells.key === cells.key).map(row => row.cells.location ?? '')
        : []
      return placed.length > 0 ? sortText(placed) : LEVELS.flatMap(level => ATTRIBUTES.map(attribute => `${level}/${attribute}`))
    }
    return null
  }

  /** The names a fields.csv row may map, as `<layer or table>/<column>`: the layers, or the obs or var
   * columns, APB2's rules write for the row's source, version and level (`*` every version or
   * level), and the names other rows already map there. */
  #names (cells: Cells): string[] {
    const attribute = (cells.location ?? '').split('/')[1] ?? ''
    const declared = this.#declared(cells)
    const written = attribute === 'layers'
      ? declared.flatMap(rule => rule.layers.map(layer => `${layer}/-`))
      : attribute === 'var' || attribute === 'obs' ? declared.flatMap(rule => rule[attribute].map(column => `-/${column}`)) : []
    const mapped = this.rows('fields').filter(row => row.cells.source === cells.source && row.cells.location === cells.location).map(row => row.cells.name ?? '')
    return sortText([...written, ...mapped].filter(name => name !== ''))
  }

  /** What every row lacks or breaks; see {@link Problem}. An empty cell is checked only if
   * required. */
  problems (): Problem[] {
    const problems: Problem[] = []
    for (const schema of this.schemas) {
      const seen = new Set<string>()
      for (const row of this.rows(schema.name)) {
        const found = (column: string, message: string, level: Problem['level'] = 'broken'): void => {
          problems.push({ table: schema.name, id: row.id, column, message, level })
        }
        const key = JSON.stringify(schema.primaryKey.map(column => row.cells[column] ?? ''))
        if (schema.primaryKey.length > 0 && seen.has(key)) found(schema.primaryKey[0] ?? '', `repeats the primary key ${schema.primaryKey.join(', ')} of another row`)
        seen.add(key)
        if (schema.name === 'fields' && (row.cells.basis ?? '').trim().endsWith(':')) {
          found('basis', 'basis says where the value is read from; add what it means after the colon', 'incomplete')
        }
        for (const column of schema.required) {
          if ((row.cells[column] ?? '') !== '') continue
          const keyed = schema.primaryKey.includes(column)
          found(column, keyed ? `${column} is empty; a primary-key column needs a value` : `${column} is empty; schema.sql requires it`, keyed ? 'broken' : 'incomplete')
        }
      }
    }
    return problems
  }

  /** Each table's state: `broken` if a row breaks something, `incomplete` if a row only lacks a
   * required description, else `complete`. */
  states (): Record<string, TableState> {
    const problems = this.problems()
    return Object.fromEntries(this.schemas.map(({ name }) => {
      const levels = new Set(problems.filter(problem => problem.table === name).map(problem => problem.level))
      return [name, levels.has('broken') ? 'broken' : levels.has('incomplete') ? 'incomplete' : 'complete']
    }))
  }

  /** The tables as CSV files: every table for every set, or for one set only the tables with a
   * `set` column, holding its rows, as a plugin package's folder holds them. */
  files (set = ''): DraftFile[] {
    return this.schemas
      .filter(schema => set === '' || schema.columns.includes('set'))
      .map(schema => ({ name: schema.path, text: csvText(schema.columns, this.rows(schema.name, set).map(row => row.cells)) }))
  }
}

/** One CSV cell, quoted as Python's csv module quotes: where it holds a comma, a quote or a line break. */
function csvCell (value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

/** A table as CSV text, header first, each line ending in `\n`. */
export function csvText (columns: string[], rows: Cells[]): string {
  return [columns, ...rows.map(cells => columns.map(column => cells[column] ?? ''))]
    .map(line => `${line.map(csvCell).join(',')}\n`).join('')
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index
  for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xEDB88320 ^ (crc >>> 1) : crc >>> 1
  return crc >>> 0
})

function crc32 (bytes: Uint8Array): number {
  let crc = 0xFFFFFFFF
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xFF] ?? 0) ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}

// DOS date of 1980-01-01 at 00:00, the earliest a zip records; saved files carry no time.
const DOS_DATE = (1 << 5) | 1

/** Files as one zip archive, stored uncompressed, names in UTF-8. */
export function zipFiles (files: DraftFile[]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder()
  const local: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const file of files) {
    const name = encoder.encode(file.name)
    const data = encoder.encode(file.text)
    const crc = crc32(data)
    const head = new DataView(new ArrayBuffer(30))
    head.setUint32(0, 0x04034B50, true)
    head.setUint16(4, 20, true)
    head.setUint16(6, 0x0800, true)
    head.setUint16(12, DOS_DATE, true)
    head.setUint32(14, crc, true)
    head.setUint32(18, data.length, true)
    head.setUint32(22, data.length, true)
    head.setUint16(26, name.length, true)
    local.push(new Uint8Array(head.buffer), name, data)
    const entry = new DataView(new ArrayBuffer(46))
    entry.setUint32(0, 0x02014B50, true)
    entry.setUint16(4, 20, true)
    entry.setUint16(6, 20, true)
    entry.setUint16(8, 0x0800, true)
    entry.setUint16(14, DOS_DATE, true)
    entry.setUint32(16, crc, true)
    entry.setUint32(20, data.length, true)
    entry.setUint32(24, data.length, true)
    entry.setUint16(28, name.length, true)
    entry.setUint32(42, offset, true)
    central.push(new Uint8Array(entry.buffer), name)
    offset += 30 + name.length + data.length
  }
  const size = central.reduce((total, part) => total + part.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054B50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, size, true)
  end.setUint32(16, offset, true)
  const parts = [...local, ...central, new Uint8Array(end.buffer)]
  const zip = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let at = 0
  for (const part of parts) {
    zip.set(part, at)
    at += part.length
  }
  return zip
}
