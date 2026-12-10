import type { AxisName, Layout, LayoutAxis } from '../../shared/plotly.js'
import type { PlotTrace } from './scale.js'
import type { TimingPoint, XAxis } from '../types.js'
// One independently scaled panel per tool phase; the panel draws the software legend as HTML.
import { xLabel, xValue } from './x-axis.js'
import { softwareColor, softwareColors } from './software-colors.js'

function axisName (prefix: string, index: number): string {
  return index === 0 ? prefix : `${prefix}${index + 1}`
}

/** Project tool timing points into vertically faceted Plotly traces and layout, coloured by the run's software. */
export function timingFacetFigure (points: TimingPoint[], xAxis: XAxis = 'input_size_mib', runSoftware: string[] = points.map(point => point.software_name)): { traces: PlotTrace[]; layout: Partial<Layout>; phases: string[] } {
  const phases = [...new Set(points.map(point => point.phase))]
  const software = [...new Set(points.map(point => point.software_name))].sort()
  const colors = softwareColors(runSoftware)
  const traces: PlotTrace[] = []

  for (const [phaseIndex, phase] of phases.entries()) {
    for (const name of software) {
      const selected = points.filter(point =>
        point.phase === phase && point.software_name === name &&
        xValue(point, xAxis) != null && point.duration_seconds != null
      )
      if (!selected.length) continue
      traces.push({
        type: 'scatter',
        mode: 'markers',
        name,
        showlegend: false,
        xaxis: axisName('x', phaseIndex),
        yaxis: axisName('y', phaseIndex),
        x: selected.map(point => xValue(point, xAxis)),
        y: selected.map(point => point.duration_seconds),
        text: selected.map(point => point.label),
        customdata: selected.map(point => [
          point.module, point.step, point.tool, point.status,
          point.timing_path, point.phase
        ]),
        marker: {
          size: 8,
          opacity: 0.78,
          color: softwareColor(colors, name)
        },
        hovertemplate: '<b>%{text}</b><br>software=%{fullData.name}' +
          '<br>module=%{customdata[0]}<br>step=%{customdata[1]}' +
          '<br>tool=%{customdata[2]}<br>status=%{customdata[3]}' +
          '<br>phase=%{customdata[5]}<br>timing file=%{customdata[4]}' +
          `<br>${xLabel(xAxis)}=%{x:${xAxis === 'input_size_mib' ? '.2f' : ',.0f'}}` +
          '<br>duration=%{y:.3f} seconds<extra></extra>'
      })
    }
  }

  const gap = phases.length > 1 ? 0.07 : 0
  const panelHeight = phases.length ? (1 - gap * (phases.length - 1)) / phases.length : 1
  const layout: Partial<Layout> & Partial<Record<`xaxis${number}` | `yaxis${number}`, Partial<LayoutAxis>>> = {
    height: Math.max(360, phases.length * 260 + 70),
    margin: { l: 80, r: 16, t: 35, b: 60 },
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: 'system-ui, -apple-system, "Segoe UI", sans-serif', size: 11 },
    showlegend: false,
    annotations: phases.map((phase, index) => ({
      text: phase,
      x: 0,
      y: 1 - index * (panelHeight + gap) + 0.02,
      xref: 'paper',
      yref: 'paper',
      xanchor: 'left',
      showarrow: false,
      font: { size: 13, color: '#263442' }
    }))
  }
  for (const index of phases.keys()) {
    const xaxis = axisName('xaxis', index) as `xaxis${number}`
    const yaxis = axisName('yaxis', index) as `yaxis${number}`
    // Plotly accepts arbitrary numbered axes; upstream typings list only the first nine.
    const x = axisName('x', index) as AxisName
    const y = axisName('y', index) as AxisName
    const top = 1 - index * (panelHeight + gap)
    layout[xaxis] = {
      anchor: y,
      matches: index === 0 ? undefined : 'x',
      showticklabels: index === phases.length - 1,
      title: index === phases.length - 1 ? { text: xLabel(xAxis) } : undefined,
      zeroline: false
    }
    layout[yaxis] = {
      anchor: x,
      domain: [top - panelHeight, top],
      title: { text: 'Seconds' },
      automargin: true,
      zeroline: false,
      rangemode: 'tozero'
    }
  }
  return { traces, layout, phases }
}
