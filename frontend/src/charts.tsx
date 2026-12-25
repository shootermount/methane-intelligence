import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { day, dt, num } from './api'

export const GAS = '#e8702a', COOL = '#2a9db0'
const axis = { stroke: '#a3bcc1', fontSize: 12, tickLine: false, axisLine: { stroke: '#28474f' } }
const tip = {
  contentStyle: { background: '#1b3841', border: '1px solid #28474f', borderRadius: 10, color: '#f0f6f5', fontSize: 13 },
  labelStyle: { color: '#a3bcc1' }, itemStyle: { color: '#f0f6f5' }, isAnimationActive: false,
}
const grid = <CartesianGrid stroke="#1e3d46" vertical={false} />

export function DailyChart({ data, field, unit, name }: { data: { date: string; kg: number; loss: number }[]; field: 'kg' | 'loss'; unit: string; name: string }) {
  const f = (v: number) => (unit === '$' ? `$${num(v)}` : `${num(v)} ${unit}`)
  return (
    <div className="h-64" role="img" aria-label={`${name} per day`}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ left: 0, right: 4, top: 8 }} barCategoryGap={2}>
          {grid}
          <XAxis dataKey="date" tickFormatter={day} minTickGap={24} {...axis} />
          <YAxis width={76} tickFormatter={f} {...axis} axisLine={false} />
          <Tooltip {...tip} cursor={{ fill: '#ffffff0d' }} labelFormatter={v => day(String(v))} formatter={v => [f(Number(v)), name]} />
          <Bar dataKey={field} fill={GAS} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function HBars({ data, name, color = GAS, format }: { data: { label: string; value: number }[]; name: string; color?: string; format: (v: number) => string }) {
  const max = Math.max(...data.map(d => d.value), 1e-9)
  return (
    <ul className="space-y-3" aria-label={name}>
      {data.map(d => (
        <li key={d.label} title={`${d.label}: ${format(d.value)}`}>
          <div className="mb-1 flex justify-between gap-3 text-sm"><span>{d.label}</span><span className="whitespace-nowrap tabular-nums">{format(d.value)}</span></div>
          <div className="h-2.5 rounded-r bg-raised"><div className="h-full rounded-r" style={{ width: `${(d.value / max) * 100}%`, background: color }} /></div>
        </li>
      ))}
    </ul>
  )
}

export function PpmChart({ data, baseline, repairedAt }: { data: { t: string; ppm: number; anomaly: boolean }[]; baseline: number; repairedAt: string | null }) {
  const ms = (s: string) => Date.parse(`${s.slice(0, 19)}Z`)
  const rows = data.map(d => ({ ...d, x: ms(d.t) }))
  if (!rows.length) return <p className="text-muted">No readings.</p>
  const end = rows[rows.length - 1].x, fix = repairedAt ? ms(repairedAt) : null
  const DAY = 86400000, step = Math.max(1, Math.round((end - rows[0].x) / DAY / 7)) * DAY
  const ticks: number[] = []
  for (let t = Math.ceil(rows[0].x / DAY) * DAY; t <= end; t += step) ticks.push(t)
  const label = (v: number) => dt(new Date(v).toISOString())
  return (
    <>
      <div className="h-72" role="img" aria-label="Methane concentration over time">
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ left: 0, right: 8, top: 22 }}>
            {grid}
            <XAxis dataKey="x" type="number" domain={['dataMin', 'dataMax']} ticks={ticks} tickFormatter={v => day(new Date(v).toISOString())} minTickGap={16} {...axis} />
            <YAxis width={48} {...axis} axisLine={false} />
            <Tooltip {...tip} labelFormatter={v => `${label(Number(v))} UTC`} formatter={(v, _n, p) => [`${num(Number(v), 1)} ppm${p.payload.anomaly ? ', anomaly' : ''}`, 'Methane']} />
            {fix && end > fix && <ReferenceArea x1={fix} x2={end} fill="#4fcf8e" fillOpacity={0.08} />}
            <ReferenceLine y={baseline} stroke="#a3bcc1" strokeDasharray="4 4" />
            {fix && <ReferenceLine x={fix} stroke="#f0f6f5" label={{ value: 'Repair', fill: '#f0f6f5', fontSize: 12, position: 'top' }} />}
            <Line dataKey="ppm" stroke={GAS} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-sm text-muted">Orange line: methane concentration, ppm. Dashed line: unit baseline, {num(baseline, 1)} ppm.</p>
    </>
  )
}
