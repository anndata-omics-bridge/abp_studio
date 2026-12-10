import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  DEFAULT_GROUP,
  GROUPS,
  countRows,
  countsBy,
  groupFor,
  overviewViews
} from '../../viewer/src/fixture/panels/overview.ts'

const ROWS = [
  { module: 'dda_astral', software_name: 'MaxQuant', status: 'ok', downloaded_on: '2026-09-04' },
  { module: 'dda_astral', software_name: 'MaxQuant', status: 'not downloaded', downloaded_on: '' },
  { module: 'dda_astral', software_name: 'Sage', status: 'ok', downloaded_on: '2026-09-03' },
  { module: 'dia_aif', software_name: '', status: 'not_on_server', downloaded_on: '' }
]

test('counts split catalogued from downloaded, smallest group first', () => {
  assert.deepEqual(countsBy(ROWS, 'software_name'), [
    { label: 'Sage', total: 1, downloaded: 1 },
    { label: 'unknown', total: 1, downloaded: 0 },
    { label: 'MaxQuant', total: 2, downloaded: 1 }
  ])
  assert.deepEqual(countsBy(ROWS, 'module'), [
    { label: 'dia_aif', total: 1, downloaded: 0 },
    { label: 'dda_astral', total: 3, downloaded: 2 }
  ])
  assert.deepEqual(countsBy([], 'module'), [], 'an empty store draws nothing')
})

test('dates group by day, oldest first, not by size', () => {
  assert.deepEqual(countsBy(ROWS, 'downloaded_on'), [
    { label: '2026-09-03', total: 1, downloaded: 1 },
    { label: '2026-09-04', total: 1, downloaded: 1 },
    { label: 'unknown', total: 2, downloaded: 0 }
  ])
})

test('the grouping column is whichever offered field is asked for', () => {
  assert.equal(groupFor('module').label, 'Module')
  assert.equal(groupFor('nonsense').field, DEFAULT_GROUP, 'an unknown field falls back')
  assert.equal(groupFor(undefined).field, DEFAULT_GROUP)
  assert.ok(GROUPS.every((group) => group.field && group.label))
})

test('the chart stacks downloaded under one patterned bar per status, per group', () => {
  const [view] = overviewViews(ROWS, 'module')
  assert.equal(view.backend, 'chart')
  assert.equal(view.title, 'Datasets per module (2 modules)', 'the count names what it counts')
  const [onDisk, notDownloaded, notOnServer] = view.traces
  assert.deepEqual(onDisk.y, ['dia_aif', 'dda_astral'])
  assert.deepEqual(onDisk.x, [0, 2])
  assert.deepEqual(notDownloaded.x, [0, 1])
  assert.deepEqual(notOnServer.x, [1, 0], 'the bars stay the catalogue count')
  assert.equal(notDownloaded.marker.pattern.shape, '/', 'not downloaded is hatched')
  assert.equal(notOnServer.marker.pattern.shape, 'x', 'a failure is crossed')
  assert.match(notOnServer.hovertemplate, /not on server/)
  assert.equal(notDownloaded.marker.color, onDisk.marker.color)
  assert.equal(view.layout.barmode, 'stack')
  assert.equal(view.layout.showlegend, false, 'the legend is HTML, beside the plot')

  const [byDefault] = overviewViews(ROWS)
  assert.match(byDefault.title, /per software/)
})

test('the legend names each source and each status pattern once', () => {
  const [view] = overviewViews(ROWS, 'module')
  assert.deepEqual(view.legend.map(item => [item.label, item.pattern]), [
    ['ProteoBench', undefined],
    ['Not downloaded', 'hatched'],
    ['Not on server', 'crossed']
  ])
})

test('datasets from each Zenodo record add their own color to the same software bar', () => {
  const rows = countRows([{ software_name: 'MaxQuant', status: 'ok' }], [
    { record: 'apb_examples', software: 'MaxQuant', status: 'ok' },
    { record: 'apb_examples', software: 'MaxQuant', status: 'ok' },
    { record: 'directlfq', software: 'MaxQuant', status: 'not_selected' }
  ])
  const [view] = overviewViews(rows, 'software_name')

  assert.deepEqual(view.traces.map(trace => [trace.name, trace.y, trace.x]), [
    ['ProteoBench', ['MaxQuant'], [1]],
    ['Zenodo · apb_examples', ['MaxQuant'], [2]],
    ['Zenodo · directlfq', ['MaxQuant'], [1]]
  ])
  assert.equal(new Set(view.traces.map(trace => trace.marker.color)).size, 3)
  assert.equal(view.traces[2].marker.pattern.shape, '/')
  assert.deepEqual(view.legend.map(item => item.label), [
    'ProteoBench', 'Zenodo · apb_examples', 'Zenodo · directlfq', 'Not selected for download'
  ], 'the pending-only source stays in the legend')
})

test('a version groups with its software, so equal version strings of two tools stay apart', () => {
  const rows = [
    { software_name: 'AlphaDIA', software_version: '2.1.0', status: 'ok' },
    { software_name: 'DIA-NN', software_version: '2.1.0', status: 'ok' },
    { software_name: 'PEAKS', software_version: '', status: 'ok' }
  ]
  assert.deepEqual(countsBy(rows, 'software_version').map(count => count.label), [
    'AlphaDIA 2.1.0', 'DIA-NN 2.1.0', 'PEAKS (no version)'
  ])
})

test('a Zenodo dataset groups under a module only when it names a ProteoBench module', () => {
  const rows = countRows([{ module: 'dda_astral', software_name: 'Sage', status: 'ok' }], [
    { record: 'apb_examples', module: 'dda_astral', software: 'MaxQuant', status: 'ok' },
    { record: 'fragpipe_pride', module: 'PXD000001', software: 'FragPipe', status: 'not_selected' }
  ])
  assert.deepEqual(countsBy(rows, 'module'), [
    { label: 'Zenodo · fragpipe_pride', total: 1, downloaded: 0 },
    { label: 'dda_astral', total: 2, downloaded: 2 }
  ])
})

test('format and download date count only ProteoBench submissions, which record them', () => {
  const rows = countRows([{ software_name: 'Sage', format: 'delimited', status: 'ok' }], [
    { record: 'apb_examples', software: 'MaxQuant', status: 'ok' }
  ])
  const [view] = overviewViews(rows, 'format')
  assert.equal(view.title, 'ProteoBench submissions per format (1 format)')
  assert.deepEqual(countsBy(rows, 'format'), [{ label: 'delimited', total: 1, downloaded: 1 }])
  assert.equal(GROUPS.some(group => group.field === 'status'), false, 'the patterns already show status')
})
