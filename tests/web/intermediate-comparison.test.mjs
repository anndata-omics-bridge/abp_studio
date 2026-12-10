import assert from 'node:assert/strict'
import { test } from 'node:test'
import { comparisonPath, comparisonRows, speciesRows, validatedIntermediateComparison } from '../../viewer/src/corpus/intermediate-comparison.ts'

const comparison = {
  format: 'apb-studio-intermediate-comparison',
  format_version: 2,
  apb_rows: 3,
  proteobench_rows: 4,
  apb_duplicates: 0,
  proteobench_duplicates: 1,
  columns_only_apb: [],
  columns_only_proteobench: [],
  fixed_modifications: ['C[Carbamidomethyl]'],
  shared: 2,
  only_apb: 1,
  only_proteobench: 1,
  only_apb_examples: ['FG/2'],
  only_proteobench_examples: ['HI/2'],
  species_disagreements: 1,
  species_disagreement_examples: [{ precursor: 'DE/2', apb: 'YEAST', proteobench: 'HUMAN' }],
  columns: [
    { column: 'log2_A_vs_B', compared: 2, differing: 1, median_abs_difference: 0.25, max_abs_difference: 0.5, precursor_at_max: 'DE/2' },
    { column: 'CV_A', compared: 2, differing: 0, median_abs_difference: 0, max_abs_difference: 0, precursor_at_max: 'AC/2' }
  ],
  species_differences: [
    { column: 'log2_empirical_median', species: 'HUMAN', compared: 1, apb: 0.1, proteobench: 0.1, difference: 0 },
    { column: 'log2_empirical_median', species: 'YEAST', compared: 1, apb: 1.002, proteobench: 1, difference: 0.002 }
  ]
}

const row = (path, status = 'succeeded') => ({
  label: 'FragPipe 23.0 · dda_qexactive',
  software_name: 'FragPipe',
  module: 'dda_qexactive',
  input_file_parent: '95eea5d8',
  record: {
    steps: [
      { name: 'run', status: 'succeeded', outputs: [{ role: 'result', path: '/run/scored.h5ad' }] },
      { name: 'compare-intermediate', status, outputs: [{ role: 'intermediate_comparison', path }] }
    ]
  }
})

test('only the comparison step\'s own format is accepted', () => {
  assert.equal(validatedIntermediateComparison(comparison), comparison)
  assert.equal(validatedIntermediateComparison({ ...comparison, format: 'apb-studio-oddities' }), null)
  assert.equal(validatedIntermediateComparison({ ...comparison, format_version: 1 }), null)
  assert.equal(validatedIntermediateComparison(null), null)
})

test('a dataset line names the dataset by its label and shows the counts and its most differing column', () => {
  const files = new Map([['/a/intermediate_comparison.json', comparison]])

  assert.deepEqual(comparisonRows([row('/a/intermediate_comparison.json')], files), [[
    'FragPipe 23.0 · dda_qexactive', 3, 4, 2, 1, 1, 1,
    'log2_A_vs_B (1 of 2, max |Δ| 0.500)', 'log2_empirical_median (max |Δ| 0.00200)',
    'C[Carbamidomethyl]'
  ]])
})

test('species-level columns list APB beside ProteoBench per species', () => {
  const files = new Map([['/a/intermediate_comparison.json', comparison]])

  assert.deepEqual(speciesRows([row('/a/intermediate_comparison.json')], files), [
    ['FragPipe 23.0 · dda_qexactive', 'log2_empirical_median', 'HUMAN', 1, 0.1, 0.1, 0],
    ['FragPipe 23.0 · dda_qexactive', 'log2_empirical_median', 'YEAST', 1, 1.002, 1, 0.002]
  ])
})

test('a dataset without a succeeded comparison, or whose file is unread, has no line', () => {
  assert.equal(comparisonPath(row('/b/intermediate_comparison.json', 'failed')), null)
  assert.deepEqual(comparisonRows([row('/c/intermediate_comparison.json')], new Map()), [])
})
