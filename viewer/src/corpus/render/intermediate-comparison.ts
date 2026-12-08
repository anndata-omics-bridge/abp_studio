import type { DatasetRow, IntermediateComparison } from '../types.js'
import { COMPARISON_HEADINGS, comparisonRows } from '../intermediate-comparison.js'
import { dataTable, node } from './dom.js'

/** APB's ProteoBench intermediate against ProteoBench's own, one line per compared dataset. */
export function renderIntermediateComparison (
  host: HTMLElement, rows: DatasetRow[], files: Map<string, IntermediateComparison | null>
): void {
  host.replaceChildren(node('h2', 'Intermediate comparison'))
  const lines = comparisonRows(rows, files)
  if (!lines.length) {
    host.append(node('p', 'No dataset in the selection has an intermediate comparison. Scoring workflows write one where the fixture store holds ProteoBench\'s result_performance.csv.', 'empty-note'))
    return
  }
  host.append(
    node('p', `APB's result_performance.csv against ProteoBench's, joined on precursor ion with fixed modifications stripped; ${lines.length} of ${rows.length} datasets in the selection.`, 'empty-note'),
    dataTable(COMPARISON_HEADINGS, lines)
  )
}
