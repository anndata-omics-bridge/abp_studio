import assert from 'node:assert/strict'
import { test } from 'node:test'
import { datasetNames } from '../../viewer/src/corpus/model.ts'
import { displayPath, displayPaths } from '../../viewer/src/corpus/paths.ts'
import { softwareColors } from '../../viewer/src/corpus/render/software-colors.ts'

const submission = (hash, software, module) => ({
  dataset: `Results_quant_ion_DIA_Astral/${hash}`,
  input_file: `submissions/Results_quant_ion_DIA_Astral/${hash}/input_file.parquet`,
  module, software_name: software
})
const zenodo = (record, name, software, module) => ({
  dataset: `zenodo/${record}/${name}`, input_file: `zenodo/${record}/${name}/report.tsv`, module, software_name: software
})

test('a dataset is named by software, recorded version and module, uniquely within the run', () => {
  const corpus = [
    submission('4cc229a7f0', 'DIA-NN', 'dia_astral'),
    submission('9ab1c2d3e4', 'DIA-NN', 'dia_astral'),
    submission('1bd69ca0cc', 'AlphaDIA', 'dia_astral')
  ]
  const versions = new Map([[corpus[0].input_file, '1.9.2'], [corpus[1].input_file, '1.9.2 '], [corpus[2].input_file, '2.1.1']])
  const names = datasetNames(corpus, [], versions)
  assert.deepEqual([...names.values()].map(name => name.label), [
    'DIA-NN 1.9.2 · dia_astral · 4cc229a7', 'DIA-NN 1.9.2 · dia_astral · 9ab1c2d3', 'AlphaDIA 2.1.1 · dia_astral'
  ])
  assert.equal(new Set([...names.values()].map(name => name.label)).size, corpus.length)
  assert.equal(datasetNames(corpus).get(corpus[2].input_file).label, 'AlphaDIA · dia_astral', 'no recorded version, no version')
})

test('a Zenodo dataset keeps a ProteoBench module only when a submission in the run has it', () => {
  const corpus = [
    submission('4cc229a7f0', 'DIA-NN', 'dia_astral'),
    zenodo('apb_examples', 'diann_astral', 'DIA-NN', 'dia_astral'),
    zenodo('apb_examples', 'metamorpheus_ionstar', 'MetaMorpheus', 'PXD003881')
  ]
  const names = datasetNames(corpus)
  assert.equal(names.get(corpus[1].input_file).module, 'dia_astral')
  assert.equal(names.get(corpus[2].input_file).module, 'Zenodo · apb_examples')
  assert.equal(names.get(corpus[2].input_file).label, 'MetaMorpheus · Zenodo · apb_examples · metamorpheus_ionstar')
})

test('each dataset carries its corpus note, joined on the corpus key', () => {
  const corpus = [submission('4cc229a7f0', 'PEAKS', 'dia_astral'), submission('9ab1c2d3e4', 'PEAKS', 'dia_astral')]
  const inventory = [{ dataset: corpus[0].dataset, note: 'target identity with a missing value' }]
  const names = datasetNames(corpus, inventory)
  assert.equal(names.get(corpus[0].input_file).note, 'target identity with a missing value')
  assert.equal(names.get(corpus[1].input_file).note, '')
})

test('recorded container paths show relative to the run or the fixture store, other files by name', () => {
  const roots = { run: 'routine/convert/hdf5', dataRoot: '/data/test_data_download' }
  assert.equal(displayPath('/data/apb_outputs/corpus/routine/convert/hdf5/artifacts/ab/x.h5mu', roots), 'artifacts/ab/x.h5mu')
  assert.equal(displayPath('/data/apb_outputs/corpus/routine/convert/hdf5', roots), 'routine/convert/hdf5')
  assert.equal(displayPath('/data/test_data_download/submissions/r/h/input_file.tsv', roots), 'submissions/r/h/input_file.tsv')
  assert.equal(displayPath('/data/corpuses/routine.csv', roots), 'routine.csv')
  assert.equal(displayPath('/opt/studio/bin/apb2', roots), 'apb2')
  assert.equal(displayPath('artifacts/ab/x.h5mu', roots), 'artifacts/ab/x.h5mu', 'a relative path is already shown as recorded')
  assert.equal(displayPath('/data/x.tsv: wrote 3 rows', roots), '/data/x.tsv: wrote 3 rows', 'log text keeps its paths')
  assert.deepEqual(displayPaths({ command: ['/opt/studio/bin/apb2', 'convert'], exit_code: 0 }, roots), { command: ['apb2', 'convert'], exit_code: 0 })
})

test('software colours come from the run\'s whole list, so filters never recolour and tools never share one', () => {
  const run = Array.from({ length: 20 }, (_, index) => `Tool${String(index).padStart(2, '0')}`)
  const colors = softwareColors(run)
  assert.equal(new Set(colors.values()).size, run.length)
  assert.equal(softwareColors([...run].reverse()).get('Tool03'), colors.get('Tool03'), 'order does not matter')
  assert.equal(softwareColors(['Tool03', ...run]).get('Tool03'), colors.get('Tool03'))
})
