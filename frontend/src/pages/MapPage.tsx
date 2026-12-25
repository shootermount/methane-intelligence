import L from 'leaflet'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { date, dt, money, num, type MapData, type PlumeRow } from '../api'
import { Field, Loading, Page, Panel, PRIORITY_COLOR, PriorityTag, StatusTag, Table, useApp, useData } from '../ui'

type Eq = MapData['equipment'][number]
const CLOSED = ['Repaired', 'Verified', 'False Positive']
const current = (e: Eq) => e.events.filter(x => !CLOSED.includes(x.status)).sort((a, b) => b.priority_score - a.priority_score)[0]
const label = (text: string) => { const s = document.createElement('span'); s.textContent = text; return s }
const base = (box: HTMLDivElement) => {
  const map = L.map(box, { scrollWheelZoom: false, zoomSnap: 0.25 })
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 21, maxNativeZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map)
  return map
}

export default function MapPage() {
  const [q, setQ] = useSearchParams()
  const world = q.get('view') === 'satellite'
  return (
    <Page title="Map" note={world ? 'Large methane plumes from oil and gas sites that a satellite saw in 2021.' : 'Units that can leak and the sensors around them. Choose a unit to see its state.'}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Map view">
        <button aria-pressed={!world} className={`btn ${world ? 'btn-plain' : 'btn-primary'}`} onClick={() => setQ({})}>This site</button>
        <button aria-pressed={world} className={`btn ${world ? 'btn-primary' : 'btn-plain'}`} onClick={() => setQ({ view: 'satellite' })}>Seen from space</button>
      </div>
      {world ? <Satellite /> : <Site />}
    </Page>
  )
}

function Site() {
  const { meta } = useApp()
  const { data, error, reload } = useData<MapData>('/api/map')
  const box = useRef<HTMLDivElement>(null)
  const [code, setCode] = useState<string>()

  useEffect(() => {
    if (!data || !box.current) return
    const map = base(box.current)
    map.fitBounds(L.latLngBounds([...data.sensors, ...data.equipment].map(e => [e.latitude, e.longitude])), { padding: [36, 36] })
    for (const s of data.sensors)
      L.circleMarker([s.latitude, s.longitude], { radius: 6, weight: 2, color: '#fff', fillColor: '#0a5560', fillOpacity: 1 }).bindTooltip(label(`Sensor ${s.name}`)).addTo(map)
    for (const e of data.equipment) {
      const ev = current(e)
      const m = L.circleMarker([e.latitude, e.longitude], { radius: ev ? 15 : 11, weight: 3, color: '#fff', fillColor: ev ? PRIORITY_COLOR[ev.priority] : '#0d6338', fillOpacity: 1 }).addTo(map)
      m.bindTooltip(label(ev ? `${e.name}: ${ev.priority.toLowerCase()}` : `${e.name}: no alerts`), { permanent: true, direction: 'bottom', offset: [0, 14], className: 'map-label' })
      m.on('click', () => setCode(e.code))
    }
    return () => { map.remove() }
  }, [data])

  if (!data) return <Loading error={error} retry={reload} />
  const selected = data.equipment.find(e => e.code === code)
    ?? [...data.equipment].sort((a, b) => (current(b)?.priority_score ?? 0) - (current(a)?.priority_score ?? 0))[0]
  const ev = current(selected)
  const history = selected.events.filter(x => x !== ev)
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[1fr_24rem]">
      <div className="panel overflow-hidden !p-0">
        <div ref={box} role="region" className="z-0 h-[24rem] sm:h-[38rem]" aria-label="Map of the site. The same information is in the unit list next to it." />
        <ul className="flex flex-wrap gap-x-6 gap-y-2 border-t border-line px-5 py-4">
          {[['#b3201f', 'Critical'], ['#c2540a', 'High'], ['#8a6100', 'Medium'], ['#0d6338', 'No open alerts'], ['#0a5560', 'Sensor (small dot)']].map(([c, t]) => <li key={t} className="flex items-center gap-2"><span aria-hidden="true" className={`rounded-full ${t.startsWith('S') ? 'size-2.5' : 'size-4'}`} style={{ background: c }} />{t}</li>)}
        </ul>
      </div>
      <Panel>
        <div className="mb-5"><Field label="Unit"><select className="field" value={selected.code} onChange={e => setCode(e.target.value)}>
          {data.equipment.map(e => <option key={e.code} value={e.code}>{e.name}</option>)}
        </select></Field></div>
        {ev ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3"><PriorityTag p={ev.priority} score={ev.priority_score} /><StatusTag s={ev.status} /></div>
            <div><p className="figure text-4xl">{money(ev.loss_forecast)}</p><p className="mt-1.5 text-muted">could be lost in {meta.settings.forecast_days} days if not fixed</p></div>
            <dl className="grid grid-cols-2 gap-3">
              <div><dt className="text-muted">Leak rate</dt><dd>{num(ev.rate, 2)} kg/h</dd></div>
              <div><dt className="text-muted">Lasted</dt><dd>{num(ev.duration_h, 1)} h</dd></div>
              <div className="col-span-2"><dt className="text-muted">Detected</dt><dd>{dt(ev.detected_at)} UTC</dd></div>
            </dl>
            <Link className="btn btn-primary w-full" to={`/events/${ev.id}`}>Open alert</Link>
          </div>
        ) : <p>No open alerts for this unit.</p>}
        {history.length > 0 && (
          <div className="mt-6 border-t border-line pt-5">
            <h2 className="mb-2">Other alerts here</h2>
            <ul>{history.map(h => <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><Link className="link" to={`/events/${h.id}`}>#{h.id}, {date(h.detected_at)}</Link><StatusTag s={h.status} /></li>)}</ul>
          </div>
        )}
      </Panel>
    </div>
  )
}

