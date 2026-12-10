import { emptyCsv, readCatalog, readInputKinds, readProteobenchReferences, readStore, readStoreJson } from './lib/fetch.js'
import type { ProteobenchReference } from './lib/fetch.js'
import { emptyDatasetFilters, filterDatasets } from './filters.js'
import {
  chartViews,
  counts,
  datasetNames,
  datasetRows,
  runChoices,
  scientificOutputExtensions,
  statusFractions,
  workflowSteps
} from './model.js'
import { createDetailPanel } from './panels/detail.js'
import { createScoresPanel } from './panels/scores.js'
import { createProteobenchScoresPanel } from './panels/proteobench-scores.js'
import { representationScores } from './scores.js'
import { validatedOddities, withOddities } from './oddities.js'
import { renderOdditiesSummary } from './render/oddities.js'
import { validatedSearchSettings } from './search-settings.js'
import { renderSearchSettings } from './render/search-settings.js'
import { validatedIntermediateComparison } from './intermediate-comparison.js'
import { renderIntermediateComparison } from './render/intermediate-comparison.js'
import { parsedViewLink, viewLinkUrl } from './view-link.js'
import type { ViewLink } from './view-link.js'
import type { RepresentationSummary } from './scores.js'
import { createSettingsPanel } from './panels/settings.js'
import { createVisualizationPanel } from './panels/visualizations.js'
import { artifactStorePath, representationIonVariables, validatedRepresentation } from './representation.js'
import { mountTable } from './render/tabulator.js'
import { validatedToolTimings } from './tool-timings.js'
import type { CorpusApp } from './shell/corpus-app.js'
import './shell/corpus-app.js'
import '../shared/attribution.js'
import { loadSiteLinks } from '../shared/site.js'
import './app.css'
import './representation.css'
import './json-viewer.css'
import type { ColumnDefinition, Tabulator } from '../shared/tabulator.js'
import type { Artifact, CatalogRun, CsvRows, DatasetName, DatasetReport, DatasetRow, InputKind, IntermediateComparison, Operation, RunChoice, RunManifest, RunOddities, RunSearchSettings, ToolTimings } from './types.js'
import type { ExecutionSettings } from './panels/settings.js'

type DetailPanel = ReturnType<typeof createDetailPanel>
type SettingsPanel = ReturnType<typeof createSettingsPanel>
type VisualizationPanel = ReturnType<typeof createVisualizationPanel>
type ScoresPanel = ReturnType<typeof createScoresPanel>
interface ViewerState {
  run: string
  requested: string
  manifestStamp: string
  operationStamp: string
  /** The shown run's operation status; the viewer polls only while it is `running`. */
  operationStatus: string
  manifest: RunManifest | null
  corpus: CsvRows
  /** The corpus file's inventory, `dataset,note`, as the run froze it. */
  inventory: CsvRows
  /** ProteoBench's JSON per submission, as the run recorded it; null until read. */
  references: Map<string, ProteobenchReference> | null
  names: Map<string, DatasetName>
  inputMetadata: CsvRows
  inputKinds: Record<string, InputKind>
  workflowRows: CsvRows
  rows: DatasetRow[]
  reports: Map<string, DatasetReport>
  timingFiles: Map<string, ToolTimings | null>
  comparisonFiles: Map<string, IntermediateComparison | null>
  representationFiles: Map<string, RepresentationSummary | null>
  oddities: RunOddities | null
  odditiesStamp: string
  searchSettings: RunSearchSettings | null
  searchSettingsStamp: string
  table: Tabulator | null
  /** Set while a run's first load still reads the files that charts and scores need. */
  chartsPending: boolean
}
interface ArtifactEntry { row: DatasetRow; artifact: Artifact }

// Composition root. Server files enter through lib/fetch.js, pure model projections
// become views, and panel adapters own DOM-heavy rendering.

const state: ViewerState = {
  run: '',
  requested: '',
  manifestStamp: '',
  operationStamp: '',
  operationStatus: '',
  manifest: null,
  corpus: emptyCsv(),
  inventory: emptyCsv(),
  references: null,
  names: new Map(),
  inputMetadata: emptyCsv(),
  inputKinds: {},
  workflowRows: emptyCsv(),
  rows: [],
  reports: new Map(),
  timingFiles: new Map(),
  comparisonFiles: new Map(),
  representationFiles: new Map(),
  oddities: null,
  odditiesStamp: '',
  searchSettings: null,
  searchSettingsStamp: '',
  table: null,
  chartsPending: false
}

