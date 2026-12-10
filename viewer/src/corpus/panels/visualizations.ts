import type { Layout } from '../../shared/plotly.js'
import type { AxisScales } from '../render/plotly.js'
import type { PlotTrace } from '../render/scale.js'
import type { ChartPoint, ChartView, TimingPoint, TimingView, XAxis } from '../types.js'

type PlotField = 'runtime_seconds' | 'peak_memory_mib' | 'output_size_mib'
interface ResourceChart {
  key: string; title: string; points: ChartPoint[]; field: PlotField
  x: string; y: string; label: string; artifact?: boolean; stepSeries?: boolean; faceted?: false
}
interface TimingChart { key: string; title: string; points: TimingPoint[]; faceted: true }
type Chart = ResourceChart | TimingChart
interface TraceOptions { artifact?: boolean; stepSeries?: boolean; xAxis?: XAxis; colors?: Map<string, string> }

import { node } from '../render/dom.js'
import { renderPlot, resizeScalePlot } from '../render/plotly.js'
import { softwareColor, softwareColors } from '../render/software-colors.js'
import { timingFacetFigure } from '../render/timing-facets.js'
import { xAxisChoices, xLabel, xValue } from '../render/x-axis.js'

// Resource-profile panel. It owns only its selected workflow/step tab and Plotly mounts.

function chartLayout (xTitle: string, yTitle: string, hasData: boolean): Partial<Layout> {
  return {
    height: 340,
    margin: { l: 80, r: 16, t: 12, b: 50 },
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: 'system-ui, -apple-system, "Segoe UI", sans-serif', size: 11 },
    // The panel's HTML legend wraps with the page; Plotly's own kept a stale place after a resize.
    showlegend: false,
    xaxis: { title: { text: xTitle }, automargin: true, zeroline: false },
    yaxis: { title: { text: yTitle }, automargin: true, zeroline: false },
    annotations: hasData
      ? []
      : [{
          text: 'No persisted measurements are available for this chart.',
          showarrow: false,
          x: 0.5,
          y: 0.5,
          xref: 'paper',
          yref: 'paper'
        }]
  }
}

const MARKERS = ['circle', 'square', 'diamond', 'triangle-up', 'x', 'cross', 'star', 'triangle-down'] as const
/** The legend's text for each marker shape, in MARKERS order. */
const MARKER_GLYPHS = ['●', '■', '◆', '▲', '✕', '✚', '★', '▼']

/** One legend for every chart of a view: software by colour and, where steps share a chart, step by shape. */
function legendFor (points: ChartPoint[], colors: Map<string, string>, stepSeries: string[]): HTMLElement {
  const legend = document.createElement('div')
  legend.className = 'chart-legend'
  const present = new Set(points.map(point => point.software_name))
  for (const name of colors.keys()) {
    if (!present.has(name)) continue
    const key = node('span', '', 'chart-key')
    const swatch = document.createElement('i')
    swatch.className = 'chart-swatch'
    swatch.style.background = softwareColor(colors, name)
    key.append(swatch, name)
    legend.append(key)
  }
  if (stepSeries.length > 1) {
    const steps = node('span', 'Artifact size, step by shape:', 'chart-key chart-steps')
    for (const [index, step] of stepSeries.entries()) steps.append(` ${MARKER_GLYPHS[index % MARKER_GLYPHS.length]} ${step}`)
    legend.append(steps)
  }
  return legend
}

function traceSeries (points: ChartPoint[], stepSeries: boolean) {
  const software = [...new Set(points.map(point => point.software_name))].sort()
  if (!stepSeries) return software.map(name => ({ name, step: '', software: name }))
  const steps = [...new Set(points.map(point => point.step))]
  return steps.flatMap(step => software.map(name => ({
    name: `${step} · ${name}`,
    step,
    software: name
  })))
}

