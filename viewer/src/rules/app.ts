import './app.css'
import type { Tabulator } from '../shared/tabulator.js'
import { RulesBundle } from './bundle.js'
import { ACROSS_COLUMN_FIELDS, ACROSS_LAYER_FIELDS, allColumns, allLayers, LEVEL_FIELDS, levelRows, ofLevel, orderedLevels } from './projections/across.js'
import { levelPage } from './projections/level.js'
import { parseVersionLabels, RULE_FIELDS, ruleOption, ruleRows } from './projections/rules.js'
import type { VersionLabels } from './projections/rules.js'
import { tableView } from './projections/tables.js'
import { mountJson } from './render/json.js'
import { mountTable } from './render/tabulator.js'
import { DOCUMENT } from './shell/rules-app.js'
import './shell/rules-app.js'
import '../shared/attribution.js'
import { loadSiteLinks } from '../shared/site.js'
import type { SiteLink } from '../shared/site.js'
import type { JsonView, Manifest, Row, Tab, TableView } from './types.js'

// Load the bundle once. Every tab is a projection of what it holds, mounted the first time it
// is shown and again when the rule, its view or the level changes.
const DATA_ROOT = 'data'

const TABS: Tab[] = [
  { id: 'rules', label: 'Rules', levels: false, description: 'One row per packaged parsing rule: the quantification tool and versions it reads, its input and the levels it declares. Click a row, or focus it and press Enter, to open the rule.' },
  { id: 'rule', label: 'Rule', levels: false, description: 'One rule, level by level, as conversion stores it: the base merged into each level and the search-parameter overrides applied by apb2. rules.json shows the file as packaged.' },
  { id: 'levels', label: 'Levels', levels: true, description: 'Every level of every rule, one row per declaration: its keys, primary layer, abundance layers and the columns with the protein_assignment, fasta_accessions and gene_assignment roles.' },
  { id: 'layers', label: 'Layers', levels: true, description: 'Every quantity layer of every rule level, with its source, roles and missing-value policy.' },
  { id: 'columns', label: 'Columns', levels: true, description: 'Every feature-table (var) and sample-table (obs) column of every rule level, read or computed.' }
]

/** The bundle's manifest: in `data/` beside the viewer, or in the folder `?bundle=` names. */
function manifestUrl (): string {
  const folder = new URLSearchParams(window.location.search).get('bundle') ?? DATA_ROOT
  return new URL('manifest.json', new URL(folder.endsWith('/') ? folder : `${folder}/`, document.baseURI)).href
}

/** apb-catalog's versions.csv, which labels each rule's version pattern: in the catalog viewer
 * published beside this one, or in the catalog bundle folder `?catalog=` names. */
function versionsUrl (): string {
  const folder = new URLSearchParams(window.location.search).get('catalog') ?? '../apb-catalog/data'
  return new URL('data/versions.csv', new URL(folder.endsWith('/') ? folder : `${folder}/`, document.baseURI)).href
}

/** The version labels apb-catalog publishes; none where no catalog is published beside the viewer. */
async function versionLabels (): Promise<VersionLabels> {
  const response = await fetch(versionsUrl())
  return response.ok ? parseVersionLabels(await response.text()) : new Map()
}

// What apb2 publishes about its rules, beside the links the site puts next to the viewer.
const APB2_DOCS = 'https://anndata-omics-bridge.github.io/apb2/'
const APB2_REPOSITORY = 'https://github.com/anndata-omics-bridge/apb2'

/** The apb2 documentation and the commit the bundle was written from; a bundle written from local
 * changes links the commit they were made on. */
function apb2Links (manifest: Manifest): SiteLink[] {
  const links = [{ label: 'apb2 documentation', href: APB2_DOCS }]
  if (manifest.apb2_commit === null) return links
  const commit = manifest.apb2_commit.replace(/-dirty$/, '')
  const label = `rules at apb2 commit ${commit.slice(0, 7)}${commit === manifest.apb2_commit ? '' : ', with local changes'}`
  return [...links, { label, href: `${APB2_REPOSITORY}/commit/${commit}` }]
}

const mounted = new Map<HTMLElement, Tabulator[]>()
const generations = new WeakMap<HTMLElement, number>()

async function show (host: HTMLElement, views: TableView[], json: JsonView[] = [], select?: (row: Row) => void): Promise<void> {
  const generation = (generations.get(host) ?? 0) + 1
  generations.set(host, generation)
  for (const table of mounted.get(host) ?? []) table.destroy()
  mounted.delete(host)
  host.replaceChildren()
  const tables: Tabulator[] = []
  for (const view of views) {
    tables.push(await mountTable(host, view, select))
    if (generations.get(host) !== generation) {
      for (const stale of tables) stale.destroy()
      return
    }
  }
  for (const view of json) mountJson(host, view)
  mounted.set(host, tables)
}