let selectionRender = Promise.resolve()
let pendingView: ViewLink | null = null
let refreshing = false
let refreshPending = false
let refreshTimer: number | undefined
/** Refreshes failed in a row; a failed read is retried, less often each time. */
let failures = 0

function host (app: CorpusApp, id: string) { return app.hostFor(id) }

/** Score comparison and ProteoBench scores exist only for runs using apb-proteobench. */
function proteobenchTab (app: CorpusApp) { return app.insightTab === 'scores' || app.insightTab === 'proteobench-scores' }

/** The run's software names, sorted: every chart and legend colours by this list. */
function runSoftware (): string[] {
  return [...new Set(state.rows.map(row => row.software_name))].sort()
}

/** A ProteoBench JSON's software version; ProteoBench writes "nan" for none. */
function softwareVersion (document: unknown): string {
  const version = document && typeof document === 'object' && 'software_version' in document ? document.software_version : null
  return typeof version === 'string' && version.trim() !== 'nan' ? version.trim() : ''
}

/** The versions the run recorded beside its ProteoBench submissions, for dataset labels. */
async function readVersions (directory: string): Promise<Map<string, string>> {
  try {
    state.references = await readProteobenchReferences(directory)
  } catch (error) {
    // Labels go without versions; Score comparison reads the file again and reports the error.
    console.warn(`Cannot read ProteoBench references for ${directory}: ${error}`)
    return new Map()
  }
  return new Map([...state.references].map(([input, reference]) => [input, softwareVersion(reference.document)]))
}

function ionDimensions (): Map<string, number | null> {
  return new Map([...state.representationFiles].map(([path, summary]) => [path, summary?.ionVariables ?? null]))
}

async function readRepresentation (path: string) {
  const document = await readStoreJson(path)
  return document ? validatedRepresentation(document) : null
}

async function table (target: HTMLElement, rows: DatasetRow[], columns: ColumnDefinition[]) {
  return mountTable(target, rows, columns.map(column => column.field
    ? { headerFilter: 'input', ...column }
    : column), {
    height: '55vh',
    placeholder: 'No records',
    columnDefaults: { formatter: 'plaintext' }
  })
}

function destroyTables () {
  if (state.table) state.table.destroy()
  state.table = null
}

/** The status bar measures against the run's whole inventory, so it fills while reports are read. */
function updateSummary (app: CorpusApp, status: string, rows: number, summary: Record<string, number>, steps: string[], total = rows) {
  app.status = status
  app.counts = `${rows} datasets · ${Object.entries(summary)
    .map(([name, count]) => `${count} ${name}`)
    .join(' · ')}`
  app.steps = `Steps: ${steps.join(' → ') || 'none recorded'}`
  app.fractions = statusFractions(summary, total)
}

async function loadRun (app: CorpusApp, detail: DetailPanel, settings: SettingsPanel, visualizations: VisualizationPanel, scores: ScoresPanel, choice: RunChoice) {
  const directory = choice.path.slice(0, -'/run.json'.length)
  const runChanged = directory !== state.run
  state.manifest = null
  await selectionRender.catch(() => {})
  if (runChanged) {
    detail.reset()
    app.datasetFilters = emptyDatasetFilters()
  }
  destroyTables()
  host(app, 'datasets').replaceChildren()
  state.run = directory
  state.rows = []
  app.datasets = []
  app.outputExtensions = null
  state.manifestStamp = ''
  state.reports.clear()
  state.timingFiles.clear()
  state.comparisonFiles.clear()
  state.representationFiles.clear()
  state.oddities = null
  state.odditiesStamp = ''
  state.searchSettings = null
  state.searchSettingsStamp = ''
  state.operationStamp = ''
  state.operationStatus = ''
  state.references = null
  const manifest = choice.manifest
  app.hasProteobench = Boolean(manifest.tools?.['apb-proteobench'])
  if (!app.hasProteobench && (proteobenchTab(app) || app.insightTab === 'intermediate-comparison')) app.selectInsight('results')
  updateSummary(app, 'Loading run…', 0, {}, [])
  settings.clear()
  host(app, 'scheduler-log').textContent = ''
  await visualizations.render(chartViews([]), [])
  await scores.render(directory, [], new Map(), [])
  state.corpus = await readStore(`${state.run}/${manifest.corpus}`, 'csv') ?? emptyCsv()
  state.inventory = await readStore(`${state.run}/${manifest.source_corpus}`, 'csv') ?? emptyCsv()
  state.names = datasetNames(state.corpus, state.inventory, await readVersions(state.run))
  state.inputMetadata = manifest.input_metadata
    ? await readStore(`${state.run}/${manifest.input_metadata}`, 'csv') ?? emptyCsv()
    : emptyCsv()
  state.inputKinds = await readInputKinds(state.run)
  state.workflowRows = manifest.workflow_table
    ? await readStore(
      `${state.run}/${manifest.workflow_table}`,
      manifest.workflow_table.endsWith('.tsv') ? 'tsv' : 'csv'
    ) ?? emptyCsv()
    : emptyCsv()
  const config = await readStore<ExecutionSettings>(`${state.run}/${manifest.execution_settings}`)
  if (!config) throw new Error('Run execution settings are missing')
  await settings.renderRun({
    directory: state.run,
    manifest,
    config,
    corpus: state.corpus,
    inventory: state.inventory,
    inputMetadata: state.inputMetadata,
    workflowRows: state.workflowRows
  })
  state.manifest = manifest
  state.manifestStamp = JSON.stringify(manifest)
  await refreshRun(app, detail, visualizations, scores)
}

