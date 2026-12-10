import assert from 'node:assert/strict'
import { test } from 'node:test'

import { formatBytes, joinSubmissions, markedDownloaded, parseSite, parseStoreIndex, parseSubmissionJson, parseSummary, storageRows, summaryPath, zenodoDatasets } from '../../viewer/src/fixture/lib/store.ts'

const CATALOG = [
  {
    module: 'dda_peptidoform',
    repo_name: 'Repo',
    intermediate_hash: 'a',
    software_name: 'WOMBAT',
    software_version: '0.9.11',
    nr_feature: '41314',
    is_temporary: 'False',
    old_new: 'new'
  },
  { module: 'dia_aif', repo_name: 'Other', intermediate_hash: 'b', nr_feature: '' }
]

test('a catalogued submission with no summary reads as pending, not as zero', () => {
  const [, pending] = joinSubmissions(CATALOG, [], new Map())
  assert.equal(pending.status, 'not downloaded')
  assert.equal(pending.size_mb, null)
  assert.equal(pending.rows, null)
  assert.equal(pending.nr_feature, null)
})

test("a submission's own summary is what says it is downloaded", () => {
  const summary = {
    input_file: 'submissions/Repo/a/input_file.csv',
    format: 'delimited',
    delimiter: 'comma',
    size_bytes: 5020545,
    rows: 34259,
    columns: 14,
    column_names: 'x|y',
    parameter_files: ['submissions/Repo/a/param_0..yml', 'submissions/Repo/a/param_1..yml'],
    downloaded_at: '2026-09-04T21:30:00+00:00'
  }
  const [row, missing] = joinSubmissions(CATALOG, [], new Map([['a', summary]]))
  assert.equal(row.status, 'ok')
  assert.equal(row.nr_feature, 41314)
  assert.ok(Math.abs(row.size_mb - 5.020545) < 1e-9)
  assert.equal(row.rows, 34259)
  assert.equal(row.columns, 14)
  assert.equal(row.column_names, 'x|y')
  assert.equal(row.input_file, 'submissions/Repo/a/input_file.csv')
  assert.deepEqual(row.parameter_files, ['submissions/Repo/a/param_0..yml', 'submissions/Repo/a/param_1..yml'])
  assert.equal(row.downloaded_at, '2026-09-04T21:30:00+00:00')
  assert.equal(row.downloaded_on, '2026-09-04', 'the day alone, for grouping')
  assert.equal(row.is_temporary, false)
  assert.equal(missing.status, 'not downloaded')
})

test('downloads.csv is consulted only for what a summary cannot say', () => {
  const refused = [{ intermediate_hash: 'b', status: 'not_on_server' }]
  const [, never] = joinSubmissions(CATALOG, refused, new Map())
  assert.equal(never.status, 'not_on_server')

  const claimed = [{ intermediate_hash: 'a', status: 'ok' }]
  const [gone] = joinSubmissions(CATALOG, claimed, new Map())
  assert.equal(gone.status, 'not downloaded', 'no summary, no download, whatever a table says')
})

test('a summary URL is composed from the pattern the index publishes', () => {
  const pattern = 'submissions/{repo_name}/{intermediate_hash}/summary.json'
  assert.equal(summaryPath(pattern, CATALOG[0]), 'submissions/Repo/a/summary.json')
  assert.equal(summaryPath(pattern, CATALOG[1]), 'submissions/Other/b/summary.json')
})

test('summaries are asked for only where downloads.csv marks a submission stored', () => {
  const downloads = [
    { dataset: 'Repo/a', intermediate_hash: 'a', status: 'ok' },
    { dataset: 'Other/b', intermediate_hash: 'b', status: 'not_selected' },
    { dataset: 'zenodo/apb_examples/a', intermediate_hash: 'a', status: 'ok' }
  ]
  assert.deepEqual(markedDownloaded(CATALOG, downloads).map(row => row.intermediate_hash), ['a'])
  assert.deepEqual(markedDownloaded(CATALOG, []), [], 'no manifest, no request')
})

