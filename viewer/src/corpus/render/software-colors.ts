// One colour per software across every chart and legend of a run. The run's sorted
// software names index the palette, so a filter never recolours a tool, and past the
// palette each further tool gets its own hue: no two tools of a run share a colour.

const PALETTE = [
  '#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b',
  '#e377c2', '#7f7f7f', '#bcbd22', '#17becf', '#393b79', '#637939',
  '#8c6d31', '#843c39', '#7b4173', '#3182bd'
]

/** The colour of each software name, from the run's whole software list. */
export function softwareColors (names: Iterable<string>): Map<string, string> {
  const sorted = [...new Set(names)].sort()
  return new Map(sorted.map((name, index) => [name, PALETTE[index] ?? `hsl(${Math.round(index * 137.508) % 360}, 55%, 40%)`]))
}

/** A software's colour; a name outside the run's list is drawn grey. */
export function softwareColor (colors: Map<string, string>, name: string): string {
  return colors.get(name) ?? '#5c6570'
}