async function showDatasets (app: CorpusApp, detail: DetailPanel): Promise<DatasetRow[]> {
  const rows = filterDatasets(state.rows, app.datasetFilters)
  if (state.table) await state.table.replaceData(rows)
  else state.table = await table(host(app, 'datasets'), rows, detail.columns(state.workflowRows))
  return rows
}

/** Serialize panel updates; each update projects the latest records and filters. */
function renderSelection (app: CorpusApp, detail: DetailPanel, visualizations: VisualizationPanel, scores: ScoresPanel): Promise<void> {
  selectionRender = selectionRender.catch(() => {}).then(async () => {
    if (!state.manifest) return
    const rows = await showDatasets(app, detail)
    await detail.refresh(state.rows, rows)
    // Charts and scores draw once, after a first load has read their timing and representation files.
    if (!state.chartsPending) {
      const software = runSoftware()
      await visualizations.render(chartViews(rows, state.timingFiles, ionDimensions()), software)
      await scores.render(state.run, rows, state.representationFiles, software)
      renderIntermediateComparison(host(app, 'intermediate-comparison'), rows, state.comparisonFiles)
    }
    renderOdditiesSummary(host(app, 'oddities'), state.oddities)
    renderSearchSettings(host(app, 'search-settings'), state.searchSettings)
  })
  return selectionRender
}

/** Update only the dataset table, in turn with every other panel update. */
function renderDatasets (app: CorpusApp, detail: DetailPanel): Promise<void> {
  selectionRender = selectionRender.catch(() => {}).then(async () => {
    if (state.manifest) await showDatasets(app, detail)
  })
  return selectionRender
}

async function renderSchedulerLog (app: CorpusApp) {
  if (!state.manifest) return
  const directory = state.run
  const log = await readStore(`${directory}/snakemake.log`, 'text')
  if (directory === state.run) host(app, 'scheduler-log').textContent = log ?? ''
}

/** Cap concurrent file reads so large corpuses do not flood the server; report each finished batch. */
async function inBatches<T> (items: T[], read: (item: T) => Promise<void>, after: (done: number) => Promise<void> | void): Promise<void> {
  for (let start = 0; start < items.length; start += 12) {
    await Promise.all(items.slice(start, start + 12).map(read))
    await after(Math.min(start + 12, items.length))
  }
}

function outputsWithRole (rows: DatasetRow[], role: string): ArtifactEntry[] {
  return rows.flatMap(row => (row.record?.steps ?? []).flatMap(step =>
    step.status === 'succeeded'
      ? (step.outputs ?? []).filter(artifact =>
          artifact.role === role && artifact.size_bytes != null)
        .map(artifact => ({ row, artifact }))
      : []))
}

