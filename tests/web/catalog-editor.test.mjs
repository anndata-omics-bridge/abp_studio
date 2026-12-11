import assert from 'node:assert/strict'
import { test } from 'node:test'

import { basisStart, CatalogDraft, csvText, parseRuleLevels, parseSchemas, zipFiles } from '../../viewer/src/catalog/projections/editor.ts'

// The catalog's five tables in the shape of apb-catalog's schema.sql, cut down to what the editor
// reads: columns, NOT NULL, primary keys, and the lines it leaves to apb-catalog.
const SCHEMA_SQL = `CREATE VIEW format AS SELECT '0.35' AS version;

CREATE TABLE sets (
    "set"       TEXT NOT NULL PRIMARY KEY,  -- The set.
    prefix      TEXT NOT NULL UNIQUE        -- What a lookup writes before ':'.
        CONSTRAINT prefix_not_v CHECK (prefix <> 'v'),
    definition  TEXT NOT NULL,              -- What the set's fields are.
    producer    TEXT                        -- The app that writes fields of the set.
) STRICT;

CREATE TABLE keys (
    "set"        TEXT NOT NULL REFERENCES sets,  -- The set.
    "key"        TEXT NOT NULL,                  -- The name callers ask by.
    definition   TEXT NOT NULL,                  -- What the key means, in words.
    PRIMARY KEY ("set", "key")
) STRICT;

CREATE TABLE key_locations (
    "set"       TEXT NOT NULL,  -- The set.
    "key"       TEXT NOT NULL,  -- The key.
    location    TEXT NOT NULL   -- Where the key may appear, as <level>/<slot>.
        CONSTRAINT location_pattern CHECK (slot IN ('obs', 'var', 'layers', 'varm')),
    requirement TEXT,           -- How strongly the set's consumers need the key here.
    level TEXT GENERATED ALWAYS AS (substr(location, 1, instr(location, '/') - 1)) VIRTUAL,
    slot  TEXT GENERATED ALWAYS AS (substr(location, instr(location, '/') + 1)) VIRTUAL,
    PRIMARY KEY ("set", "key", location),
    FOREIGN KEY ("set", "key") REFERENCES keys
) STRICT;

CREATE TABLE fields (
    "set"        TEXT NOT NULL,  -- The set.
    source       TEXT NOT NULL,  -- Who writes the field and for which versions.
    location     TEXT NOT NULL,  -- Where in the result.
    name         TEXT NOT NULL,  -- The field's name.
    "key"        TEXT NOT NULL,  -- The key the field answers.
    basis        TEXT NOT NULL,  -- Why the reviewer assigned this key.
    evidence_url TEXT,           -- Where the basis can be checked.
    PRIMARY KEY ("set", source, location, name, "key"),
    FOREIGN KEY ("set", "key", location) REFERENCES key_locations
) STRICT;

-- Written from APB2's rules.
CREATE TABLE versions (
    software                 TEXT NOT NULL,  -- The software name.
    version                  TEXT NOT NULL,  -- The version range's label.
    software_version_pattern TEXT NOT NULL,  -- The rule's software version pattern.
    PRIMARY KEY (software, version)
) STRICT;
`

// Three sets: abundance and rt, which vendors write, and peptides, which apb-fasta writes.
function draft () {
  return new CatalogDraft(parseSchemas(SCHEMA_SQL), new Map([
    ['sets', [
      { set: 'abundance', prefix: 'a', definition: 'Intensities.' },
      { set: 'rt', prefix: 'rt', definition: 'Where it eluted.' },
      { set: 'peptides', prefix: 'p', definition: 'Peptides in the FASTA.', producer: 'apb-fasta' }
    ]],
    ['keys', [
      { set: 'abundance', key: 'intensity', definition: 'A signal.' },
      { set: 'abundance', key: 'ibaq', definition: 'iBAQ.' },
      { set: 'rt', key: 'retention_time', definition: 'Where it eluted.' }
    ]],
    ['key_locations', [
      { set: 'abundance', key: 'intensity', location: 'peptidoform_ion/layers', requirement: 'recommended' },
      { set: 'abundance', key: 'intensity', location: 'protein/layers', requirement: '' },
      { set: 'abundance', key: 'ibaq', location: 'protein/layers', requirement: '' },
      { set: 'rt', key: 'retention_time', location: 'peptidoform_ion/layers', requirement: 'required' }
    ]],
    ['fields', [{ set: 'abundance', source: 'DIA-NN/*', location: 'peptidoform_ion/layers', name: 'Precursor_Quantity/-', key: 'intensity', basis: 'DIA-NN: "Quantity", non-normalised', evidence_url: '' }]],
    ['versions', [{ software: 'DIA-NN', version: '2.x', software_version_pattern: '^2\\.' }]]
  ]))
}

