// One vocabulary for download statuses, in every table and in the chart. The manifest
// writes the codes; a reader sees the labels. A status not listed here counts as failed.

export const DOWNLOADED = 'ok'

const STATUSES: ReadonlyMap<string, { label: string; failed: boolean }> = new Map([
  [DOWNLOADED, { label: 'Downloaded', failed: false }],
  ['not_selected', { label: 'Not selected for download', failed: false }],
  ['not downloaded', { label: 'Not downloaded', failed: false }],
  ['not_on_server', { label: 'Not on server', failed: true }],
  ['input_file_missing', { label: 'Input file missing', failed: true }]
])

export function statusLabel (status: string): string {
  return STATUSES.get(status)?.label ?? status
}

export function statusFailed (status: string): boolean {
  return STATUSES.get(status)?.failed ?? true
}