test('Zenodo manifest entries keep their record, software and exact stored filenames', () => {
  const key = 'zenodo/fragpipe_pride/tmt-psms'
  const rows = zenodoDatasets([
    { dataset: 'Results_quant_ion_DDA/submission', status: 'ok' },
    {
      dataset: key,
      module: 'PXD000001',
      software_name: 'FragPipe',
      software_version: '24.0',
      status: 'ok',
      dataset_dir: key,
      input_file_path: `${key}/run #1.psm.tsv.gz`,
      vendor_parameter_file_paths: `${key}/fragpipe.workflow;${key}/settings.txt;${key}/../other/settings.txt`
    }
  ])

  assert.deepEqual(rows, [{
    key, record: 'fragpipe_pride', recordUrl: '', name: 'tmt-psms', module: 'PXD000001', software: 'FragPipe', version: '24.0', status: 'ok',
    files: [
      { path: `${key}/run #1.psm.tsv.gz`, label: 'run #1.psm.tsv.gz' },
      { path: `${key}/fragpipe.workflow`, label: 'fragpipe.workflow' },
      { path: `${key}/settings.txt`, label: 'settings.txt' },
      { path: key, label: 'Browse files', directory: true }
    ]
  }])
})

test('a downloaded folder input has one browse link', () => {
  const key = 'zenodo/directlfq/MaxQuant_boxcar'
  const [dataset] = zenodoDatasets([{ dataset: key, status: 'ok', dataset_dir: key, input_file_path: key }])

  assert.deepEqual(dataset.files, [{ path: key, label: 'Browse files', directory: true }])
})

test('Zenodo lists datasets pending download without links', () => {
  const key = 'zenodo/apb_examples/example'
  const [dataset] = zenodoDatasets([{
    dataset: key, status: 'not_selected', dataset_dir: key, input_file_path: `${key}/results.tsv.gz`
  }])

  assert.equal(dataset.status, 'not_selected')
  assert.deepEqual(dataset.files, [])
})

test('every Zenodo dataset links its record page, downloaded or not', () => {
  const pages = { apb_examples: 'https://zenodo.org/records/24418695' }
  const [linked, unknown] = zenodoDatasets([
    { dataset: 'zenodo/apb_examples/example', status: 'not_selected' },
    { dataset: 'zenodo/other/example', status: 'ok' }
  ], pages)
  assert.equal(linked.recordUrl, 'https://zenodo.org/records/24418695')
  assert.equal(unknown.recordUrl, '', 'a record the index does not name has no link')
})

test('an index missing its byte counts degrades instead of reporting NaN', () => {
  const rows = storageRows({ root: '/store' }, [])
  const byKey = new Map(rows.map((row) => [row.key, row.value]))
  assert.equal(byKey.get('Metadata size'), '0 B')
  assert.equal(byKey.get('FASTA files'), 'none')
  assert.equal(byKey.has('Module TOMLs'), false)
})

test('sizes use the largest unit that keeps them at one or more', () => {
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(999), '999 B')
  assert.equal(formatBytes(27287), '27.3 kB')
  assert.equal(formatBytes(3632581), '3.6 MB', 'metadata no longer reads 0.00 GB')
  assert.equal(formatBytes(13.17e9), '13.17 GB')
})

test('a bare NaN in a submission document parses as a missing value', () => {
  const document = parseSubmissionJson('{"software_version": NaN, "id": "x", "n": -Infinity}')
  assert.deepEqual(document, { software_version: null, id: 'x', n: null })
  assert.equal(parseSubmissionJson('   '), null)
  assert.deepEqual(parseSubmissionJson('{"note": "NaN stays text"}'), { note: 'NaN stays text' })
  assert.throws(() => parseSubmissionJson('{'), SyntaxError)
})

