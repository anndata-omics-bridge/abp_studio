import type { ColumnDefinition, Options, Tabulator } from '../../shared/tabulator.js'
import { TabulatorFull } from '../../shared/tabulator.js'

// The table boundary follows the fixture viewer's adapter: TabulatorFull is pinned
// behind one module, construction waits for tableBuilt, and callers own the handle.

const DEFAULTS: Options = {
  layout: 'fitDataFill',
  placeholder: 'No rows',
  columnDefaults: { headerHozAlign: 'left', resizable: true }
}

/** A header filter is labelled by its column, so a screen reader says what it filters. */
function labelledFilters (columns: ColumnDefinition[], options: Options): ColumnDefinition[] {
  return columns.map(column => (column.headerFilter ?? options.columnDefaults?.headerFilter) && column.field
    ? { headerFilterParams: { elementAttributes: { 'aria-label': `Filter ${column.title || column.field}` } }, ...column }
    : column)
}

/** Mount one table and wait until its methods are ready. */
export async function mountTable (host: HTMLElement, rows: object[], columns: ColumnDefinition[], options: Options = {}): Promise<Tabulator> {
  host.replaceChildren()
  const table = new TabulatorFull(host, {
    ...DEFAULTS,
    ...options,
    columnDefaults: {
      ...DEFAULTS.columnDefaults,
      ...(options.columnDefaults ?? {})
    },
    data: rows,
    columns: labelledFilters(columns, options)
  })
  await new Promise<void>(resolve => table.on('tableBuilt', resolve))
  return table
}
