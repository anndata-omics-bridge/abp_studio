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

test('the chart stacks downloaded under pending, per group', () => {
  const [view] = overviewViews(ROWS, 'module')
  assert.equal(view.backend, 'chart')
  assert.match(view.title, /per module \(2\)/)
  const [onDisk, pending] = view.traces
  assert.deepEqual(onDisk.y, ['dia_aif', 'dda_astral'])
  assert.deepEqual(onDisk.x, [0, 2])
  assert.deepEqual(pending.x, [1, 1], 'the bar stays the catalogue count')
  assert.equal(pending.marker.pattern.shape, '/')
  assert.equal(pending.marker.color, onDisk.marker.color)
  assert.equal(pending.legendgroup, onDisk.legendgroup)
  assert.equal(pending.showlegend, false)
  assert.equal(view.layout.barmode, 'stack')

  const [byDefault] = overviewViews(ROWS)
  assert.match(byDefault.title, /per software/)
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
  assert.equal(view.traces[2].showlegend, true, 'the pending-only source stays in the legend')
})
