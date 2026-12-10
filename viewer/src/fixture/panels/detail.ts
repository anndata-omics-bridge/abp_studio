import { fileLink } from '../../shared/file-links.js'
import type { CellComponent, ColumnDefinition } from '../../shared/tabulator.js'
import { statusLabel } from '../lib/status.js'
import type { Submission, View } from '../types.js'

// One submission in depth: its facts, its columns, its metadata, its parameter files.
// Pure: data in, view descriptors out.

const FACTS: Array<[keyof Submission, string]> = [
  ['module', 'Module'],
  ['repo_name', 'Results repository'],
  ['intermediate_hash', 'Hash'],
  ['software_name', 'Software'],
  ['software_version', 'Version'],
  ['nr_feature', 'Features'],
  ['status', 'Download status'],
  ['downloaded_at', 'Downloaded'],
  ['input_file', 'Input file'],
  ['format', 'Format'],
  ['delimiter', 'Delimiter'],
  ['rows', 'Rows'],
  ['columns', 'Columns'],
  ['parameter_files', 'Parameter files']
]

// Facts that are stored files, so the reader can open or download them.
const FILE_FACTS: ReadonlySet<keyof Submission> = new Set(['input_file', 'parameter_files'])

interface FactRow { key: string; value: string | number | boolean; paths: string[] }

function factValue (fileUrl: (path: string) => string) {
  return (cell: CellComponent): HTMLElement => {
    const { value, paths } = cell.getData() as FactRow
    const element = document.createElement('div')
    if (!paths.length) {
      element.textContent = String(value)
      return element
    }
    element.className = 'fact-links'
    for (const path of paths) element.append(fileLink(fileUrl(path), path))
    return element
  }
}

export function detailViews (
  row: Submission, metadata: unknown, parameterTexts: string[], fileUrl: (path: string) => string
): View[] {
  const facts: FactRow[] = FACTS.map(([field, key]) => {
    const value = field === 'status' ? statusLabel(row.status) : row[field]
    const paths = FILE_FACTS.has(field) ? [value].flat().filter((path): path is string => typeof path === 'string' && path !== '') : []
    return { key, value: Array.isArray(value) ? value.join('; ') : value ?? '', paths }
  })
  const columns: ColumnDefinition[] = [
    { title: '', field: 'key', width: 180 },
    { title: '', field: 'value', formatter: factValue(fileUrl), variableHeight: true }
  ]
  const parameters: View[] = row.parameter_files.length
    ? row.parameter_files.map((path, index) => ({
      key: `detail-parameters-${index}`,
      backend: 'note',
      title: `Parameter file ${path.split('/').at(-1) ?? path}`,
      text: parameterTexts[index] ?? ''
    }))
    : [{ key: 'detail-parameters', backend: 'note', title: 'Parameter file', text: 'not downloaded yet' }]
  return [
    {
      key: 'detail-facts',
      backend: 'table',
      title: 'Submission',
      rows: facts,
      columns,
      options: { layout: 'fitColumns', headerVisible: false }
    },
    {
      key: 'detail-columns',
      backend: 'note',
      title: `Column names (${row.columns ?? 0})`,
      text: row.column_names ? row.column_names.split('|').join('\n') : 'not summarised yet'
    },
    {
      key: 'detail-metadata',
      backend: 'note',
      title: 'Submission JSON',
      text: metadata ? JSON.stringify(metadata, null, 2) : 'not catalogued yet'
    },
    ...parameters
  ]
}
