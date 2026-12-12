import { LitElement, html, nothing } from '../../shared/lit.js'
import type { TemplateResult } from '../../shared/lit.js'
import type { SiteLink } from '../../shared/site.js'
import type { Filter, Tab, TabGroup } from '../types.js'

// The groups of tabs, each with what it holds: the views that answer a reader's questions first,
// then the stored tables they are computed from, then the editor and console demos.
const GROUPS: Array<{ group: TabGroup; label: string; description: string }> = [
  {
    group: 'views',
    label: 'Catalog Views',
    description: 'Computed from the catalog tables, one question each. Overview: which sets are there? ' +
      'Meanings: what does each software version call each key? Coverage: what does a converted result lack? ' +
      'Long table: which entries apply to which software version? Software: which versions does APB2 convert, and which cataloged columns does each write?'
  },
  {
    group: 'tables',
    label: 'Catalog',
    description: 'The catalog as the bundle stores it: one CSV table per tab, each column described in schema.sql; ' +
      '[PK] marks a primary key, [K] part of one. The views are computed from these tables.'
  },
  {
    group: 'editor',
    label: 'Editor (demo)',
    description: 'A demo, not for production: edit the catalog tables in this browser. Start with sets, name your set, then add its keys, ' +
      'where each may appear in key_locations, and map them to fields. Set, key, location and source cells offer the values the other tables hold; ' +
      'red cells break a primary key, orange ones lack a required description; apb-catalog checks the rest when it loads the tables. ' +
      'Edits stay in this page until you save every set, or the chosen set, as a zip of CSV tables; one set\'s zip is a plugin package\'s folder.'
  },
  {
    group: 'console',
    label: 'API console (demo)',
    description: 'A demo: run JavaScript against apb-catalog-ts, the TypeScript API, on the loaded bundle. ' +
      'Pick an example or write your own; rows come back as a table, anything else as JSON. The editor\'s tables are there as editor. ' +
      'The converted results it reads are synthetic examples apb-catalog builds for its tests, not real runs.'
  }
]

// What the pickers' codes mean, in one line each under the picker.
const NOTES: Record<string, string> = {
  Set: 'A set ending in _alpha is an early version: its terms and mappings may still change.',
  Slot: 'obs: one value per sample · var: one per feature · layers: one per sample and feature · varm: tables an app adds per feature.'
}

/** Arrow keys move along a tablist, as the ARIA tabs pattern has it: the next or previous tab, at
 * either end the other end, is focused and chosen; Home and End choose the first and last. */
function arrows (event: KeyboardEvent): void {
  const list = event.currentTarget
  if (!(list instanceof HTMLElement)) return
  const vertical = list.getAttribute('aria-orientation') === 'vertical'
  const steps: Record<string, number> = vertical ? { ArrowDown: 1, ArrowUp: -1 } : { ArrowRight: 1, ArrowLeft: -1 }
  const tabs = [...list.querySelectorAll<HTMLButtonElement>(':scope > [role="tab"]')]
  const at = tabs.findIndex(tab => tab === document.activeElement)
  if (at === -1) return
  const step = steps[event.key]
  const next = tabs[event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : step === undefined ? -1 : (at + step + tabs.length) % tabs.length]
  if (!next) return
  event.preventDefault()
  next.focus()
  next.click()
}

// The light-DOM shell emits intent. Composition supplies the tabs and their contents.
export class CatalogApp extends LitElement {
  static properties = {
    tab: { type: String },
    status: { type: String },
    error: { type: String },
    tabs: { type: Array },
    sets: { type: Array },
    levels: { type: Array },
    locations: { type: Array },
    set: { type: String },
    level: { type: String },
    location: { type: String },
    links: { type: Array },
    shareLink: { type: String },
    shareNote: { type: String }
  }

  tab = 'overview'
  status = 'loading…'
  error = ''
  tabs: Tab[] = []
  sets: string[] = []
  levels: string[] = []
  locations: string[] = []
  set = ''
  level = ''
  location = ''
  /** Links the published site puts beside the viewer, such as back to its landing page. */
  links: SiteLink[] = []
  shareLink = ''
  shareNote = ''

  createRenderRoot (): this { return this }

  // The tab last shown in each group, so returning to a group returns to it.
  #last = new Map<TabGroup, string>()

  hostFor (id: string): HTMLElement {
    const host = this.querySelector<HTMLElement>(`[data-views="${id}"]`)
    if (!host) throw new Error(`Catalog panel "${id}" has not rendered`)
    return host
  }

  get group (): TabGroup {
    return this.tabs.find(({ id }) => id === this.tab)?.group ?? 'tables'
  }

  select (tab: string): void {
    this.tab = tab
    this.#last.set(this.group, tab)
    this.dispatchEvent(new CustomEvent('tab-change', { detail: { tab }, bubbles: true }))
  }

  open (group: TabGroup): void {
    const tab = this.#last.get(group) ?? this.tabs.find(tab => tab.group === group)?.id
    if (tab !== undefined) this.select(tab)
  }

  choose (change: Partial<Filter>): void {
    this.set = change.set ?? this.set
    this.level = change.level ?? this.level
    this.location = change.location ?? this.location
    this.dispatchEvent(new CustomEvent('filter-change', { detail: change, bubbles: true }))
  }