function tracesFor (
  points: ChartPoint[],
  yField: PlotField,
  yLabel: string,
  { artifact = false, stepSeries = false, xAxis = 'input_size_mib', colors = softwareColors(points.map(point => point.software_name)) }: TraceOptions = {}
): PlotTrace[] {
  // A software keeps its colour in every series; a step series tells steps apart by marker shape.
  const steps = [...new Set(points.map(point => point.step))]
  return traceSeries(points, stepSeries).map(series => {
    const selected = points.filter(point =>
      point.software_name === series.software &&
      (!series.step || point.step === series.step) &&
      xValue(point, xAxis) != null &&
      point[yField] != null
    )
    return {
      type: 'scatter' as const,
      mode: 'markers' as const,
      name: series.name,
      x: selected.map(point => xValue(point, xAxis)),
      y: selected.map(point => point[yField] ?? null),
      text: selected.map(point => point.label),
      customdata: selected.map(point => [
        point.module,
        point.software_name,
        point.step,
        point.tool,
        point.status,
        artifact ? (point.output_role ?? '') : '',
        artifact ? (point.output_path ?? '') : ''
      ]),
      marker: {
        size: 8, opacity: 0.78, color: softwareColor(colors, series.software),
        symbol: MARKERS[Math.max(steps.indexOf(series.step), 0) % MARKERS.length]
      },
      hovertemplate: `<b>%{text}</b><br>module=%{customdata[0]}<br>software=%{customdata[1]}<br>step=%{customdata[2]}<br>tool=%{customdata[3]}<br>status=%{customdata[4]}${artifact ? '<br>output role=%{customdata[5]}<br>output=%{customdata[6]}' : ''}<br>${xLabel(xAxis)}=%{x:${xAxis === 'input_size_mib' ? '.2f' : ',.0f'}}<br>${yLabel}=%{y:.2f}<extra>%{fullData.name}</extra>`
    }
  }).filter(trace => trace.x.length)
}

function chartsFor (view: ChartView, timingView: TimingView | null = null, xAxis: XAxis = 'input_size_mib'): Chart[] {
  const axisLabel = xLabel(xAxis)
  if (timingView) {
    return [{
      key: 'tool-timings',
      title: `${timingView.label} phases by ${axisLabel.toLowerCase()}`,
      points: timingView.points,
      faceted: true
    }]
  }
  const workflow = view.key === 'workflow'
  return [
    {
      key: 'runtime',
      title: workflow
        ? `Total workflow runtime by ${axisLabel.toLowerCase()}`
        : `Step runtime by ${axisLabel.toLowerCase()}`,
      points: view.steps,
      field: 'runtime_seconds',
      x: axisLabel,
      y: workflow ? 'Total workflow runtime (seconds)' : 'Step runtime (seconds)',
      label: 'runtime (seconds)'
    },
    {
      key: 'memory',
      title: workflow
        ? `Maximum workflow memory by ${axisLabel.toLowerCase()}`
        : `Step peak memory by ${axisLabel.toLowerCase()}`,
      points: view.steps,
      field: 'peak_memory_mib',
      x: axisLabel,
      y: workflow ? 'Maximum step peak RSS (MiB)' : 'Peak process-tree RSS (MiB)',
      label: 'peak RSS (MiB)'
    },
    {
      key: 'output',
      title: workflow
        ? `Artifact size after each step by ${axisLabel.toLowerCase()}`
        : `Generated artifact size by ${axisLabel.toLowerCase()}`,
      points: view.outputs,
      field: 'output_size_mib',
      x: axisLabel,
      y: 'Generated artifact size (MiB)',
      label: 'output size (MiB)',
      artifact: true,
      stepSeries: workflow
    }
  ]
}

function mountGrid (host: HTMLElement, view: ChartView, subtab: string, charts: Chart[], xAxis: XAxis) {
  const signature = JSON.stringify([view.key, subtab, xAxis, charts.map(chart => chart.key)])
  if (host.dataset.view === signature) return
  const legend = document.createElement('div')
  legend.className = 'chart-legend'
  const grid = document.createElement('div')
  grid.className = 'chart-grid'
  for (const chart of charts) {
    const section = document.createElement('section')
    section.className = 'view chart-view'
    const chartHost = document.createElement('div')
    chartHost.className = 'chart'
    chartHost.dataset.chart = chart.key
    const plot = document.createElement('div')
    plot.className = 'plotly-chart'
    plot.setAttribute('role', 'img')
    plot.setAttribute('aria-label', chart.title)
    chartHost.append(plot)
    section.append(node('h3', chart.title), chartHost)
    grid.append(section)
  }
  host.replaceChildren(legend, grid)
  host.dataset.view = signature
}

/**
 * Build the stateful visualization panel around its two shell hosts. Charts draw only while
 * the panel is shown: a chart drawn in a hidden tab gets Plotly's default 700 px width.
 */