async function main (): Promise<void> {
  const app = document.querySelector('rules-app')
  if (!app) throw new Error('Rules viewer shell is missing')
  try {
    const [bundle, labels, siteLinks] = await Promise.all([RulesBundle.load(manifestUrl()), versionLabels(), loadSiteLinks()])
    const { rules, levels, manifest } = bundle
    app.links = [...apb2Links(manifest), ...siteLinks]
    app.documents = new URL('documents/', bundle.url).href
    app.tabs = TABS
    app.rules = rules.map(rule => ruleOption(rule, labels))
    app.levels = orderedLevels(levels)
    app.rule = rules[0]?.rule ?? ''
    app.view = rules[0]?.levels[0] ?? DOCUMENT
    const commit = manifest.apb2_commit === null ? 'no commit' : `commit ${manifest.apb2_commit.slice(0, 7)}${manifest.apb2_commit.endsWith('-dirty') ? ' with local changes' : ''}`
    const declarations = levels.reduce((count, level) => count + level.declarations.length, 0)
    app.status = `apb2 ${manifest.apb2_version} · ${commit} · ${rules.length} rules · ${levels.length} rule levels · ${declarations} declarations`
    await app.updateComplete
    const report = (error: unknown): void => { app.error = String(error) }

    const views = async (): Promise<{ key: string; tables: TableView[]; json: JsonView[]; select?: (row: Row) => void }> => {
      switch (app.tab) {
        case 'rules': return {
          key: 'rules',
          tables: [tableView('rules', 'Parsing rules', `${rules.length} rules.json files, as apb2 packages them.`, ruleRows(rules, labels), RULE_FIELDS)],
          json: [],
          select: (row: Row) => { app.open(String(row.rule)) }
        }
        case 'rule': {
          if (app.view === DOCUMENT) {
            app.sections = []
            const key = `rule:${app.rule}:${DOCUMENT}`
            return { key, tables: [], json: [{ key, title: app.rule, description: 'The rules.json as apb2 packages it: each table\'s input, the base shared by its levels, and each level\'s own declarations.', data: await bundle.document(app.rule) }] }
          }
          const level = levels.find(item => item.rule === app.rule && item.level === app.view)
          if (!level) throw new Error(`No level ${app.view} in ${app.rule}`)
          // One tab at a time; the open tab stays open across rules and levels that have it.
          const sections = levelPage(level)
          const section = sections.find(({ id }) => id === app.section) ?? sections[0]
          if (!section) throw new Error(`Level ${app.view} of ${app.rule} has no declaration`)
          app.sections = sections.map(({ id, label }) => ({ id, label }))
          app.section = section.id
          return { key: `rule:${app.rule}:${app.view}:${section.id}`, tables: section.tables, json: section.json }
        }
        case 'levels': return {
          key: `levels:${app.level}`,
          tables: [tableView('levels', 'Rule levels', 'One row per declaration of each rule level: a level apb2 declares differently by search parameters has one row per declaration, named in selected_by. Click a row, or focus it and press Enter, to open its level.', levelRows(rules, ofLevel(levels, app.level), labels), LEVEL_FIELDS)],
          json: [],
          select: (row: Row) => { app.open(String(row.rule), String(row.level)) }
        }
        case 'layers': return {
          key: `layers:${app.level}`,
          tables: [tableView('layers', 'Quantity layers', 'One row per layer of each rule level and declaration; click a row, or focus it and press Enter, to open its level.', allLayers(rules, ofLevel(levels, app.level), labels), ACROSS_LAYER_FIELDS)],
          json: [],
          select: (row: Row) => { app.open(String(row.rule), String(row.level)) }
        }
        case 'columns': return {
          key: `columns:${app.level}`,
          tables: [tableView('columns', 'Feature-table and sample-table columns', 'One row per column of each rule level and declaration; click a row, or focus it and press Enter, to open its level.', allColumns(rules, ofLevel(levels, app.level), labels), ACROSS_COLUMN_FIELDS)],
          json: [],
          select: (row: Row) => { app.open(String(row.rule), String(row.level)) }
        }
      }
    }

    // What each tab was last mounted for; a tab shown again for the same state only redraws.
    const shown = new Map<string, string>()
    const render = async (): Promise<void> => {
      const tab = app.tab
      const host = app.hostFor(tab)
      const page = await views()
      if (shown.get(tab) === page.key) {
        for (const table of mounted.get(host) ?? []) table.redraw()
        return
      }
      shown.set(tab, page.key)
      await show(host, page.tables, page.json, page.select)
    }
    const rerender = (): void => {
      void app.updateComplete.then(() => { window.requestAnimationFrame(() => { void render().catch(report) }) })
    }
    app.addEventListener('tab-change', rerender)
    app.addEventListener('rule-view-change', rerender)
    app.addEventListener('section-change', rerender)
    app.addEventListener('level-change', rerender)
    await render()
  } catch (error) {
    app.error = String(error)
    throw error
  }
}

void main()
