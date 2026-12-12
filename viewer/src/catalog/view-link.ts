// A shared view travels in the URL fragment, which a static file server never receives:
// the tab, and the set, level and slot it shows where the tab takes them.

export interface ViewLink {
  tab: string
  set: string
  level: string
  location: string
}

/** The page address with the tab and the filters it shows; `?bundle=` and `?rules=` stay. */
export function viewLinkUrl (page: string, view: ViewLink): string {
  const used: [string, string][] = [['tab', view.tab], ['set', view.set], ['level', view.level], ['location', view.location]]
  return `${page.split('#')[0]}#${new URLSearchParams(used.filter(([, value]) => value))}`
}

/** The view a fragment names, or null when it names no tab. */
export function parsedViewLink (hash: string): ViewLink | null {
  const fields = new URLSearchParams(hash.replace(/^#/, ''))
  const field = (key: keyof ViewLink) => fields.get(key) ?? ''
  const tab = field('tab')
  if (!tab) return null
  return { tab, set: field('set'), level: field('level'), location: field('location') }
}