test('a table\'s columns, NOT NULL columns and primary key come from schema.sql; generated columns are none', () => {
  const locations = parseSchemas(SCHEMA_SQL).find(schema => schema.name === 'key_locations')
  assert.deepEqual(locations.columns, ['set', 'key', 'location', 'requirement'])
  assert.deepEqual(locations.required, ['set', 'key', 'location'])
  assert.deepEqual(locations.primaryKey, ['set', 'key', 'location'])
  assert.equal(locations.path, 'key_locations.csv')
  assert.equal(locations.descriptions.requirement, 'How strongly the set\'s consumers need the key here.')
  assert.deepEqual(draft().schema('fields').marks, { set: '[K]', source: '[K]', location: '[K]', name: '[K]', key: '[K]' })
  assert.deepEqual(draft().schema('sets').marks, { set: '[PK]' })
})

test('a set, key, location and requirement cell offer what the other tables hold; free text offers none', () => {
  const catalog = draft()
  catalog.update('sets', catalog.add('sets').id, 'set', 'peak_qc')
  assert.deepEqual(catalog.choices('keys', {}, 'set'), ['abundance', 'rt', 'peptides', 'peak_qc'])
  assert.deepEqual(catalog.choices('fields', { set: 'abundance' }, 'key'), ['ibaq', 'intensity'])
  assert.deepEqual(catalog.choices('fields', { set: 'abundance', key: 'intensity' }, 'location'), ['peptidoform_ion/layers', 'protein/layers'])
  assert.equal(catalog.choices('key_locations', { set: 'rt' }, 'location').length, 24, 'every level, * among them, in every slot')
  assert.deepEqual(catalog.choices('key_locations', {}, 'requirement'), ['required', 'recommended', 'optional'])
  assert.equal(catalog.choices('fields', {}, 'basis'), null)
  assert.equal(catalog.choices('keys', {}, 'key'), null, 'a keys row names a new key')
})

test('a source cell offers each version label, every version, and the producer of the row\'s set', () => {
  const catalog = draft()
  assert.deepEqual(catalog.choices('fields', { set: 'abundance' }, 'source'), ['DIA-NN/*', 'DIA-NN/2.x'])
  assert.deepEqual(catalog.choices('fields', { set: 'peptides' }, 'source'), ['apb-fasta/*', 'DIA-NN/*', 'DIA-NN/2.x'])
})

test('a repeated primary key is a problem; foreign keys and patterns are left to apb-catalog', () => {
  const catalog = draft()
  assert.deepEqual(catalog.problems(), [])
  const location = catalog.add('key_locations', 'rt')
  for (const [column, value] of Object.entries({ key: 'retention_time', location: 'peptidoform_ion/layers' })) catalog.update('key_locations', location.id, column, value)
  const field = catalog.add('fields', 'rt')
  for (const [column, value] of Object.entries({ source: 'Nobody/9.x', location: 'ion/attributes', name: 'RT', key: 'peak_width', basis: 'RT: the apex.' })) catalog.update('fields', field.id, column, value)
  const messages = catalog.problems().map(problem => `${problem.table}.${problem.column}: ${problem.message}`)
  assert.deepEqual(messages, ['key_locations.set: repeats the primary key set, key, location of another row'])
})

test('saving writes CSV as Python writes it, and one set only its rows of the tables with a set column', () => {
  const catalog = draft()
  assert.equal(csvText(['a', 'b'], [{ a: 'x,y', b: 'say "hi"' }]), 'a,b\n"x,y","say ""hi"""\n')
  assert.deepEqual(catalog.files('rt').map(file => file.name), ['sets.csv', 'keys.csv', 'key_locations.csv', 'fields.csv'])
  assert.equal(catalog.files('rt').find(file => file.name === 'keys.csv').text, 'set,key,definition\nrt,retention_time,Where it eluted.\n')
  assert.equal(catalog.files().length, 5)
})

test('starting empty keeps the read-only versions table', () => {
  const catalog = draft()
  catalog.clear()
  assert.deepEqual(catalog.files().map(file => file.text.split('\n').length - 2), [0, 0, 0, 0, 1])
})

