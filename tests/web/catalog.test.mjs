import assert from 'node:assert/strict'
import { test } from 'node:test'

import { appFields, coverage, keyColumns } from '../../viewer/src/catalog/projections/coverage.ts'
import { fieldCount, softwareList, versionEntries } from '../../viewer/src/catalog/projections/software.ts'
import { cellText, chosen, levelsOf, parseResources, storedView, tableOf } from '../../viewer/src/catalog/projections/tables.ts'

// A schema.sql cut down to what the viewer reads: tables, columns with the comment ending their
// first line, NOT NULL, primary keys, and lines that are no CSV column.
const SCHEMA_SQL = `-- A catalog's tables.
CREATE VIEW format AS SELECT '0.35' AS version;

CREATE TABLE entries (
    "set"     TEXT NOT NULL,  -- The set.
    reference TEXT NOT NULL
        CONSTRAINT reference_pattern CHECK (reference GLOB '?*'),
    -- the reference's level, which no CSV column holds
    level TEXT GENERATED ALWAYS AS (substr(reference, 1, 1)) VIRTUAL,
    PRIMARY KEY ("set", reference),
    FOREIGN KEY ("set") REFERENCES sets
) STRICT;

-- Written from the rules; never edited by hand.
-- One row per software.
CREATE TABLE rule_levels (
    software TEXT NOT NULL PRIMARY KEY  -- The software.
) STRICT;
`

// rule_coverage rows as apb-catalog-ts returns them, each with the set it was asked for.
const COVERAGE = [
  { set: 'confidence', software: 'WOMBAT', version: '1.x', software_version_pattern: '^1\\.', level: 'protein', slot: 'layers', table: null, name: 'PG_Q', key: 'q_value', producer: null, requirement: null, needs: null, verdict: null },
  { set: 'confidence', software: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'layers', table: null, name: 'Q', key: 'q_value', producer: null, requirement: null, needs: null, verdict: null },
  { set: 'confidence', software: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'layers', table: null, name: 'Q2', key: 'q_value', producer: null, requirement: null, needs: null, verdict: null },
  { set: 'apb', software: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'var', table: null, name: 'decoy', key: 'decoy', producer: null, requirement: 'required', needs: null, verdict: 'fail' },
  { set: 'apb', software: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'obs', table: null, name: null, key: 'group', producer: null, requirement: 'required', needs: null, verdict: 'fail' },
  { set: 'apb', software: 'WOMBAT', version: '1.x', software_version_pattern: '^1\\.', level: 'protein', slot: null, table: null, name: null, key: null, producer: null, requirement: null, needs: null, verdict: 'pass' }
]

// catalog_table rows: vendor entries once per pattern, the others without one.
const LONG = [
  { set: 'confidence', source: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'layers', table: null, name: 'Q', entry_id: 'a' },
  { set: 'confidence', source: 'WOMBAT', version: '1.x', software_version_pattern: '^1\\.', level: 'protein', slot: 'layers', table: null, name: 'PG_Q', entry_id: 'b' },
  { set: 'confidence', source: 'OTHER', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'layers', table: null, name: 'Q', entry_id: 'c' },
  { set: 'apb', source: 'annotation:sdrf', version: '*', software_version_pattern: null, level: '*', slot: 'obs', table: null, name: 'prefix:factor_value_', entry_id: 'd' },
  { set: 'apb', source: 'producer:apb-fasta', version: '*', software_version_pattern: null, level: 'peptide', slot: 'varm', table: 'fasta_validation', name: 'match', entry_id: 'e' }
]

// Every set, level and location; tests pick from it.
const EVERY = { set: '', level: '', location: '' }