export function createVisualizationPanel (tabs: HTMLElement, panel: HTMLElement) {
  let selectedKey = 'workflow'
  let views: ChartView[] = []
  let colors = new Map<string, string>()
  /** Set when views changed while the panel was hidden. */
  let stale = false
  const selectedSubtabs = new Map<string, string>()
  const selector = tabs.parentElement?.querySelector<HTMLSelectElement>('#visualization-x-axis')
  if (!selector) throw new Error('Missing resource-profile x-axis selector')
  const axisSelect = selector
  axisSelect.addEventListener('change', () => { void draw() })
  // One scale pair per axis applies to every chart in the panel.
  const scales: AxisScales = { x: 'linear', y: 'linear' }
  const toolbar = axisSelect.closest<HTMLElement>('.visualization-toolbar')
  const scaleButtons = [...toolbar?.querySelectorAll<HTMLButtonElement>('[data-scale-axis]') ?? []]
  const scaleNote = toolbar?.querySelector<HTMLElement>('#visualization-scale-note')
  if (!scaleButtons.length || !scaleNote) throw new Error('Missing resource-profile scale controls')
  const axisOf = (button: HTMLButtonElement): 'x' | 'y' => button.dataset.scaleAxis === 'x' ? 'x' : 'y'
  for (const button of scaleButtons) {
    button.addEventListener('click', () => {
      scales[axisOf(button)] = button.dataset.scale === 'log' ? 'log' : 'linear'
      for (const other of scaleButtons) {
        other.setAttribute('aria-pressed', String(scales[axisOf(other)] === other.dataset.scale))
      }
      scaleNote.hidden = scales.x !== 'log' && scales.y !== 'log'
      void draw()
    })
  }

  function timingContent (view: ChartView): { host: HTMLElement; timingView: TimingView | null; subtab: string } {
    const timingViews = view.timingViews ?? []
    if (!timingViews.length) {
      if (panel.dataset.subtabs) {
        panel.replaceChildren()
        delete panel.dataset.subtabs
        delete panel.dataset.view
      }
      return { host: panel, timingView: null, subtab: 'studio' }
    }
    const signature = JSON.stringify([view.key, timingViews.map(timing => [timing.key, timing.label])])
    if (panel.dataset.subtabs !== signature) {
      const navigation = document.createElement('nav')
      navigation.className = 'tabs subtabs tool-timing-tabs'
      navigation.setAttribute('role', 'tablist')
      navigation.setAttribute('aria-label', `Timing views for ${view.label}`)
      const content = document.createElement('section')
      content.id = 'tool-timing-content'
      content.className = 'tool-timing-content'
      content.setAttribute('role', 'tabpanel')
      const subtabs = [{ key: 'studio', label: 'Studio timings' }, ...timingViews]
      for (const [index, subtab] of subtabs.entries()) {
        const button = document.createElement('button')
        button.type = 'button'
        button.id = `tool-timing-tab-${index}`
        button.textContent = subtab.label
        button.dataset.timingTab = subtab.key
        button.setAttribute('role', 'tab')
        button.setAttribute('aria-controls', content.id)
        button.addEventListener('click', () => {
          selectedSubtabs.set(view.key, subtab.key)
          void draw()
        })
        button.addEventListener('keydown', event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          const target = event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? subtabs.length - 1
              : (index + (event.key === 'ArrowRight' ? 1 : -1) + subtabs.length) % subtabs.length
          event.preventDefault()
          const next = navigation.children[target]
          if (next instanceof HTMLButtonElement) { next.focus(); next.click() }
        })
        navigation.append(button)
      }
      panel.replaceChildren(navigation, content)
      panel.dataset.subtabs = signature
      delete panel.dataset.view
    }
    const key = selectedSubtabs.get(view.key) ?? 'studio'
    const timingView = timingViews.find(timing => timing.key === key) ?? null
    const selected = timingView?.key ?? 'studio'
    selectedSubtabs.set(view.key, selected)
    const navigation = panel.querySelector<HTMLElement>('.tool-timing-tabs')!
    const content = panel.querySelector<HTMLElement>('.tool-timing-content')!
    for (const button of navigation.querySelectorAll<HTMLButtonElement>('[role="tab"]')) {
      const active = button.dataset.timingTab === selected
      button.setAttribute('aria-selected', String(active))
      button.tabIndex = active ? 0 : -1
      if (active) content.setAttribute('aria-labelledby', button.id)
    }
    return { host: content, timingView, subtab: selected }
  }

  function visible () { return panel.closest('[hidden]') === null }

  async function draw () {
    stale = false
    const view = views.find(candidate => candidate.key === selectedKey) ?? views[0]
    if (!view) {
      panel.replaceChildren()
      return
    }
    selectedKey = view.key
    for (const button of tabs.querySelectorAll<HTMLButtonElement>('[role="tab"]')) {
      const selected = button.dataset.visualizationTab === view.key
      button.setAttribute('aria-selected', String(selected))
      button.tabIndex = selected ? 0 : -1
      if (selected) panel.setAttribute('aria-labelledby', button.id)
    }
    panel.setAttribute('aria-busy', 'true')
    const { host, timingView, subtab } = timingContent(view)
    const xAxis: XAxis = axisSelect.value === 'ion_variables' ? 'ion_variables' : 'input_size_mib'
    const charts = chartsFor(view, timingView, xAxis)
    mountGrid(host, view, subtab, charts, xAxis)
    const points = charts.flatMap(chart => chart.points)
    const stepSeries = charts.some(chart => !chart.faceted && chart.stepSeries)
      ? [...new Set(view.outputs.map(point => point.step))] : []
    host.querySelector('.chart-legend')?.replaceWith(legendFor(points, colors, stepSeries))
    try {
      await Promise.all(charts.map(chart => {
        const plot = host.querySelector<HTMLElement>(`[data-chart="${chart.key}"] > .plotly-chart`)
        if (!plot) throw new Error(`Missing resource-profile chart: ${chart.key}`)
        if (chart.faceted) {
          const figure = timingFacetFigure(chart.points, xAxis, [...colors.keys()])
          return renderPlot(plot, figure.traces, figure.layout, scales)
        }
        const traces = tracesFor(chart.points, chart.field, chart.label, {
          artifact: chart.artifact,
          stepSeries: chart.stepSeries,
          xAxis,
          colors
        })
        return renderPlot(plot, traces, chartLayout(chart.x, chart.y, Boolean(traces.length)), scales)
      }))
    } finally {
      panel.removeAttribute('aria-busy')
    }
  }

  function rebuildTabs () {
    const signature = JSON.stringify(views.map(view => [view.key, view.label]))
    if (tabs.dataset.views === signature) return
    tabs.dataset.views = signature
    tabs.replaceChildren(...views.map((view, index) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.id = `visualization-tab-${index}`
      button.textContent = view.label
      button.dataset.visualizationTab = view.key
      button.setAttribute('role', 'tab')
      button.setAttribute('aria-controls', panel.id)
      button.setAttribute('aria-selected', 'false')
      button.tabIndex = -1
      button.addEventListener('click', () => {
        selectedKey = view.key
        void draw()
      })
      button.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        const target = event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? views.length - 1
            : (index + (event.key === 'ArrowRight' ? 1 : -1) + views.length) % views.length
        event.preventDefault()
        const next = tabs.children[target]
        if (!(next instanceof HTMLButtonElement)) return
        selectedKey = next.dataset.visualizationTab ?? 'workflow'
        next.focus()
        void draw()
      })
      return button
    }))
  }

  function rebuildAxes () {
    const choices = xAxisChoices(views)
    const signature = JSON.stringify(choices)
    if (axisSelect.dataset.choices === signature) return
    const selected = axisSelect.value
    axisSelect.replaceChildren(...choices.map(choice => {
      const option = document.createElement('option')
      option.value = choice.value
      option.textContent = choice.label
      return option
    }))
    axisSelect.value = choices.some(choice => choice.value === selected)
      ? selected
      : 'input_size_mib'
    axisSelect.dataset.choices = signature
  }

  function resize () {
    for (const host of panel.querySelectorAll<HTMLElement>('.chart')) {
      resizeScalePlot(host)
    }
  }

  return {
    /** Workflow and step chart views, coloured by the run's whole software list. */
    async render (nextViews: ChartView[], software: string[]) {
      views = nextViews
      colors = softwareColors(software)
      rebuildAxes()
      if (!views.some(view => view.key === selectedKey)) selectedKey = 'workflow'
      rebuildTabs()
      if (visible()) await draw()
      else stale = true
    },

    /** After revealing the panel: draw what changed while it was hidden, else fit the charts. */
    async activate () {
      if (!visible()) return
      if (stale) await draw()
      else resize()
    }
  }
}