async function readArtifactCache<T> (
  entries: ArtifactEntry[], cache: Map<string, T | null>, validate: (document: unknown) => T | null, label: string,
  progress: (text: string) => void
): Promise<void> {
  const missing = entries.filter(({ artifact }) => !cache.has(artifact.path))
  await inBatches(missing, async ({ row, artifact }) => {
    try {
      const path = artifactStorePath(state.run, row.output_dir, artifact.path)
      const document = await readStoreJson(path)
      cache.set(artifact.path, document ? validate(document) : null)
    } catch (error) {
      cache.set(artifact.path, null)
      console.warn(`Cannot read ${label} ${artifact.path}: ${error}`)
    }
  }, done => { progress(`Reading ${label} ${done} / ${missing.length} · charts and scores follow`) })
}

/** Dataset rows for the given report links, with dimensions, input kinds and oddities read so far. */
function currentRows (manifest: RunManifest, progress: Map<string, DatasetReport | null>, operation: Operation | null): DatasetRow[] {
  const rows = datasetRows(
    manifest, state.corpus, state.inputMetadata, state.reports, progress,
    operation, state.workflowRows, ionDimensions(), state.names
  ).map(row => ({ ...row, input_file_kind: state.inputKinds[row.input_file] ?? null }))
  return withOddities(rows, state.oddities)
}

function showRows (app: CorpusApp, rows: DatasetRow[], operation: Operation | null, total: number): void {
  state.rows = rows
  app.datasets = rows
  app.outputExtensions = scientificOutputExtensions(rows.map(row => row.record))
  updateSummary(app, operation?.status ?? 'prepared', rows.length, counts(rows), workflowSteps(rows), total)
}

async function refreshRun (app: CorpusApp, detail: DetailPanel, visualizations: VisualizationPanel, scores: ScoresPanel) {
  if (!state.manifest) return
  const manifest = state.manifest
  const operation = await readStore<Operation>(`${state.run}/operation.json`)
  state.operationStatus = operation?.status ?? ''
  const odditiesDocument = await readStoreJson(`${state.run}/oddities.json`)
  const odditiesStamp = JSON.stringify(odditiesDocument)
  if (odditiesStamp !== state.odditiesStamp) {
    state.oddities = odditiesDocument ? validatedOddities(odditiesDocument, state.manifest.run_id) : null
    state.odditiesStamp = odditiesStamp
  }
  const searchSettingsDocument = await readStoreJson(`${state.run}/search_settings.json`)
  const searchSettingsStamp = JSON.stringify(searchSettingsDocument)
  if (searchSettingsStamp !== state.searchSettingsStamp) {
    state.searchSettings = searchSettingsDocument
      ? validatedSearchSettings(searchSettingsDocument, state.manifest.run_id)
      : null
    state.searchSettingsStamp = searchSettingsStamp
  }
  if (state.operationStamp !== (operation?.updated_at ?? '')) {
    state.reports.clear()
    state.timingFiles.clear()
    state.comparisonFiles.clear()
    state.representationFiles.clear()
    state.operationStamp = operation?.updated_at ?? ''
  }
  const progress = new Map<string, DatasetReport | null>()
  const links = manifest.reports
  const pending = links.filter(link => !state.reports.has(link.path))
  // Opening a run, before its table exists, shows each batch of reports as it arrives;
  // polls of a shown run read unfinished reports again and keep the table as it is until they end.
  const opening = state.table === null
  // Links not read yet get no row, rather than a pending placeholder.
  const rowsRead = () => currentRows(
    { ...manifest, reports: links.filter(link => state.reports.has(link.path) || progress.has(link.progress)) },
    progress, operation
  )
  const say = (text: string) => { if (opening) app.progress = text }
  state.chartsPending = opening
  try {
    await inBatches(pending, async link => {
      const report = await readStore<DatasetReport>(`${state.run}/${link.path}`)
      if (report) state.reports.set(link.path, report)
      else progress.set(link.progress, await readStore<DatasetReport>(`${state.run}/${link.progress}`))
    }, async done => {
      if (!opening) return
      say(`Reading reports ${done} / ${pending.length}`)
      showRows(app, rowsRead(), operation, links.length)
      await renderDatasets(app, detail)
    })
    // File details, Oddities and Search settings need only the reports.
    if (opening && pending.length) await renderSelection(app, detail, visualizations, scores)
    const rows = rowsRead()
    await readArtifactCache(
      outputsWithRole(rows, 'tool_timings'), state.timingFiles,
      validatedToolTimings, 'tool timings', say
    )
    await readArtifactCache(
      outputsWithRole(rows, 'intermediate_comparison'), state.comparisonFiles,
      validatedIntermediateComparison, 'intermediate comparisons', say
    )
    await readArtifactCache(
      outputsWithRole(rows, 'representation'), state.representationFiles,
      document => ({
        ionVariables: representationIonVariables(document),
        scores: representationScores(validatedRepresentation(document))
      }), 'representations', say
    )
  } finally {
    state.chartsPending = false
    app.progress = ''
  }
  showRows(app, currentRows(manifest, progress, operation), operation, links.length)
  await renderSelection(app, detail, visualizations, scores)
  if (app.tab === 'insights' && app.insightTab === 'log') {
    await renderSchedulerLog(app)
  }
}

