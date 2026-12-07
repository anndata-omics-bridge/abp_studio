import type { ChartView, Count, CountRow, Group, GroupField, Submission, ZenodoDataset } from '../types.js'

// How the store's submissions divide up, grouped by whichever column the reader picks.
// Pure: rows and a field in, one view descriptor out.

const PROTEOBENCH = 'ProteoBench'
const PROTEOBENCH_COLOR = '#1f4f82'
const ZENODO_COLORS = ['#16857d', '#a74673', '#9062ba', '#4e7e38', '#bc562d', '#9b791d', '#4f7198', '#855348']

// What a reader can group by: the catalogue's categorical columns, nothing computed.
export const GROUPS: Group[] = [
  { field: 'software_name', label: 'Software' },
  { field: 'module', label: 'Module' },
  { field: 'software_version', label: 'Version' },
  { field: 'format', label: 'Format' },
  { field: 'status', label: 'Status' },
  { field: 'downloaded_on', label: 'Download date' },
  { field: 'source', label: 'Source' }
]

export const DEFAULT_GROUP = GROUPS[0].field

export function groupFor (field: string | undefined): Group {
  return GROUPS.find((group) => group.field === field) ?? GROUPS[0]
}

export function countRows (submissions: Submission[], zenodo: ZenodoDataset[]): CountRow[] {
  return [
    ...submissions,
    ...zenodo.map(row => ({
      source: `Zenodo · ${row.record}`,
      software_name: row.software,
      software_version: row.version,
      module: row.module,
      status: row.status
    }))
  ]
}

export function countsBy (rows: CountRow[], field: GroupField): Count[] {
  const counts = new Map<string, Count>()
  for (const row of rows) {
    const label = field === 'source' ? row.source ?? PROTEOBENCH : row[field] || 'unknown'
    const entry = counts.get(label) ?? { label, total: 0, downloaded: 0 }
    entry.total += 1
    if (row.status === 'ok') entry.downloaded += 1
    counts.set(label, entry)
  }
  const counted = [...counts.values()]
  // Plotly puts the first entry at the bottom of a horizontal chart, so dates ascend:
  // oldest at the bottom, newest at the top, the way a timeline reads.
  return field.startsWith('downloaded')
    ? counted.sort((a, b) => a.label.localeCompare(b.label))
    : counted.sort((a, b) => a.total - b.total || a.label.localeCompare(b.label))
}

function sourceTraces (rows: CountRow[], field: GroupField, labels: string[]): ChartView['traces'] {
  const grouped = new Map<string, CountRow[]>()
  for (const row of rows) {
    const source = row.source ?? PROTEOBENCH
    const group = grouped.get(source) ?? []
    group.push(row)
    grouped.set(source, group)
  }
  let zenodoColor = 0
  return [...grouped].sort(([a], [b]) => a.localeCompare(b)).flatMap(([source, sourceRows]) => {
    let color = PROTEOBENCH_COLOR
    if (source !== PROTEOBENCH) {
      color = ZENODO_COLORS[zenodoColor] ?? `hsl(${(zenodoColor * 137.508) % 360}, 50%, 42%)`
      zenodoColor += 1
    }
    const counts = new Map(countsBy(sourceRows, field).map(count => [count.label, count]))
    const downloaded = labels.map(label => counts.get(label)?.downloaded ?? 0)
    const pending = labels.map(label => (counts.get(label)?.total ?? 0) - (counts.get(label)?.downloaded ?? 0))
    const onDisk = downloaded.some(Boolean)
    const traces: ChartView['traces'] = []
    if (onDisk) traces.push({
      type: 'bar', orientation: 'h', name: source, legendgroup: source,
      x: downloaded, y: labels, marker: { color },
      hovertemplate: '%{y}: %{x} on disk<extra>%{fullData.name}</extra>'
    })
    if (pending.some(Boolean)) traces.push({
      type: 'bar', orientation: 'h', name: source, legendgroup: source, showlegend: !onDisk,
      x: pending, y: labels, marker: { color, pattern: { shape: '/' } },
      hovertemplate: '%{y}: %{x} not downloaded<extra>%{fullData.name}</extra>'
    })
    return traces
  })
}

export function overviewViews (rows: CountRow[], field: string = DEFAULT_GROUP): ChartView[] {
  const group = groupFor(field)
  const counts = countsBy(rows, group.field)
  const labels = counts.map((count) => count.label)
  return [{
    key: 'counts',
    backend: 'chart',
    title: `Datasets per ${group.label.toLowerCase()} (${counts.length})`,
    height: Math.max(230, 22 * counts.length + 132),
    traces: sourceTraces(rows, group.field, labels),
    layout: {
      barmode: 'stack',
      showlegend: true,
      legend: {
        orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom', traceorder: 'normal',
        title: { text: rows.some(row => row.status !== 'ok') ? 'Hatched = not downloaded' : '' }
      },
      margin: { l: 8, r: 16, t: 56, b: 38 },
      xaxis: { title: { text: 'datasets', standoff: 6 }, zeroline: false },
      yaxis: { automargin: true, type: 'category', categoryorder: 'array', categoryarray: labels }
    }
  }]
}