test('storage rows report sizes and name what is absent', () => {
  assert.deepEqual(storageRows(null), [
    { key: 'Store', value: 'index.json not available' },
    { key: 'Zenodo datasets downloaded', value: '0' }
  ])
  const index = {
    root: '/store',
    fasta: [],
    tables: [{ name: 'catalog.csv', sizeBytes: 27287 }],
    bytes: { metadata: 1e8, fasta: 0 }
  }
  const rows = storageRows(index, [{ size_bytes: 1.5e9 }, { size_bytes: 5e8 }], 3)
  const byKey = new Map(rows.map((row) => [row.key, row.value]))
  assert.equal(byKey.has('Store root'), false, 'a server path means nothing to a reader')
  assert.equal(byKey.get('Submissions downloaded'), '2')
  assert.equal(byKey.get('Zenodo datasets downloaded'), '3')
  assert.equal(byKey.get('ProteoBench vendor tables size'), '2.00 GB')
  assert.equal(byKey.get('Metadata size'), '100.0 MB')
  assert.equal(byKey.get('FASTA files'), 'none')
  assert.equal(byKey.get('catalog.csv'), '27.3 kB')
  assert.equal(new Map(storageRows(index).map((r) => [r.key, r.value])).get('ProteoBench vendor tables size'), '0 B')
})

test('each FASTA gets its own storage row, so no name is cut off', () => {
  const rows = storageRows({ fasta: ['a.fasta', 'b.fasta'] })
  assert.deepEqual(rows.filter(row => row.key === 'FASTA file').map(row => row.value), ['a.fasta', 'b.fasta'])
})

test('site links are optional and limited to relative or web addresses', () => {
  assert.deepEqual(parseSite(null), [], 'a viewer served on its own has no site links')
  assert.deepEqual(parseSite({ links: [{ label: 'ProteoBridge', href: '../../' }] }), [{ label: 'ProteoBridge', href: '../../' }])
  assert.throws(() => parseSite({ links: [{ label: 'x', href: 'javascript:alert(1)' }] }), /relative or http\(s\) URL/)
  assert.throws(() => parseSite({ links: [{ label: 'x' }] }), /label and href are required/)
  assert.throws(() => parseSite({}), /links: expected an array/)
})


test('persisted store JSON is checked at the viewer boundary', () => {
  const index = parseStoreIndex({
    root: '/store', submissionSummary: 'submissions/{repo_name}/{intermediate_hash}/summary.json',
    fasta: ['database.fasta'], bytes: { metadata: 10, fasta: 20 },
    tables: [{ name: 'catalog.csv', sizeBytes: 200, modifiedNs: 123 }], storeVersion: 1
  })
  assert.equal(index.root, '/store')
  assert.deepEqual(index.tables, [{ name: 'catalog.csv', sizeBytes: 200 }])
  assert.equal(parseStoreIndex(null), null)
  assert.throws(() => parseStoreIndex([]), /expected an object/)
  assert.throws(() => parseStoreIndex({ bytes: { metadata: '10' } }), /bytes.metadata: expected a finite number/)
  assert.throws(() => parseStoreIndex({ fasta: [1] }), /array of file names/)
  assert.throws(() => parseStoreIndex({ tables: [{ name: 'catalog.csv' }] }), /name and sizeBytes are required/)
  const pages = parseStoreIndex({ zenodoRecords: { apb_examples: 'https://zenodo.org/records/1' } })
  assert.deepEqual(pages.zenodoRecords, { apb_examples: 'https://zenodo.org/records/1' })
  assert.throws(() => parseStoreIndex({ zenodoRecords: { apb_examples: 1 } }), /zenodoRecords.apb_examples: expected a string/)
})

test('submission summaries reject malformed facts while permitting absent optional fields', () => {
  assert.equal(parseSummary(null), null)
  const summary = parseSummary({ size_bytes: 120, rows: null, columns: 5, downloaded_at: '2026-10-06' })
  assert.equal(summary.rows, null)
  assert.equal(summary.columns, 5)
  assert.throws(() => parseSummary({ size_bytes: '120' }), /size_bytes: expected a finite number/)
  assert.throws(() => parseSummary({ rows: Infinity }), /rows: expected a finite number/)
  assert.throws(() => parseSummary({ column_names: ['a', 'b'] }), /column_names: expected a string/)
  const [row] = joinSubmissions(CATALOG, [], new Map([['a', parseSummary({})]]))
  assert.equal(row.status, 'ok')
  assert.equal(row.size_mb, null, 'absent size remains absent instead of becoming NaN')
})