/** Open a shared link's view once a run has loaded; a run the catalog lacks leaves Runs open. */
async function applyPendingView (app: CorpusApp, detail: DetailPanel) {
  const view = pendingView
  if (!view || !state.manifest) return
  pendingView = null
  if (state.run !== view.run) return
  app.applyView(view)
  if (view.tab === 'files' && view.dataset) await detail.open(view.dataset, view.detail, view.level)
}

/** The view on screen, as a link names it. */
function currentView (app: CorpusApp, detail: DetailPanel): ViewLink {
  const opened = detail.opened()
  return {
    run: state.run,
    tab: app.tab,
    insight: app.insightTab,
    settings: app.settingsTab,
    dataset: opened.dataset,
    detail: opened.tab,
    level: opened.level
  }
}

/** Keep the address bar on the view shown, so a reload or a copied address reopens it. */
function syncAddress (app: CorpusApp, detail: DetailPanel) {
  // A link being opened owns the address until its view is applied.
  if (!state.run || pendingView) return
  const address = viewLinkUrl(window.location.href, currentView(app, detail))
  if (address !== window.location.href) history.replaceState(null, '', address)
}

async function refresh (app: CorpusApp, detail: DetailPanel, settings: SettingsPanel, visualizations: VisualizationPanel, scores: ScoresPanel) {
  if (refreshing) {
    refreshPending = true
    return
  }
  refreshing = true
  window.clearTimeout(refreshTimer)
  try {
    const catalog = await readCatalog()
    const paths = catalog.runs ?? []
    const candidates = await Promise.all(paths.map(async path => ({
      path, manifest: await readStore<RunManifest>(path),
      outputExtensions: catalog.output_extensions?.[path] ?? []
    })))
    const choices = runChoices(candidates.filter((candidate): candidate is CatalogRun & { outputExtensions: string[] } => candidate.manifest !== null))
    const current = state.requested || `${state.run}/run.json`
    const choice = choices.find(candidate => candidate.path === current) ?? choices[0]
    state.requested = ''
    app.runs = choices
    app.runValue = choice?.path ?? ''
    app.runDisabled = !choice
    const manifestChanged = choice && state.manifestStamp !== JSON.stringify(choice.manifest)
    if (choice && (`${state.run}/run.json` !== choice.path || manifestChanged)) {
      await loadRun(app, detail, settings, visualizations, scores, choice)
    } else if (choice) {
      await refreshRun(app, detail, visualizations, scores)
    } else if (state.run) {
      state.run = ''
      state.manifest = null
      state.operationStatus = ''
      await selectionRender.catch(() => {})
      state.rows = []
      app.datasets = []
      app.outputExtensions = null
      app.hasProteobench = false
      state.manifestStamp = ''
      state.reports.clear()
      state.timingFiles.clear()
      state.comparisonFiles.clear()
      state.representationFiles.clear()
      state.oddities = null
      state.odditiesStamp = ''
      state.searchSettings = null
      state.searchSettingsStamp = ''
      destroyTables()
      detail.reset()
      settings.clear()
      host(app, 'datasets').replaceChildren()
      host(app, 'scheduler-log').textContent = ''
      updateSummary(app, 'Waiting for a run', 0, {}, [])
      await visualizations.render(chartViews([]), [])
      await scores.render('', [], new Map(), [])
      renderOdditiesSummary(host(app, 'oddities'), null)
      renderSearchSettings(host(app, 'search-settings'), null)
    }
    await applyPendingView(app, detail)
    syncAddress(app, detail)
    app.error = ''
    failures = 0
  } catch (error) {
    app.error = String(error)
    failures += 1
  } finally {
    refreshing = false
    if (refreshPending) {
      refreshPending = false
      void refresh(app, detail, settings, visualizations, scores)
    } else if (state.operationStatus === 'running' || failures > 0) {
      // Only a running corpus changes its files; a finished or published run is read once.
      const delay = Math.min(2000 * 2 ** Math.max(failures - 1, 0), 60000)
      refreshTimer = window.setTimeout(() => { void refresh(app, detail, settings, visualizations, scores) }, delay)
    }
  }
}