const VERSIONS = {
  columns: ['software', 'version', 'software_version_pattern'],
  rows: [
    { software: 'WOMBAT', version: '1.x', software_version_pattern: '^1\\.' },
    { software: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.' }
  ]
}

test('stored tables come in schema.sql order, each column described by the comment ending its first line', () => {
  const [entries, levels] = parseResources(SCHEMA_SQL)
  assert.equal(entries.name, 'entries')
  assert.equal(entries.path, 'entries.csv')
  assert.equal(entries.description, '')
  assert.deepEqual(entries.fields, [{ name: 'set', description: 'The set.', mark: '[K]' }, { name: 'reference', description: '', mark: '[K]' }], 'a generated column is no CSV column')
  assert.equal(levels.path, 'rule_levels.csv')
  assert.equal(levels.description, 'Written from the rules; never edited by hand. One row per software.')
})

test('a column header says whether the column is the primary key or part of it', () => {
  const [entries, levels] = parseResources(SCHEMA_SQL)
  assert.deepEqual(storedView(entries, { columns: ['set', 'reference'], rows: [] }, EVERY).columns.map(({ title }) => title), ['set [K]', 'reference [K]'])
  assert.deepEqual(storedView(levels, { columns: ['software'], rows: [] }, EVERY).columns.map(({ title }) => title), ['software [PK]'])
})

test('a schema.sql without tables is refused, not shown empty', () => {
  assert.throws(() => parseResources("CREATE VIEW format AS SELECT '0.35' AS version;"), /declares no tables/)
})

test('a stored table keeps its stored columns and shows only the chosen set', () => {
  const [entries] = parseResources(SCHEMA_SQL)
  const table = { columns: ['set', 'reference'], rows: [{ set: 'apb', reference: 'decoy' }, { set: 'abundance', reference: 'Intensity' }] }
  const view = storedView(entries, table, { ...EVERY, set: 'apb' })
  assert.deepEqual(view.rows, [{ set: 'apb', reference: 'decoy' }])
  assert.deepEqual(view.columns.map(({ field, tooltip }) => [field, tooltip]), [['set', 'The set.'], ['reference', '']])
  assert.deepEqual(view.legend, [{ name: 'set', description: 'The set.', mark: '[K]' }], 'a stored table lists what each described column holds')
  assert.equal(storedView(entries, table, EVERY).rows.length, 2)
  assert.equal(storedView(entries, { columns: ['set'], rows: [] }, { ...EVERY, set: 'apb' }).columns.length, 1)
})

test('a column with many distinct values filters by text, a short one by a value list', () => {
  const [entries] = parseResources(SCHEMA_SQL)
  const rows = Array.from({ length: 41 }, (_, index) => ({ set: 'apb', reference: `column_${index}` }))
  const view = storedView(entries, { columns: ['set', 'reference'], rows }, EVERY)
  assert.deepEqual(view.columns.map(({ filter }) => filter), ['list', 'input'])
})

test('a table without a set column is shown whole whatever the set', () => {
  const [, levels] = parseResources(SCHEMA_SQL)
  assert.equal(storedView(levels, VERSIONS, { set: 'apb', level: 'protein', location: 'var' }).rows.length, 2)
})

test('stored entries are chosen by the level and location their location names', () => {
  const [entries] = parseResources(SCHEMA_SQL)
  const rows = [
    { set: 'abundance', source: 'DIA-NN/*', location: 'protein/layers', name: 'PG_MaxLFQ/-' },
    { set: 'abundance', source: 'DIA-NN/*', location: 'peptidoform_ion/var', name: '-/Precursor_Charge' },
    { set: 'apb', source: 'annotation:sdrf/*', location: '*/obs', name: '-/factor_value_*' }
  ]
  const table = { columns: ['set', 'source', 'location', 'name'], rows }
  const names = (filter) => storedView(entries, table, filter).rows.map(row => row.name)
  assert.deepEqual(names({ ...EVERY, level: 'protein' }), ['PG_MaxLFQ/-', '-/factor_value_*'], 'an entry of every level is on each')
  assert.deepEqual(names({ ...EVERY, location: 'var' }), ['-/Precursor_Charge'])
  assert.deepEqual(names({ set: 'abundance', level: 'protein', location: 'layers' }), ['PG_MaxLFQ/-'])
})

test('views are chosen by their rows level and slot; levels list protein first', () => {
  assert.deepEqual(chosen(LONG, { ...EVERY, level: 'peptide' }).map(row => row.entry_id), ['d', 'e'])
  assert.deepEqual(chosen(LONG, { set: 'confidence', level: '', location: 'layers' }).map(row => row.entry_id), ['a', 'b', 'c'])
  assert.deepEqual(chosen(LONG, { ...EVERY, location: 'varm' }).map(row => row.entry_id), ['e'])
  assert.deepEqual(levelsOf([{ level: 'peptidoform_ion' }, { level: '*' }, { level: 'protein' }, { level: 'custom' }, { level: 'peptide' }]), ['protein', 'peptide', 'peptidoform_ion', 'custom'])
})

test('cells read as text: lists joined, missing values empty', () => {
  assert.equal(cellText(['prolfquapp', 'apb-export']), 'prolfquapp; apb-export')
  assert.equal(cellText(null), '')
  assert.equal(cellText(undefined), '')
  assert.equal(cellText(false), 'false')
  assert.deepEqual(tableOf([{ a: 1 }, { b: 2, a: 3 }]).columns, ['a', 'b'])
})

test('a set\'s keys become columns, each cell naming the column a software version keeps it in', () => {
  const { table, keys } = keyColumns(COVERAGE.filter(row => row.set === 'confidence'), { q_value: 'The q-value.' })
  assert.deepEqual(table.columns, ['software', 'version', 'level', 'q_value'])
  assert.deepEqual(table.rows, [
    { software: 'WOMBAT', version: '1.x', level: 'protein', q_value: 'PG_Q' },
    { software: 'WOMBAT', version: '2.x', level: 'protein', q_value: 'Q, Q2' }
  ])
  assert.deepEqual(keys, [{ name: 'q_value', description: 'The q-value. In layers.' }])
})

test('a key\'s legend is its definition and every slot its rows name', () => {
  const field = { set: 'abundance', software: 'WOMBAT', level: 'protein', table: null, key: 'intensity_norm_settings', producer: null, requirement: null, needs: null, verdict: null }
  const rows = [
    { ...field, version: '1.x', slot: 'layers', name: 'PG_Normalised' },
    { ...field, version: '2.x', slot: 'layers', name: 'LFQ' },
    { ...field, version: '3.x', slot: 'var', name: null, requirement: 'recommended' }
  ]
  assert.deepEqual(keyColumns(rows, { intensity_norm_settings: 'A normalized signal.' }).keys, [{ name: 'intensity_norm_settings', description: 'A normalized signal. In layers or var.' }])
  assert.deepEqual(keyColumns(rows).keys, [{ name: 'intensity_norm_settings', description: 'In layers or var.' }], 'a key without a definition names its slots alone')
})

test('a required key a version lacks reads missing, and a version with no fields keeps its row', () => {
  const { table } = keyColumns(COVERAGE.filter(row => row.set === 'apb'))
  assert.deepEqual(table.columns, ['software', 'version', 'level', 'decoy', 'group'])
  assert.deepEqual(table.rows, [
    { software: 'WOMBAT', version: '2.x', level: 'protein', decoy: 'decoy', group: 'missing required' },
    { software: 'WOMBAT', version: '1.x', level: 'protein' }
  ])
})

test('fields an app writes are listed once, with their levels, not per software version', () => {
  const written = { set: 'apb', software: 'WOMBAT', level: 'peptide', slot: 'varm', table: 'fasta_validation', name: 'is_proteotypic', key: 'is_proteotypic', producer: 'apb-fasta', requirement: null, needs: 'run `apb-fasta verify-peptides`', verdict: null }
  const rows = [
    { ...written, version: '1.x' },
    { ...written, version: '2.x' },
    { ...written, version: '2.x', level: 'protein' }
  ]
  assert.deepEqual(appFields(rows).rows, [
    { producer: 'apb-fasta', key: 'is_proteotypic', levels: 'peptide, protein', slot: 'varm', table: 'fasta_validation', name: 'is_proteotypic', needs: 'run `apb-fasta verify-peptides`' }
  ])
  assert.deepEqual(keyColumns(rows).table.columns, ['software', 'version', 'level'], 'app fields stay out of the key columns')
})

test('coverage judges each version and level once and names what it misses', () => {
  const table = coverage(COVERAGE)
  assert.deepEqual(table.rows, [
    { set: 'apb', software: 'WOMBAT', version: '2.x', level: 'protein', verdict: 'fail', missing: ['required group in obs'] },
    { set: 'apb', software: 'WOMBAT', version: '1.x', level: 'protein', verdict: 'pass', missing: [] }
  ])
})

test('a software version lists the levels its entries name, and a clicked row lists exactly the entries it counts', () => {
  const list = softwareList(VERSIONS, LONG, LONG.filter(row => row.set === 'apb'))
  assert.deepEqual(list.columns, ['software', 'version', 'software_version_pattern', 'level', 'fields'])
  assert.deepEqual(list.rows.map(row => [row.version, row.level, row.fields]), [['1.x', 'protein', 0], ['2.x', 'protein', 0]])
  const every = softwareList(VERSIONS, LONG, LONG)
  assert.deepEqual(every.rows.map(row => row.fields), [1, 1])
  const entries = versionEntries(tableOf(LONG), every.rows[1])
  assert.equal(fieldCount(entries.rows), every.rows[1].fields, 'as many fields as the count says')
  assert.deepEqual(entries.rows.map(row => row.entry_id), ['a'])
  assert.deepEqual(entries.columns, ['set', 'slot', 'name', 'entry_id'], 'no columns the version and level fix, none left empty')
})

test('a field several sets catalog counts once, and its entries stay one per set', () => {
  const twice = [
    ...LONG,
    { set: 'entrapment', source: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'layers', table: null, name: 'Q', entry_id: 'f' },
    { set: 'entrapment', source: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'var', table: null, name: 'Q', entry_id: 'g' }
  ]
  const [, wombat2] = softwareList(VERSIONS, twice, twice).rows
  assert.equal(wombat2.fields, 2, 'Q in layers twice is one field; Q in var is another')
  assert.equal(versionEntries(tableOf(twice), wombat2).rows.length, 3)
})
