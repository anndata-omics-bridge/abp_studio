import assert from 'node:assert/strict'
import { test } from 'node:test'

import { appFields, coverage, keyColumns } from '../../viewer/src/catalog/projections/coverage.ts'
import { fieldCount, softwareList, versionEntries } from '../../viewer/src/catalog/projections/software.ts'
import { cellText, chosen, levelsOf, parseResources, storedView, tableOf } from '../../viewer/src/catalog/projections/tables.ts'

const DATAPACKAGE = {
  name: 'apb-catalog',
  resources: [
    {
      name: 'catalog',
      path: 'catalog.csv',
      description: 'One row per cataloged field.',
      schema: { fields: [{ name: 'set', type: 'string', description: 'The set.' }, { name: 'reference', type: 'string' }] }
    },
    { name: 'rule_levels', path: 'rule_levels.csv', schema: { fields: [{ name: 'software', description: 'The software.' }] } }
  ]
}

// rule_coverage rows as apb-catalog-ts returns them, each with the set it was asked for: one
// qualifier.<name> column per qualifier of its set.
const COVERAGE = [
  { set: 'confidence', software: 'WOMBAT', version: '1.x', software_version_pattern: '^1\\.', level: 'protein', slot: 'layers', table: null, name: 'PG_Q', key: 'q_value', kind: 'q_value', 'qualifier.stage': 'identification', producer: null, requirement: null, needs: null, verdict: null },
  { set: 'confidence', software: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'layers', table: null, name: 'Q', key: 'q_value', kind: 'q_value', 'qualifier.stage': 'identification', producer: null, requirement: null, needs: null, verdict: null },
  { set: 'confidence', software: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'layers', table: null, name: 'Q2', key: 'q_value', kind: 'q_value', 'qualifier.stage': 'identification', producer: null, requirement: null, needs: null, verdict: null },
  { set: 'apb', software: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'var', table: null, name: 'decoy', key: 'decoy', kind: 'decoy', 'qualifier.convention': null, producer: null, requirement: 'required', needs: null, verdict: 'fail' },
  { set: 'apb', software: 'WOMBAT', version: '2.x', software_version_pattern: '^2\\.', level: 'protein', slot: 'obs', table: null, name: null, key: 'group', kind: 'group', 'qualifier.convention': 'sdrf', producer: null, requirement: 'required', needs: null, verdict: 'fail' },
  { set: 'apb', software: 'WOMBAT', version: '1.x', software_version_pattern: '^1\\.', level: 'protein', slot: null, table: null, name: null, key: null, kind: null, 'qualifier.convention': null, producer: null, requirement: null, needs: null, verdict: 'pass' }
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

test('stored tables come in datapackage order with each column described', () => {
  const [entries, levels] = parseResources(DATAPACKAGE)
  assert.equal(entries.name, 'catalog')
  assert.equal(entries.description, 'One row per cataloged field.')
  assert.deepEqual(entries.fields, [{ name: 'set', description: 'The set.' }, { name: 'reference', description: '' }])
  assert.equal(levels.path, 'rule_levels.csv')
  assert.equal(levels.description, '')
})

test('a column header says whether the column is the primary key, part of it, or of a foreign key', () => {
  const schema = (primaryKey) => ({
    fields: [{ name: 'set' }, { name: 'kind' }, { name: 'definition' }],
    primaryKey,
    foreignKeys: [{ fields: ['set'], reference: { resource: 'sets', fields: ['set'] } }]
  })
  const [kinds, single] = parseResources({
    resources: [
      { name: 'kinds', path: 'kinds.csv', schema: schema(['set', 'kind']) },
      { name: 'sets', path: 'sets.csv', schema: schema('kind') }
    ]
  })
  const table = { columns: ['set', 'kind', 'definition'], rows: [] }
  assert.deepEqual(storedView(kinds, table, EVERY).columns.map(({ title }) => title), ['set [K] [FK]', 'kind [K]', 'definition'])
  assert.deepEqual(storedView(single, table, EVERY).columns.map(({ title }) => title), ['set [FK]', 'kind [PK]', 'definition'])
})

test('a datapackage without resources is refused, not shown empty', () => {
  assert.throws(() => parseResources({ name: 'apb-catalog' }), /lists no resources/)
  assert.throws(() => parseResources({ resources: [{ name: 'catalog', path: 'catalog.csv' }] }), /no schema fields/)
})

test('a stored table keeps its stored columns and shows only the chosen set', () => {
  const [entries] = parseResources(DATAPACKAGE)
  const table = { columns: ['set', 'reference'], rows: [{ set: 'apb', reference: 'decoy' }, { set: 'abundance', reference: 'Intensity' }] }
  const view = storedView(entries, table, { ...EVERY, set: 'apb' })
  assert.deepEqual(view.rows, [{ set: 'apb', reference: 'decoy' }])
  assert.deepEqual(view.columns.map(({ field, tooltip }) => [field, tooltip]), [['set', 'The set.'], ['reference', '']])
  assert.deepEqual(view.legend, [{ name: 'set', description: 'The set.' }], 'a stored table lists what each described column holds')
  assert.equal(storedView(entries, table, EVERY).rows.length, 2)
  assert.equal(storedView(entries, { columns: ['set'], rows: [] }, { ...EVERY, set: 'apb' }).columns.length, 1)
})

test('a column with many distinct values filters by text, a short one by a value list', () => {
  const [entries] = parseResources(DATAPACKAGE)
  const rows = Array.from({ length: 41 }, (_, index) => ({ set: 'apb', reference: `column_${index}` }))
  const view = storedView(entries, { columns: ['set', 'reference'], rows }, EVERY)
  assert.deepEqual(view.columns.map(({ filter }) => filter), ['list', 'input'])
})

test('a table without a set column is shown whole whatever the set', () => {
  const [, levels] = parseResources(DATAPACKAGE)
  assert.equal(storedView(levels, VERSIONS, { set: 'apb', level: 'protein', location: 'var' }).rows.length, 2)
})

test('stored entries are chosen by the level and location their location names', () => {
  const [entries] = parseResources(DATAPACKAGE)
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
  const { table, keys } = keyColumns(COVERAGE.filter(row => row.set === 'confidence'))
  assert.deepEqual(table.columns, ['software', 'version', 'level', 'q_value'])
  assert.deepEqual(table.rows, [
    { software: 'WOMBAT', version: '1.x', level: 'protein', q_value: 'PG_Q' },
    { software: 'WOMBAT', version: '2.x', level: 'protein', q_value: 'Q, Q2' }
  ])
  assert.deepEqual(keys, [{ name: 'q_value', description: 'q_value, stage=identification, in layers' }])
})

test('a key\'s legend names only what all its rows share, and which qualifiers vary between versions', () => {
  const field = { set: 'abundance', software: 'WOMBAT', level: 'protein', table: null, key: 'intensity_norm_settings', kind: 'intensity', 'qualifier.normalization': 'run_setting', producer: null, requirement: null, needs: null, verdict: null }
  const rows = [
    { ...field, version: '1.x', slot: 'layers', name: 'PG_Normalised', 'qualifier.aggregation': 'top_n', 'qualifier.ms_level': 'ms2' },
    { ...field, version: '2.x', slot: 'layers', name: 'LFQ', 'qualifier.aggregation': 'maxlfq', 'qualifier.ms_level': 'ms2' },
    { ...field, version: '3.x', slot: 'var', name: null, requirement: 'recommended', 'qualifier.aggregation': null, 'qualifier.ms_level': null }
  ]
  assert.deepEqual(keyColumns(rows).keys, [{
    name: 'intensity_norm_settings',
    description: 'intensity, ms_level=ms2, normalization=run_setting, in layers or var; aggregation varies by software version'
  }], 'not the first row\'s aggregation=top_n, and a missing row\'s empty qualifiers do not count')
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
  const written = { set: 'apb', software: 'WOMBAT', level: 'peptide', slot: 'varm', table: 'fasta_validation', name: 'is_proteotypic', key: 'is_proteotypic', kind: 'is_proteotypic', 'qualifier.convention': null, producer: 'apb-fasta', requirement: null, needs: 'run `apb-fasta verify-peptides`', verdict: null }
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