async function main () {
  const app = document.querySelector('corpus-app')
  if (!app) throw new Error('Missing corpus application shell')
  await app.updateComplete
  const visualizations = createVisualizationPanel(
    host(app, 'visualization-tabs'),
    host(app, 'visualization-chart-panel')
  )
  // Score comparison reuses the references the run's labels were read from.
  const comparison = createScoresPanel(host(app, 'scores'), context =>
    context === state.run && state.references ? Promise.resolve(state.references) : readProteobenchReferences(context))
  const ionScores = createProteobenchScoresPanel(host(app, 'proteobench-scores'))
  // Both ProteoBench tabs show the same rows and score summaries; each draws only while visible.
  const scores: ScoresPanel = {
    async render (context, rows, files, names) {
      await comparison.render(context, rows, files, names)
      await ionScores.render(context, rows, files, names)
    },
    async activate () {
      await comparison.activate()
      await ionScores.activate()
    },
    resize () {
      comparison.resize()
      ionScores.resize()
    }
  }
  const detail: DetailPanel = createDetailPanel(
    app, readRepresentation, () => state.run, () => state.manifest?.data_root ?? '',
    () => { syncAddress(app, detail) }
  )
  const settings = createSettingsPanel(app)
  loadSiteLinks().then(links => { app.links = links }, error => { app.linksError = String(error) })
  // The fragment names the view; syncAddress keeps it current as the reader moves.
  const followLink = () => {
    pendingView = parsedViewLink(window.location.hash)
    if (pendingView) state.requested = `${pendingView.run}/run.json`
  }
  followLink()
  window.addEventListener('hashchange', () => {
    followLink()
    void refresh(app, detail, settings, visualizations, scores)
  })
  // A finished run is not polled; coming back to the page reads it again, as it may have been rerun.
  window.addEventListener('focus', () => { void refresh(app, detail, settings, visualizations, scores) })
  app.addEventListener('share-view', () => {
    const link = viewLinkUrl(window.location.href, currentView(app, detail))
    app.shareLink = link
    app.shareNote = 'Select the link and copy it.'
    if (window.isSecureContext && navigator.clipboard) {
      navigator.clipboard.writeText(link).then(() => { app.shareNote = 'Copied to the clipboard.' }, () => {})
    }
    void app.updateComplete.then(() => app.querySelector<HTMLInputElement>('#share-link')?.select())
  })
  app.addEventListener('run-change', event => {
    if (event instanceof CustomEvent && typeof event.detail?.value === 'string') {
      state.requested = event.detail.value
      void refresh(app, detail, settings, visualizations, scores)
    }
  })
  app.addEventListener('dataset-filter-change', () => {
    void renderSelection(app, detail, visualizations, scores).catch(error => { app.error = String(error) })
  })
  app.addEventListener('tab-change', async () => {
    syncAddress(app, detail)
    await app.updateComplete
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0 })
      if (state.table) state.table.redraw(true)
      settings.redraw()
      if (app.tab === 'insights' && app.insightTab === 'visualizations') void visualizations.activate()
      if (app.tab === 'insights' && proteobenchTab(app)) void scores.activate()
    })
  })
  app.addEventListener('insight-tab-change', async () => {
    syncAddress(app, detail)
    if (app.insightTab === 'log') void renderSchedulerLog(app)
    await app.updateComplete
    window.requestAnimationFrame(() => {
      if (state.table) state.table.redraw(true)
      settings.redraw()
      if (app.tab === 'insights' && app.insightTab === 'visualizations') void visualizations.activate()
      if (proteobenchTab(app)) void scores.activate()
    })
  })
  app.addEventListener('settings-tab-change', () => {
    syncAddress(app, detail)
    window.requestAnimationFrame(() => {
      settings.redraw()
    })
  })
  await refresh(app, detail, settings, visualizations, scores)
}

void main()
