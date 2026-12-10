import { fileLink } from '../../shared/file-links.js'
import type { CellComponent, ColumnDefinition } from '../../shared/tabulator.js'
import { statusLabel } from '../lib/status.js'
import type { FixtureFile, TableView, ZenodoDataset } from '../types.js'

const FILTER: Partial<ColumnDefinition> = {
  headerFilter: 'list',
  headerFilterParams: { valuesLookup: 'all', clearable: true }
}

function links (cell: CellComponent, fileUrl: (path: string) => string): HTMLElement {
  const list = document.createElement('div')
  list.className = 'zenodo-files'
  const files = cell.getValue() as FixtureFile[]
  for (const file of files) {
    list.append(fileLink(fileUrl(file.path), file.label, { directory: file.directory }))
  }
  return list
}

// The record's Zenodo page, where every dataset can be had whether or not it is downloaded.
function recordLink (cell: CellComponent): HTMLElement {
  const { record, recordUrl } = cell.getData() as ZenodoDataset
  if (recordUrl) return fileLink(recordUrl, record)
  const text = document.createElement('span')
  text.textContent = record
  return text
}

export function zenodoView (rows: ZenodoDataset[], fileUrl: (path: string) => string): TableView {
  return {
    key: 'zenodo',
    backend: 'table',
    title: `Zenodo datasets (${rows.length})`,
    rows: rows.map(row => ({ ...row, status: statusLabel(row.status) })),
    columns: [
      { title: 'Record', field: 'record', minWidth: 150, ...FILTER, formatter: recordLink },
      { title: 'Dataset', field: 'name', minWidth: 230, widthGrow: 3, headerFilter: 'input', formatter: 'textarea', variableHeight: true },
      { title: 'Software', field: 'software', minWidth: 105, ...FILTER },
      { title: 'Version', field: 'version', minWidth: 85 },
      { title: 'Status', field: 'status', minWidth: 170, ...FILTER },
      { title: 'Files', field: 'files', minWidth: 180, widthGrow: 2, headerSort: false, variableHeight: true, formatter: cell => links(cell, fileUrl) }
    ],
    options: { index: 'key', layout: 'fitColumns', height: '65vh', initialSort: [{ column: 'record', dir: 'asc' }] }
  }
}
