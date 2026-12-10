import type { DatasetRow, IntermediateComparison } from '../types.js'
import { COMPARISON_HEADINGS, SPECIES_HEADINGS, comparisonRows, speciesRows } from '../intermediate-comparison.js'
import { dataTable, node } from './dom.js'

/** A long table scrolls in its own box, so the page keeps the viewport's width and a reachable end. */
function scrolled (table: HTMLTableElement, label: string): HTMLElement {
  const box = node('div', '', 'table-scroll')
  box.tabIndex = 0
  box.setAttribute('role', 'region')
  box.setAttribute('aria-label', label)
  box.append(table)
  return box
}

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
    scrolled(dataTable(COMPARISON_HEADINGS, lines), 'Intermediate comparison per dataset')
  )
  const species = speciesRows(rows, files)
  if (species.length) {
    host.append(
      node('h3', 'Species-level columns'),
      node('p', 'Columns whose difference is one value per species, such as a species median repeated on every row; values are medians over the species\' shared precursors.', 'empty-note'),
      scrolled(dataTable(SPECIES_HEADINGS, species), 'Species-level columns per dataset')
    )
  }
}
