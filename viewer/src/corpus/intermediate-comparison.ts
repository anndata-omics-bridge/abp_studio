import type { DatasetRow, IntermediateComparison } from './types.js'

// Pure projection of the per-dataset comparison files; the viewer computes no comparison.

export const COMPARISON_HEADINGS = [
  'Software', 'Module', 'Dataset', 'Rows APB', 'Rows ProteoBench', 'Shared',
  'Only APB', 'Only ProteoBench', 'Species disagree', 'Most differing column', 'Fixed mods stripped'
]

/** The comparison step's document, or null for a file of another format. */
export function validatedIntermediateComparison (document: unknown): IntermediateComparison | null {
  const header = document && typeof document === 'object' ? document as Record<string, unknown> : {}
  if (header.format !== 'apb-studio-intermediate-comparison' || header.format_version !== 1 ||
      !Array.isArray(header.columns)) return null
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

/** One line per dataset with a comparison file, in the order of the given rows. */
export function comparisonRows (rows: DatasetRow[], files: Map<string, IntermediateComparison | null>): unknown[][] {
  return rows.flatMap(row => {
    const path = comparisonPath(row)
    const comparison = path == null ? null : files.get(path) ?? null
    if (!comparison) return []
    return [[
      row.software_name, row.module, row.input_file_parent,
      comparison.apb_rows, comparison.proteobench_rows, comparison.shared,
      comparison.only_apb, comparison.only_proteobench, comparison.species_disagreements,
      mostDiffering(comparison), comparison.fixed_modifications.join(', ') || 'none'
    ]]
  })
}
