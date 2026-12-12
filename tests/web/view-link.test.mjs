import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsedViewLink, viewLinkUrl } from '../../viewer/src/corpus/view-link.ts'
import { parsedViewLink as parsedCatalogViewLink, viewLinkUrl as catalogViewLinkUrl } from '../../viewer/src/catalog/view-link.ts'

const view = {
  run: 'corpus/routine/convert/hdf5',
  tab: 'insights',
  insight: 'search-settings',
  settings: 'workflow-source',
  dataset: 'Results/a b/input.tsv',
  detail: 'scientific-apb-metadata',
  level: 'level-1'
}

test('a link carries only the fields its tab uses and round-trips', () => {
  const overview = viewLinkUrl('http://127.0.0.1:8766/#old=1', view)
  assert.equal(overview, 'http://127.0.0.1:8766/#run=corpus%2Froutine%2Fconvert%2Fhdf5&tab=insights&insight=search-settings')
  assert.deepEqual(parsedViewLink(new URL(overview).hash), { ...view, settings: '', dataset: '', detail: '', level: '' })

  const files = viewLinkUrl('https://site.example/viewer/', { ...view, tab: 'files' })
  assert.deepEqual(parsedViewLink(new URL(files).hash), { ...view, tab: 'files', insight: '', settings: '', level: '' })

  const level = viewLinkUrl('https://site.example/viewer/', { ...view, tab: 'files', detail: 'anndata' })
  assert.match(level, /&detail=anndata&level=level-1$/)
  assert.deepEqual(parsedViewLink(new URL(level).hash), { ...view, tab: 'files', detail: 'anndata', insight: '', settings: '' })

  const settings = viewLinkUrl('http://host/', { ...view, insight: 'settings' })
  assert.equal(parsedViewLink(new URL(settings).hash).settings, 'workflow-source')
})

test('a fragment without a run is not a shared view', () => {
  assert.equal(parsedViewLink(''), null)
  assert.equal(parsedViewLink('#tab=files'), null)
})

test('a catalog link carries the tab and the filters it shows, and round-trips', () => {
  const view = { tab: 'meanings', set: 'alphapepttools', level: 'peptidoform_ion', location: '' }
  const link = catalogViewLinkUrl('https://site.example/apb-catalog/?bundle=data#old=1', view)
  assert.equal(link, 'https://site.example/apb-catalog/?bundle=data#tab=meanings&set=alphapepttools&level=peptidoform_ion')
  assert.deepEqual(parsedCatalogViewLink(new URL(link).hash), view)
  assert.equal(parsedCatalogViewLink(new URL(catalogViewLinkUrl('http://host/', { tab: 'table:fields', set: '', level: '', location: '' })).hash).tab, 'table:fields')
})

test('a catalog fragment without a tab is not a shared view', () => {
  assert.equal(parsedCatalogViewLink(''), null)
  assert.equal(parsedCatalogViewLink('#set=apb'), null)
})
