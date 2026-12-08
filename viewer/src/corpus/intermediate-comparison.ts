import type { DatasetRow, IntermediateComparison } from './types.js'

// Pure projection of the per-dataset comparison files; the viewer computes no comparison.

export const COMPARISON_HEADINGS = [
  'Software', 'Module', 'Dataset', 'Rows APB', 'Rows ProteoBench', 'Shared',
  'Only APB', 'Only ProteoBench', 'Species disagree', 'Most differing column',
  'Species-level columns', 'Fixed mods stripped'
]

export const SPECIES_HEADINGS = ['Software', 'Dataset', 'Column', 'Species', 'Shared', 'APB', 'ProteoBench', 'Δ']

/** The comparison step's document, or null for a file of another format. */
export function validatedIntermediateComparison (document: unknown): IntermediateComparison | null {
  const header = document && typeof document === 'object' ? document as Record<string, unknown> : {}
  if (header.format !== 'apb-studio-intermediate-comparison' || header.format_version !== 2 ||
      !Array.isArray(header.columns) || !Array.isArray(header.species_differences)) return null
  return header as unknown as IntermediateComparison
}

/** The comparison file each dataset's succeeded steps wrote, by its recorded path. */
export function comparisonPath (row: DatasetRow): string | null {
  for (const step of row.record?.steps ?? []) {
    if (step.status !== 'succeeded') continue
    const output = (step.outputs ?? []).find(artifact => artifact.role === 'intermediate_comparison')
    if (output) return output.path
  }
  return null
}

function mostDiffering (comparison: IntermediateComparison): string {
  const differing = comparison.columns.filter(column => column.differing > 0)
  if (!differing.length) return 'none'
  const top = differing.reduce((best, column) => column.differing > best.differing ? column : best)
  const largest = top.max_abs_difference == null ? '' : `, max |Δ| ${top.max_abs_difference.toPrecision(3)}`
  return `${top.column} (${top.differing} of ${top.compared}${largest})`
}

function speciesLevel (comparison: IntermediateComparison): string {
  const largest = new Map<string, number>()
  for (const item of comparison.species_differences) {
    largest.set(item.column, Math.max(largest.get(item.column) ?? 0, Math.abs(item.difference)))
  }
  if (!largest.size) return 'none'
  return [...largest].map(([column, value]) => `${column} (max |Δ| ${value.toPrecision(3)})`).join(', ')
}

function comparisonOf (row: DatasetRow, files: Map<string, IntermediateComparison | null>): IntermediateComparison | null {
  const path = comparisonPath(row)
  return path == null ? null : files.get(path) ?? null
}

/** One line per dataset with a comparison file, in the order of the given rows. */
export function comparisonRows (rows: DatasetRow[], files: Map<string, IntermediateComparison | null>): unknown[][] {
  return rows.flatMap(row => {
    const comparison = comparisonOf(row, files)
    if (!comparison) return []
    return [[
      row.software_name, row.module, row.input_file_parent,
      comparison.apb_rows, comparison.proteobench_rows, comparison.shared,
      comparison.only_apb, comparison.only_proteobench, comparison.species_disagreements,
      mostDiffering(comparison), speciesLevel(comparison),
      comparison.fixed_modifications.join(', ') || 'none'
    ]]
  })
}

/** One line per dataset, species-level column and species: APB's value beside ProteoBench's. */
export function speciesRows (rows: DatasetRow[], files: Map<string, IntermediateComparison | null>): unknown[][] {
  return rows.flatMap(row => (comparisonOf(row, files)?.species_differences ?? []).map(item => [
    row.software_name, row.input_file_parent, item.column, item.species, item.compared,
    item.apb, item.proteobench, item.difference
  ]))
}