  /** Open the tab and filters a shared link names; a name this bundle lacks keeps what is shown. */
  applyView (view: { tab: string } & Filter): void {
    if (this.sets.includes(view.set)) this.set = view.set
    if (this.levels.includes(view.level)) this.level = view.level
    if (this.locations.includes(view.location)) this.location = view.location
    if (this.tabs.some(({ id }) => id === view.tab)) {
      this.tab = view.tab
      this.#last.set(this.group, view.tab)
    }
  }

  /** Opening asks app.ts for a link to the current view; the field works where the clipboard does not. */
  shareView (): TemplateResult {
    return html`
      <details class="share-view" @toggle=${(event: Event) => {
        const details = event.currentTarget
        if (details instanceof HTMLDetailsElement && details.open) {
          this.dispatchEvent(new CustomEvent('share-view', { bubbles: true }))
        }
      }}>
        <summary>Share view</summary>
        <label class="share-select">Link to this view
          <input id="share-link" type="text" readonly .value=${this.shareLink}
            @focus=${(event: Event) => {
              const input = event.currentTarget
              if (input instanceof HTMLInputElement) input.select()
            }}>
          <span class="share-note">${this.shareNote}</span>
        </label>
      </details>
    `
  }

  /** The set a tab shows: none, the chosen one, or for a one-set tab the first when every set is chosen. */
  setFor (tab: Tab): string {
    if (tab.sets === 'none') return ''
    return tab.sets === 'one' && this.set === '' ? this.sets[0] ?? '' : this.set
  }

  /** What a tab shows: the chosen set, level and location where it takes them, every one elsewhere. */
  filterFor (tab: Tab): Filter {
    return { set: this.setFor(tab), level: tab.levels ? this.level : '', location: tab.locations ? this.location : '' }
  }

  /** One picker as tabs down the left: every value first where the tab takes every one. */
  picker (label: string, every: string | null, values: string[], chosen: string, pick: (value: string) => void): TemplateResult {
    const choices = [...(every === null ? [] : [{ value: '', text: every }]), ...values.map(value => ({ value, text: value }))]
    return html`
      <h2>${label}</h2>
      ${NOTES[label] === undefined ? '' : html`<p class="picker-note">${NOTES[label]}</p>`}
      <nav class="tabs" role="tablist" aria-orientation="vertical" aria-label=${label} @keydown=${arrows}>
        ${choices.map(({ value, text }) => html`
          <button role="tab" aria-selected=${String(value === chosen)} tabindex=${value === chosen ? 0 : -1} @click=${() => { pick(value) }}>${text}</button>
        `)}
      </nav>
    `
  }

  /** The pickers a tab takes: set, level and location. */
  filters (tab: Tab): TemplateResult {
    const shown = this.filterFor(tab)
    return html`
      <aside class="filters">
        ${tab.sets === 'none' ? '' : this.picker('Set', tab.sets === 'any' ? 'every set' : null, this.sets, shown.set, set => { this.choose({ set }) })}
        ${tab.levels ? this.picker('Level', 'every level', this.levels, shown.level, level => { this.choose({ level }) }) : ''}
        ${tab.locations ? this.picker('Slot', 'every slot', this.locations, shown.location, location => { this.choose({ location }) }) : ''}
      </aside>
    `
  }

  render (): TemplateResult {
    const current = this.tabs.find(({ id }) => id === this.tab)
    return html`
      <header class="masthead">
        <h1>apb-catalog</h1>
        <span class="status ${this.error ? 'error' : ''}">${this.error || this.status}</span>
        ${this.shareView()}
      </header>
      <p class="lead">
        Which column holds which quantity, for each tool and version APB2 converts: apb-catalog maps each tool's columns to shared terms, in sets by topic such as abundance and confidence.
        ${this.links.length > 0 ? html`<span class="links">${this.links.map(link => html`<a href=${link.href}>${link.label}</a>`)}</span>` : ''}
      </p>
      <nav class="tabs groups" role="tablist" aria-label="Views" @keydown=${arrows}>
        ${GROUPS.map(({ group, label }) => html`
          <button role="tab" aria-selected=${String(this.group === group)} tabindex=${this.group === group ? 0 : -1} @click=${() => this.open(group)}>${label}</button>
        `)}
      </nav>
      <p class="group-description">${GROUPS.find(({ group }) => group === this.group)?.description ?? ''}</p>
      <nav class="tabs" role="tablist" aria-label=${GROUPS.find(({ group }) => group === this.group)?.label ?? ''} @keydown=${arrows}>
        ${this.tabs.filter(tab => tab.group === this.group).map(({ id, label, state }) => html`
          <button role="tab" aria-selected=${String(this.tab === id)} tabindex=${this.tab === id ? 0 : -1} data-state=${state ?? nothing} title=${state ?? nothing} @click=${() => this.select(id)}>${label}</button>
        `)}
      </nav>
      <div class="workspace">
        ${current === undefined || (current.sets === 'none' && !current.levels && !current.locations) ? '' : this.filters(current)}
        <div class="panels">
          ${this.tabs.map(tab => html`
            <div ?hidden=${this.tab !== tab.id}>
              ${tab.id === 'software'
                ? html`<div class="split"><div data-views=${tab.id}></div><div data-views="software-detail" class="detail"></div></div>`
                : html`<div data-views=${tab.id}></div>`}
            </div>
          `)}
        </div>
      </div>
    `
  }
}

customElements.define('catalog-app', CatalogApp)

declare global {
  interface HTMLElementTagNameMap { 'catalog-app': CatalogApp }
  interface HTMLElementEventMap { 'filter-change': CustomEvent<Partial<Filter>> }
}