test('the zip stores each file with its CRC-32 and lists it in the central directory', () => {
  const zip = zipFiles([{ name: 'a.csv', text: 'hello' }, { name: 'b.csv', text: '' }])
  const view = new DataView(zip.buffer)
  assert.equal(view.getUint32(0, true), 0x04034B50)
  assert.equal(view.getUint32(14, true), 0x3610A686)
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054B50)
  assert.equal(view.getUint16(zip.length - 12, true), 2)
})

test('an empty required description is incomplete; an empty primary-key cell is broken', () => {
  const catalog = draft()
  catalog.update('keys', catalog.add('keys', 'rt').id, 'key', 'peak_width')
  catalog.update('key_locations', catalog.add('key_locations', 'rt').id, 'key', 'peak_width')
  catalog.add('sets')
  const found = catalog.problems().map(problem => `${problem.table}.${problem.column} ${problem.level}`)
  assert.deepEqual(found, ['sets.set broken', 'sets.prefix incomplete', 'sets.definition incomplete', 'keys.definition incomplete', 'key_locations.location broken'])
  assert.deepEqual(catalog.states(), { sets: 'broken', keys: 'incomplete', key_locations: 'broken', fields: 'complete', versions: 'complete' })
})

// The rules bundle's DIA-NN 2 protein level: what the name dropdown and the basis read.
const RULES = {
  levels: [{
    rule: 'diann/v2/rules.json',
    level: 'protein',
    declarations: [{
      declaration: {
        software_name: 'DIA-NN',
        software_version_pattern: '^2\\.',
        quantification_level: 'protein',
        axis: { obs_keys: ['sample'], var_keys: ['ProForma_protein'] },
        columns: { obs: [{ name: 'Run' }], var: [{ name: 'Genes' }] },
        measurements: { layers: [{ name: 'PG_MaxLFQ', source: 'PG.MaxLFQ', note: null }, { name: 'PG_Q_Value', source: 'PG.Q.Value', note: 'Run-specific' }] }
      }
    }]
  }]
}

test('a fields row names what APB2 writes there', () => {
  const catalog = draft()
  catalog.rules = parseRuleLevels(RULES)
  assert.deepEqual(catalog.choices('fields', { source: 'DIA-NN/2.x', location: 'protein/layers' }, 'name'), ['PG_MaxLFQ/-', 'PG_Q_Value/-'])
  assert.deepEqual(catalog.choices('fields', { source: 'DIA-NN/*', location: 'protein/var' }, 'name'), ['-/Genes', '-/ProForma_protein'])
  const row = catalog.add('fields', 'abundance')
  for (const [column, value] of Object.entries({ source: 'DIA-NN/2.x', location: 'protein/layers', name: 'PG_MaxLFQ/-', key: 'intensity' })) {
    catalog.update('fields', row.id, column, value)
  }
  assert.equal(row.cells.basis, 'PG.MaxLFQ:')
  catalog.update('fields', row.id, 'basis', 'PG.MaxLFQ: the protein group MaxLFQ quantity.')
  assert.deepEqual(catalog.problems(), [])
})

test('naming a field starts its basis from the rule, which stays incomplete until it says what the value means', () => {
  const catalog = draft()
  catalog.rules = parseRuleLevels(RULES)
  catalog.update('fields', catalog.rows('fields')[0].id, 'evidence_url', 'https://github.com/vdemichev/DiaNN')
  const row = catalog.add('fields', 'abundance')
  for (const [column, value] of Object.entries({ source: 'DIA-NN/2.x', location: 'protein/layers', name: 'PG_Q_Value/-' })) catalog.update('fields', row.id, column, value)
  assert.equal(row.cells.basis, 'PG.Q.Value (Run-specific):')
  assert.deepEqual(catalog.problems().filter(problem => problem.column === 'basis').map(problem => problem.level), ['incomplete'])
  catalog.update('fields', row.id, 'basis', 'PG.Q.Value (Run-specific): the protein group q-value in its run.')
  assert.deepEqual(catalog.problems().filter(problem => problem.column === 'basis'), [])
  assert.deepEqual(catalog.choices('fields', { source: 'DIA-NN/2.x' }, 'evidence_url'), ['https://github.com/vdemichev/DiaNN'])
  assert.deepEqual(catalog.choices('fields', { source: 'MaxQuant/*' }, 'evidence_url'), [])
  assert.equal(basisStart({ source: '^(?P<sample>.+)$', note: '' }), '')
})
