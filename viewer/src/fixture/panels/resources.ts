import { fileLink } from '../../shared/file-links.js'
import type { CellComponent, ColumnDefinition } from '../../shared/tabulator.js'
import type { CsvRow, TableView } from '../types.js'

// Which FASTA and SDRF each module uses, and whether each is on disk. A stored file is a
// link; a FASTA downloads rather than opening, being hundreds of megabytes of text.

const PRESENT: Partial<ColumnDefinition> = { formatter: 'tickCross', hozAlign: 'center', width: 90 }

function storedFile (fileUrl: (path: string) => string, presentField: string, download: boolean) {
  return (cell: CellComponent): HTMLElement => {
    const path = String(cell.getValue() ?? '')
    const present = (cell.getData() as Record<string, unknown>)[presentField] === true
    if (!present || !path) {
      const text = document.createElement('span')
      text.textContent = path
      return text
    }
    return fileLink(fileUrl(path), path, { download })
  }
}

export function resourcesView (rows: CsvRow[], fileUrl: (path: string) => string): TableView {
  const typed = rows.map((row) => ({
    ...row,
    fasta_present: row.fasta_present === 'True',
    sdrf_present: row.sdrf_present === 'True'
  }))
  const columns: ColumnDefinition[] = [
    { title: 'Module', field: 'module', width: 150 },
    { title: 'FASTA', field: 'fasta', formatter: storedFile(fileUrl, 'fasta_present', true) },
    { title: 'Present', field: 'fasta_present', ...PRESENT },
    { title: 'SDRF', field: 'sdrf', formatter: storedFile(fileUrl, 'sdrf_present', false) },
    { title: 'Present', field: 'sdrf_present', ...PRESENT }
  ]
  return {
    key: 'resources',
    backend: 'table',
    title: 'Module resources',
    rows: typed,
    columns,
    options: { layout: 'fitColumns' }
  }
}
