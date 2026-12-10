// Recorded paths are where a run executed, often a container's (/data/..., /opt/...).
// A reader sees them relative to the run folder or the fixture store; the linked raw
// files keep the recorded values.

/** The run folder relative to the run store, and the fixture store's recorded path. */
export interface PathRoots { run: string; dataRoot: string }

/** A recorded absolute path shown relative to its run or the fixture store, else by its name. */
export function displayPath (path: string, { run, dataRoot }: PathRoots): string {
  // Log text keeps its paths: only a whole value without white space is a path.
  if (!path.startsWith('/') || /\s/.test(path)) return path
  const trimmed = path.replace(/\/+$/, '')
  const marker = run ? `/${run.replace(/^\/+|\/+$/g, '')}` : ''
  if (marker && trimmed.endsWith(marker)) return marker.slice(1)
  const inRun = marker ? trimmed.indexOf(`${marker}/`) : -1
  if (inRun >= 0) return trimmed.slice(inRun + marker.length + 1)
  const store = dataRoot.replace(/\/+$/, '')
  if (store && trimmed.startsWith(`${store}/`)) return trimmed.slice(store.length + 1)
  return trimmed.split('/').at(-1) || path
}

/** A JSON value with every string that is an absolute path shown by displayPath. */
export function displayPaths (value: unknown, roots: PathRoots): unknown {
  if (typeof value === 'string') return displayPath(value, roots)
  if (Array.isArray(value)) return value.map(item => displayPaths(item, roots))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, displayPaths(item, roots)]))
  }
  return value
}