const REGIONS: Record<string, [string, [[number, number], [number, number]]]> = {
  world: ['Whole world', [[-38, -125], [62, 145]]],
  asia: ['Kazakhstan and Central Asia', [[35, 46], [55, 87]]],
  na: ['North America', [[22, -125], [56, -66]]],
  mena: ['Middle East and North Africa', [[15, -10], [40, 62]]],
}

function Satellite() {
  const { data, error, reload } = useData<PlumeRow[]>('/api/satellite')
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map>(null)
  const [region, setRegion] = useState('world')
  useEffect(() => {
    if (!data || !box.current) return
    const m = base(box.current)
    map.current = m
    m.fitBounds(REGIONS.world[1])
    const renderer = L.canvas()
    for (const p of [...data].sort((a, b) => b.rate - a.rate))
      L.circleMarker([p.lat, p.lon], { renderer, radius: 3 + Math.sqrt(p.rate) * 0.7, weight: 1, color: '#7a3000', fillColor: '#e8702a', fillOpacity: 0.55 })
        .bindTooltip(label(`${date(p.date)}: ${num(p.rate)} ± ${num(p.uncertainty)} tonnes per hour`)).addTo(m)
    return () => { m.remove(); map.current = null }
  }, [data])
  const [[south, west], [north, east]] = REGIONS[region][1]
  const here = useMemo(() => (data ?? []).filter(p => region === 'world' || (p.lat >= south && p.lat <= north && p.lon >= west && p.lon <= east)).sort((a, b) => b.rate - a.rate), [data, region, south, north, west, east])
  if (!data) return <Loading error={error} retry={reload} />
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[1fr_24rem]">
      <div className="panel overflow-hidden !p-0">
        <div ref={box} role="region" className="z-0 h-[24rem] sm:h-[38rem]" aria-label="World map of methane plumes. The largest ones are listed next to it." />
        <p className="border-t border-line px-5 py-4 text-muted">Bigger circles mean more gas. Source: Schuit et al. 2023, Sentinel-5P/TROPOMI, <a className="link" href="https://zenodo.org/records/8087134" target="_blank" rel="noreferrer">Zenodo</a>, CC BY 4.0.</p>
      </div>
      <Panel>
        <Field label="Region"><select className="field" value={region} onChange={e => { setRegion(e.target.value); map.current?.fitBounds(REGIONS[e.target.value][1]) }}>
          {Object.entries(REGIONS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}
        </select></Field>
        <p className="mt-5"><b className="figure text-4xl">{num(here.length)}</b> <span className="text-muted">plumes in 2021</span></p>
        <p className="mt-3 text-muted">These leaks are thousands of times larger than those on this site. A satellite sees only the biggest ones and cannot tell which unit leaks. That is why sites need their own sensors.</p>
        <h2 className="mt-6 mb-2">Largest plumes</h2>
        <Table name="Largest plumes" head={['Date', 'Place (lat, lon)', ['Tonnes/h', 'num']]}>
          {here.slice(0, 6).map(p => <tr key={p.date + p.lat + p.lon}><td className="whitespace-nowrap">{date(p.date)}</td><td className="whitespace-nowrap tabular-nums">{p.lat.toFixed(1)}, {p.lon.toFixed(1)}</td><td className="num">{num(p.rate)}</td></tr>)}
        </Table>
      </Panel>
    </div>
  )
}
