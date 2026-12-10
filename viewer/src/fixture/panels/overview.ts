import { DOWNLOADED, statusFailed, statusLabel } from '../lib/status.js'
import type { ChartView, Count, CountRow, Group, GroupField, LegendItem, Submission, ZenodoDataset } from '../types.js'

// How the store's datasets divide up, grouped by whichever column the reader picks.
// Pure: rows and a field in, one view descriptor out.

const PROTEOBENCH = 'ProteoBench'
const PROTEOBENCH_COLOR = '#1f4f82'
const ZENODO_COLORS = ['#16857d', '#a74673', '#9062ba', '#4e7e38', '#bc562d', '#9b791d', '#4f7198', '#855348']
const PATTERN_KEY_COLOR = '#5c6570'

const valueOf = (field: GroupField) => (row: CountRow): string => row[field] || 'unknown'

// What a reader can group by: the catalogue's categorical columns, nothing computed.
export const GROUPS: Group[] = [
  { field: 'software_name', label: 'Software', plural: 'software', labelOf: valueOf('software_name') },
  { field: 'module', label: 'Module', plural: 'modules', labelOf: valueOf('module') },
  {
    field: 'software_version',
    label: 'Version',
    plural: 'versions',
    // A version names nothing without its software: 2.1.0 is an AlphaDIA and a DIA-NN release.
    labelOf: row => `${row.software_name || 'unknown'} ${row.software_version || '(no version)'}`
  },
  { field: 'format', label: 'Format', plural: 'formats', labelOf: valueOf('format'), proteobenchOnly: true },
  { field: 'downloaded_on', label: 'Download date', plural: 'dates', labelOf: valueOf('downloaded_on'), proteobenchOnly: true },
  { field: 'source', label: 'Source', plural: 'sources', labelOf: row => row.source ?? PROTEOBENCH }
]

export const DEFAULT_GROUP = GROUPS[0].field

export function groupFor (field: string | undefined): Group {
  return GROUPS.find((group) => group.field === field) ?? GROUPS[0]
}

export function countRows (submissions: Submission[], zenodo: ZenodoDataset[]): CountRow[] {
  const modules = new Set(submissions.map(row => row.module))
  return [
    ...submissions,
    ...zenodo.map(row => {
      const source = `Zenodo · ${row.record}`
      return {
        source,
        software_name: row.software,
        software_version: row.version,
        // A Zenodo dataset's module is a ProteoBench module, a PRIDE or MassIVE project, or
        // its record's own name; only a ProteoBench module groups with the submissions.
        module: modules.has(row.module) ? row.module : source,
        status: row.status
      }
    })
  ]
}

function counted (rows: CountRow[], group: Group): CountRow[] {
  return group.proteobenchOnly ? rows.filter(row => row.source === undefined) : rows
}

export function countsBy (rows: CountRow[], field: GroupField): Count[] {
  const group = groupFor(field)
  const counts = new Map<string, Count>()
  for (const row of counted(rows, group)) {
    const label = group.labelOf(row)
    const entry = counts.get(label) ?? { label, total: 0, downloaded: 0 }
    entry.total += 1
    if (row.status === DOWNLOADED) entry.downloaded += 1
    counts.set(label, entry)
  }
  const all = [...counts.values()]
  // Plotly puts the first entry at the bottom of a horizontal chart, so dates ascend:
  // oldest at the bottom, newest at the top, the way a timeline reads.
  return field === 'downloaded_on'
    ? all.sort((a, b) => a.label.localeCompare(b.label))
    : all.sort((a, b) => a.total - b.total || a.label.localeCompare(b.label))
}

function colorOf (source: string, zenodoIndex: number): string {
  if (source === PROTEOBENCH) return PROTEOBENCH_COLOR
  return ZENODO_COLORS[zenodoIndex] ?? `hsl(${(zenodoIndex * 137.508) % 360}, 50%, 42%)`
}

function patternOf (status: string): 'hatched' | 'crossed' {
  return statusFailed(status) ? 'crossed' : 'hatched'
}

const PLOTLY_SHAPES = { hatched: '/', crossed: 'x' } as const

interface Chart { traces: ChartView['traces']; legend: LegendItem[] }

// One solid bar per source for what is downloaded, then one patterned bar per source and
// status for what is not: the pattern and the hover name the status.
function sourceTraces (rows: CountRow[], group: Group, labels: string[]): Chart {
  const bySource = new Map<string, CountRow[]>()
  for (const row of rows) {
    const source = row.source ?? PROTEOBENCH
    bySource.set(source, [...bySource.get(source) ?? [], row])
  }
  const traces: ChartView['traces'] = []
  const legend: LegendItem[] = []
  const statuses = new Set<string>()
  let zenodoIndex = 0
  for (const [source, sourceRows] of [...bySource].sort(([a], [b]) => a.localeCompare(b))) {
    const color = colorOf(source, zenodoIndex)
    if (source !== PROTEOBENCH) zenodoIndex += 1
    legend.push({ label: source, color })
    const tally = (status: string): number[] => labels.map(label =>
      sourceRows.filter(row => (row.status ?? 'unknown') === status && group.labelOf(row) === label).length)
    const downloaded = tally(DOWNLOADED)
    if (downloaded.some(Boolean)) traces.push({
      type: 'bar', orientation: 'h', name: source, x: downloaded, y: labels, marker: { color },
      hovertemplate: `%{y}: %{x} ${statusLabel(DOWNLOADED).toLowerCase()}<extra>%{fullData.name}</extra>`
    })
    const pending = [...new Set(sourceRows.map(row => row.status ?? 'unknown'))].filter(status => status !== DOWNLOADED).sort()
    for (const status of pending) {
      statuses.add(status)
      traces.push({
        type: 'bar', orientation: 'h', name: source, x: tally(status), y: labels,
        marker: { color, pattern: { shape: PLOTLY_SHAPES[patternOf(status)] } },
        hovertemplate: `%{y}: %{x} ${statusLabel(status).toLowerCase()}<extra>%{fullData.name}</extra>`
      })
    }
  }
  for (const status of [...statuses].sort()) {
    legend.push({ label: statusLabel(status), color: PATTERN_KEY_COLOR, pattern: patternOf(status) })
  }
  return { traces, legend }
}

export function overviewViews (rows: CountRow[], field: string = DEFAULT_GROUP): ChartView[] {
  const group = groupFor(field)
  const shown = counted(rows, group)
  const counts = countsBy(shown, group.field)
  const labels = counts.map((count) => count.label)
  const noun = group.proteobenchOnly ? 'ProteoBench submissions' : 'Datasets'
  const groupName = group.label.toLowerCase()
  const { traces, legend } = sourceTraces(shown, group, labels)
  return [{
    key: 'counts',
    backend: 'chart',
    title: `${noun} per ${groupName} (${counts.length} ${counts.length === 1 ? groupName : group.plural})`,
    height: Math.max(160, 22 * counts.length + 70),
    traces,
    legend,
    layout: {
      barmode: 'stack',
      showlegend: false,
      margin: { l: 8, r: 16, t: 8, b: 38 },
      xaxis: { title: { text: 'datasets', standoff: 6 }, zeroline: false },
      yaxis: { automargin: true, type: 'category', categoryorder: 'array', categoryarray: labels }
    }
  }]
}
