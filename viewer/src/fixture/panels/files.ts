import { fileLink } from '../../shared/file-links.js'
import type { StoreIndex, TableView } from '../types.js'

interface FileRow {
  name: string
  purpose: string
  href: string
  directory?: boolean
}

const STORE_FILES = [
  { name: 'downloads.csv', purpose: 'Download status and stored file paths for each dataset' },
  { name: 'catalog.csv', purpose: 'ProteoBench submission catalog' },
  { name: 'resources.csv', purpose: 'Reference FASTAs and sample annotations by module' }
]

export function filesView (
  index: StoreIndex | null, configUrl: (path: string) => string, fileUrl: (path: string) => string
): TableView {
  const rows: FileRow[] = [
    { name: 'proteobench.toml', purpose: 'Submission repositories, FASTAs, and sample annotations', href: configUrl('proteobench.toml') },
    { name: 'zenodo.toml', purpose: 'Zenodo records and the files Studio acquires from each', href: configUrl('zenodo.toml') },
    { name: 'corpuses/', purpose: 'Dataset selections for fixture download and corpus runs', href: configUrl('corpuses/'), directory: true }
  ]
  const available = new Set(index?.tables?.map(table => table.name))
  for (const file of STORE_FILES) {
    if (available.has(file.name)) rows.push({ ...file, href: fileUrl(file.name) })
  }
  if (index) rows.push({ name: 'index.json', purpose: 'Fixture store index', href: fileUrl('index.json') })
  return {
    key: 'files', backend: 'table', title: 'Acquisition files', rows,
    columns: [
      {
        title: 'File', field: 'name', minWidth: 155,
        formatter: cell => {
          const row = cell.getData() as FileRow
          return fileLink(row.href, row.name, { directory: row.directory })
        }
      },
      { title: 'Purpose', field: 'purpose', minWidth: 230, widthGrow: 2, formatter: 'textarea', variableHeight: true }
    ],
    options: { layout: 'fitColumns' }
  }
}
