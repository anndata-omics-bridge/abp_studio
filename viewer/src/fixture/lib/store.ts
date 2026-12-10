import type { CsvRow, Fact, FixtureFile, SiteLink, StoreIndex, Submission, SubmissionSummary, ZenodoDataset } from '../types.js'
import { DOWNLOADED } from './status.js'

// JSON contracts are checked once where files enter the viewer. Panels receive
// concrete store data, while arbitrary submission metadata remains unknown.
function record (value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${label}: expected an object`)
  }
  return value as Record<string, unknown>
}

function optionalString (value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new TypeError(`${field}: expected a string`)
  return value
}

function optionalStrings (value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string')) {
    throw new TypeError(`${field}: expected a list of strings`)
  }
  return value as string[]
}

function optionalNumber (value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`${field}: expected a finite number`)
  return value
}

export function parseStoreIndex (value: unknown): StoreIndex | null {
  if (value === null) return null
  const data = record(value, 'index.json')
  const index: StoreIndex = {
    root: optionalString(data.root, 'root'),
    submissionSummary: optionalString(data.submissionSummary, 'submissionSummary')
  }
  if (data.bytes !== undefined) {
    const bytes = record(data.bytes, 'bytes')
    index.bytes = {
      metadata: optionalNumber(bytes.metadata, 'bytes.metadata'),
      fasta: optionalNumber(bytes.fasta, 'bytes.fasta')
    }
  }
  if (data.fasta !== undefined) {
    if (!Array.isArray(data.fasta) || !data.fasta.every((name: unknown): name is string => typeof name === 'string')) {
      throw new TypeError('fasta: expected an array of file names')
    }
    index.fasta = data.fasta
  }
  if (data.tables !== undefined) {
    if (!Array.isArray(data.tables)) throw new TypeError('tables: expected an array')
    index.tables = data.tables.map((value: unknown) => {
      const table = record(value, 'table')
      const name = optionalString(table.name, 'table.name')
      const sizeBytes = optionalNumber(table.sizeBytes, 'table.sizeBytes')
      if (name === undefined || sizeBytes === undefined) throw new TypeError('table: name and sizeBytes are required')
      return { name, sizeBytes }
    })
  }
  if (data.zenodoRecords !== undefined) {
    const records = record(data.zenodoRecords, 'zenodoRecords')
    index.zenodoRecords = Object.fromEntries(Object.entries(records).map(([name, url]) => {
      const page = optionalString(url, `zenodoRecords.${name}`)
      if (page === undefined) throw new TypeError(`zenodoRecords.${name}: expected a string`)
      return [name, page]
    }))
  }
  return index
}

// Links a published site puts beside the viewer, such as back to its landing page. A
// viewer served on its own has none.
export function parseSite (value: unknown): SiteLink[] {
  if (value === null) return []
  const links = record(value, 'site.json').links
  if (!Array.isArray(links)) throw new TypeError('site.json links: expected an array')
  return links.map((value: unknown) => {
    const link = record(value, 'link')
    const label = optionalString(link.label, 'link.label')
    const href = optionalString(link.href, 'link.href')
    if (!label || !href) throw new TypeError('link: label and href are required')
    if (!['http:', 'https:'].includes(new URL(href, 'https://site.invalid/').protocol)) {
      throw new TypeError(`link ${href}: expected a relative or http(s) URL`)
    }
    return { label, href }
  })
}

export function parseSummary (value: unknown): SubmissionSummary | null {
  if (value === null) return null
  const data = record(value, 'submission summary')
  return {
    input_file: optionalString(data.input_file, 'input_file'),
    size_bytes: optionalNumber(data.size_bytes, 'size_bytes'),
    format: optionalString(data.format, 'format'),
    delimiter: optionalString(data.delimiter, 'delimiter'),
    rows: data.rows === null ? null : optionalNumber(data.rows, 'rows'),
    columns: data.columns === null ? null : optionalNumber(data.columns, 'columns'),
    column_names: optionalString(data.column_names, 'column_names'),
    parameter_files: optionalStrings(data.parameter_files, 'parameter_files'),
    downloaded_at: optionalString(data.downloaded_at, 'downloaded_at')
  }
}

function flag (value: string | undefined): boolean {
  return value === 'True' || value === 'true'
}

function number (value: string | undefined): number | null {
  return value === undefined || value === '' ? null : Number(value)
}

export function summaryPath (pattern: string, row: CsvRow): string {
  return pattern.replace('{repo_name}', row.repo_name ?? '').replace('{intermediate_hash}', row.intermediate_hash ?? '')
}

// downloads.csv marks what was stored when a download last wrote it. Only those submissions
// have a summary to ask for, so the viewer requests no file that cannot exist.
export function markedDownloaded (catalog: CsvRow[], downloads: CsvRow[]): CsvRow[] {
  const stored = new Set(downloads.filter(row => row.status === DOWNLOADED).map(row => row.dataset))
  return catalog.filter(row => stored.has(`${row.repo_name ?? ''}/${row.intermediate_hash ?? ''}`))
}

// A persisted per-submission summary says the files have landed. downloads.csv
// supplies a refusal reason only when no summary exists.
export function joinSubmissions (
  catalog: CsvRow[], downloads: CsvRow[], summaries: ReadonlyMap<string, SubmissionSummary | null>
): Submission[] {
  const downloaded = new Map(downloads.map((row) => [row.intermediate_hash, row]))
  return catalog.map((row) => {
    const download = downloaded.get(row.intermediate_hash)
    const summary = summaries.get(row.intermediate_hash ?? '')
    const refused = download && download.status !== 'ok' ? download.status ?? 'not downloaded' : 'not downloaded'
    return {
      module: row.module ?? '',
      repo_name: row.repo_name ?? '',
      intermediate_hash: row.intermediate_hash ?? '',
      software_name: row.software_name ?? '',
      software_version: row.software_version ?? '',
      nr_feature: number(row.nr_feature),
      is_temporary: flag(row.is_temporary),
      old_new: row.old_new ?? '',
      status: summary ? 'ok' : refused,
      input_file: summary?.input_file ?? '',
      size_mb: summary?.size_bytes === undefined ? null : summary.size_bytes / 1e6,
      format: summary?.format ?? '',
      delimiter: summary?.delimiter ?? '',
      rows: summary?.rows ?? null,
      columns: summary?.columns ?? null,
      column_names: summary?.column_names ?? '',
      parameter_files: summary?.parameter_files ?? [],
      downloaded_at: summary?.downloaded_at ?? '',
      downloaded_on: (summary?.downloaded_at ?? '').slice(0, 10)
    }
  })
}

function zenodoFiles (row: CsvRow, key: string): FixtureFile[] {
  if (row.status !== 'ok') return []
  const paths = new Set([row.input_file_path, ...(row.vendor_parameter_file_paths ?? '').split(';')])
  const files: FixtureFile[] = []
  for (const path of paths) {
    if (!path?.startsWith(`${key}/`)) continue
    const parts = path.split('/')
    if (parts.some(part => !part || part === '.' || part === '..')) continue
    files.push({ path, label: parts.at(-1) ?? path })
  }
  if (row.dataset_dir === key || row.input_file_path === key) {
    files.push({ path: key, label: 'Browse files', directory: true })
  }
  return files
}

export function zenodoDatasets (downloads: CsvRow[], recordPages: Record<string, string> = {}): ZenodoDataset[] {
  const datasets: ZenodoDataset[] = []
  for (const row of downloads) {
    const key = row.dataset ?? ''
    const match = /^zenodo\/([a-z][a-z0-9_-]*)\/([A-Za-z0-9][A-Za-z0-9_.-]*)$/.exec(key)
    if (!match) continue
    const [, record, name] = match
    datasets.push({
      key, record, name,
      recordUrl: recordPages[record] ?? '',
      module: row.module ?? '',
      software: row.software_name ?? '',
      version: row.software_version ?? '',
      status: row.status || 'unknown',
      files: zenodoFiles(row, key)
    })
  }
  return datasets
}

// Each size in the largest unit that keeps it at one or more.
export function formatBytes (bytes: number): string {
  const units: Array<[number, string, number]> = [[1e9, 'GB', 2], [1e6, 'MB', 1], [1e3, 'kB', 1]]
  const [scale, unit, digits] = units.find(([size]) => bytes >= size) ?? [1, 'B', 0]
  return `${(bytes / scale).toFixed(digits)} ${unit}`
}

export function storageRows (index: StoreIndex | null, downloaded: SubmissionSummary[] = [], zenodoDownloaded = 0): Fact[] {
  const zenodoCount = { key: 'Zenodo datasets downloaded', value: String(zenodoDownloaded) }
  if (!index) return [{ key: 'Store', value: 'index.json not available' }, zenodoCount]
  const bytes = downloaded.reduce((total, summary) => total + (summary.size_bytes ?? 0), 0)
  const fasta = index.fasta ?? []
  return [
    { key: 'Submissions downloaded', value: String(downloaded.length) },
    zenodoCount,
    { key: 'ProteoBench vendor tables size', value: formatBytes(bytes) },
    { key: 'Metadata size', value: formatBytes(index.bytes?.metadata ?? 0) },
    ...(fasta.length ? fasta.map(name => ({ key: 'FASTA file', value: name })) : [{ key: 'FASTA files', value: 'none' }]),
    { key: 'FASTA size', value: formatBytes(index.bytes?.fasta ?? 0) },
    ...(index.tables ?? []).map((table) => ({ key: table.name, value: formatBytes(table.sizeBytes) }))
  ]
}

// ProteoBench's metadata permits bare NaN/Infinity; the catalogue reader also
// treats these missing numeric values as null.
export function parseSubmissionJson (text: string): unknown {
  if (!text.trim()) return null
  return JSON.parse(text.replace(/:\s*(NaN|-?Infinity)\s*(?=[,}\]])/g, ': null')) as unknown
}
