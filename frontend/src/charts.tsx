import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { day, dt, money, num } from './api'

export const GAS = '#c2540a', COOL = '#0a5560'
const LIMIT = 0.5
const axis = { stroke: '#40555b', fontSize: 14, tickLine: false, axisLine: { stroke: '#cbd7d8' } }
const tip = {
  contentStyle: { background: '#fff', border: '1px solid #6d8388', borderRadius: 10, color: '#10262b', fontSize: 15 },
  labelStyle: { color: '#40555b' }, itemStyle: { color: '#10262b' }, isAnimationActive: false,
}
const grid = <CartesianGrid stroke="#e7eeee" vertical={false} />

export function DailyChart({ data, field, name }: { data: { date: string; kg: number; loss: number }[]; field: 'kg' | 'loss'; name: string }) {
  const f = (v: number) => (field === 'loss' ? money(v) : `${num(v, 1)} kg`)
  const top = data.reduce((a, b) => (b[field] > a[field] ? b : a), data[0])
  return (
    <>
      <div className="h-64" role="img" aria-label={`${name} per day. Highest on ${day(top.date)}: ${f(top[field])}.`}>
        <ResponsiveContainer>
          <BarChart data={data} margin={{ left: 0, right: 4, top: 8 }} barCategoryGap={8}>
            {grid}
            <XAxis dataKey="date" tickFormatter={day} minTickGap={16} {...axis} />
            <YAxis width={66} tickFormatter={v => (field === 'loss' ? `$${num(v)}` : `${num(v)} kg`)} {...axis} axisLine={false} />
            <Tooltip {...tip} cursor={{ fill: '#10262b0d' }} labelFormatter={v => day(String(v))} formatter={v => [f(Number(v)), name]} />
            <Bar dataKey={field} fill={GAS} radius={[4, 4, 0, 0]} maxBarSize={56} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3">
        <summary className="link inline-block py-2">Show the numbers</summary>
        <ul className="mt-1 max-w-sm">{data.map(d => <li key={d.date} className="flex justify-between border-b border-line py-1.5 tabular-nums"><span>{day(d.date)}</span><span>{f(d[field])}</span></li>)}</ul>
      </details>
    </>
  )
}

export function HBars({ data, name, color = GAS, format }: { data: { label: string; value: number }[]; name: string; color?: string; format: (v: number) => string }) {
  const max = Math.max(...data.map(d => d.value), 1e-9)
  return (
    <ul className="space-y-3.5" aria-label={name}>
      {data.map(d => (
        <li key={d.label}>
          <div className="mb-1 flex justify-between gap-3"><span>{d.label}</span><span className="font-medium whitespace-nowrap tabular-nums">{format(d.value)}</span></div>
          <div className="h-3 rounded bg-raised" aria-hidden="true"><div className="h-full rounded" style={{ width: `${(d.value / max) * 100}%`, background: color }} /></div>
        </li>
      ))}
    </ul>
  )
}

export function PpmChart({ data, repairedAt }: { data: { t: string; ppm: number; anomaly: boolean; other: boolean }[]; repairedAt: string | null }) {
  const ms = (s: string) => Date.parse(`${s.slice(0, 19)}Z`)
  const rows = data.map((d, i) => {
    const joins = d.other || data[i - 1]?.other || data[i + 1]?.other // keep the two lines connected
    return { ...d, x: ms(d.t), own: d.other ? null : d.ppm, rest: joins ? d.ppm : null }
  })
  if (!rows.length) return <p className="text-muted">No readings.</p>
  const start = rows[0].x, end = rows[rows.length - 1].x, fix = repairedAt ? ms(repairedAt) : null
  const HOUR = 3600000, span = (end - start) / HOUR, step = (span < 14 ? 3 : span < 30 ? 6 : 12) * HOUR
  const ticks: number[] = []
  for (let t = Math.ceil(start / step) * step; t <= end; t += step) ticks.push(t)
  const iso = (v: number) => new Date(v).toISOString()
  const tick = (v: number) => (iso(v).slice(11, 13) === '00' ? day(iso(v)) : iso(v).slice(11, 16))
  const other = rows.some(r => r.other)
  const top = rows.filter(r => !r.other || !other).reduce((a, b) => (b.ppm > a.ppm ? b : a))
  return (
    <>
      <div className="h-72" role="img" aria-label={`Methane above background. Peak ${num(top.ppm, 1)} ppm on ${dt(top.t)} UTC. Alert limit ${LIMIT} ppm.`}>
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ left: 0, right: 12, top: 24 }}>
            {grid}
            <XAxis dataKey="x" type="number" domain={['dataMin', 'dataMax']} ticks={ticks} tickFormatter={tick} minTickGap={14} {...axis} />
            <YAxis width={44} {...axis} axisLine={false} />
            <Tooltip {...tip} labelFormatter={v => `${dt(iso(Number(v)))} UTC`} formatter={(v, n, p) => (n === 'rest') !== p.payload.other ? [null, null] : [`${num(Number(v), 2)} ppm`, p.payload.other ? 'Another unit' : 'Methane']} />
            {fix && end > fix && <ReferenceArea x1={fix} x2={end} fill="#0d6338" fillOpacity={0.08} />}
            <ReferenceLine y={LIMIT} stroke="#40555b" strokeDasharray="5 4" />
            {fix && <ReferenceLine x={fix} stroke="#0d6338" strokeWidth={2} label={{ value: 'Repair', fill: '#0d6338', fontSize: 14, fontWeight: 600, position: 'top' }} />}
            <Line dataKey="rest" stroke="#8a9a9e" strokeWidth={1.5} dot={false} activeDot={false} isAnimationActive={false} />
            <Line dataKey="own" stroke={GAS} strokeWidth={2} dot={false} activeDot={{ r: 5 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-muted">Orange line: methane above the normal background, in parts per million (ppm), at the sensor that reads highest. {other && 'Grey line: gas from other units, which has its own alerts. '}Dashed line: alert limit, {LIMIT} ppm.{fix && ' Green area: after the repair.'}</p>
    </>
  )
}
