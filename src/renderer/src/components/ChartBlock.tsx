import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { parseChartSpec } from '@shared/chartSpec'

/** Colours for series and slices, readable in light and dark themes. */
const COLOURS = ['#4c6ef5', '#f59f00', '#12b886', '#e64980', '#7950f2', '#fd7e14', '#15aabf', '#82c91e']

/** A ```chart block from an answer, drawn; or the JSON with a note if it can't be. */
export function ChartBlock({ source }: { source: string }): React.JSX.Element {
  const parsed = parseChartSpec(source)
  if ('error' in parsed) {
    return (
      <div className="chart-block chart-error">
        <p className="warn">{parsed.error}</p>
        <pre>{source}</pre>
      </div>
    )
  }
  const { spec } = parsed
  const axes = (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
      <XAxis dataKey={spec.x} stroke="var(--muted)" fontSize={12} />
      <YAxis stroke="var(--muted)" fontSize={12} />
      <Tooltip />
      {spec.series.length > 1 && <Legend />}
    </>
  )
  let chart: React.JSX.Element
  switch (spec.type) {
    case 'bar':
      chart = (
        <BarChart data={spec.data}>
          {axes}
          {spec.series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.name} fill={COLOURS[i % COLOURS.length]} isAnimationActive={false} />
          ))}
        </BarChart>
      )
      break
    case 'line':
      chart = (
        <LineChart data={spec.data}>
          {axes}
          {spec.series.map((s, i) => (
            <Line key={s.key} dataKey={s.key} name={s.name} stroke={COLOURS[i % COLOURS.length]} strokeWidth={2} isAnimationActive={false} />
          ))}
        </LineChart>
      )
      break
    case 'area':
      chart = (
        <AreaChart data={spec.data}>
          {axes}
          {spec.series.map((s, i) => (
            <Area key={s.key} dataKey={s.key} name={s.name} stroke={COLOURS[i % COLOURS.length]} fill={COLOURS[i % COLOURS.length]} fillOpacity={0.25} isAnimationActive={false} />
          ))}
        </AreaChart>
      )
      break
    case 'pie':
      chart = (
        <PieChart>
          <Tooltip />
          <Legend />
          <Pie data={spec.data} dataKey={spec.series[0]!.key} nameKey={spec.x} outerRadius="80%" isAnimationActive={false}>
            {spec.data.map((_, i) => (
              <Cell key={i} fill={COLOURS[i % COLOURS.length]} />
            ))}
          </Pie>
        </PieChart>
      )
      break
  }
  return (
    <figure className="chart-block" aria-label={spec.title || 'Chart'}>
      {spec.title && <figcaption>{spec.title}</figcaption>}
      <div className="chart-area">
        <ResponsiveContainer width="100%" height="100%">
          {chart}
        </ResponsiveContainer>
      </div>
    </figure>
  )
}
