import L from 'leaflet'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { date, dt, money, num, pct, PRIORITIES, type MapData, type Priority } from '../api'
import { Loading, Page, Panel, PRIORITY_COLOR, PriorityTag, StatusTag, useApp, useData } from '../ui'

type Eq = MapData['equipment'][number]
const CLOSED = ['Repaired', 'Verified', 'False Positive']
const current = (e: Eq) => e.events.filter(x => !CLOSED.includes(x.status)).sort((a, b) => b.priority_score - a.priority_score)[0]
const CONFIRMED = ['Confirmed', 'Repair Scheduled', 'In Progress']

export default function MapPage() {
  const { meta } = useApp()
  const { data, error, reload } = useData<MapData>('/api/map')
  const box = useRef<HTMLDivElement>(null)
  const [code, setCode] = useState<string>()

  useEffect(() => {
    if (!data || !box.current) return
    const map = L.map(box.current, { scrollWheelZoom: false })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map)
    map.fitBounds(L.latLngBounds(data.equipment.map(e => [e.latitude, e.longitude])), { padding: [55, 55] })
    for (const e of data.equipment) {
      const ev = current(e)
      const m = L.circleMarker([e.latitude, e.longitude], {
        radius: ev ? { Critical: 17, High: 14, Medium: 12, Low: 10 }[ev.priority] : 8, weight: 3,
        color: ev ? PRIORITY_COLOR[ev.priority] : '#7fd3de',
        fillColor: ev ? PRIORITY_COLOR[ev.priority] : '#122930',
        fillOpacity: ev ? (CONFIRMED.includes(ev.status) ? 0.85 : 0.2) : 1,
      }).addTo(map)
      const short = e.name.split(' ').pop()
      const tip = document.createElement('span')
      tip.textContent = ev ? `${short}: ${PRIORITIES[ev.priority].toLowerCase()}` : `${short}: normal`
      m.bindTooltip(tip, { permanent: true, direction: 'bottom', offset: [0, 14], className: 'map-label' })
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
    <Page title="Site map" note={`${meta.facility}. The site is fictional and its coordinates are illustrative.`}>
      <div className="grid gap-6 xl:grid-cols-[1fr_23rem]">
        <div className="panel !p-0 overflow-hidden">
          <div ref={box} className="z-0 h-[24rem] sm:h-[36rem]" aria-label="Map of units" />
          <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-line px-4 py-3 text-sm">
            {(Object.keys(PRIORITIES) as Priority[]).map(p => <PriorityTag key={p} p={p} />)}
            <span className="text-muted">Solid fill: leak confirmed. Transparent: needs checking.</span>
          </div>
        </div>
        <Panel>
          <label className="label" htmlFor="eq">Unit</label>
          <select id="eq" className="field mb-5" value={selected.code} onChange={e => setCode(e.target.value)}>
            {data.equipment.map(e => <option key={e.code} value={e.code}>{e.name}</option>)}
          </select>
          {ev ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3"><PriorityTag p={ev.priority} score={ev.priority_score} /><StatusTag s={ev.status} /></div>
              <div><div className="figure text-6xl">{money(ev.loss)}</div><div className="mt-1.5 text-sm text-muted">estimated loss, {money(ev.loss_min)} – {money(ev.loss_max)}</div></div>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-muted">Emission rate</dt><dd>{num(ev.rate, 1)} kg/h</dd></div>
                <div><dt className="text-muted">Duration</dt><dd>{num(ev.duration_h)} h</dd></div>
                <div><dt className="text-muted">Detected</dt><dd>{dt(ev.detected_at)}</dd></div>
                <div><dt className="text-muted">Confidence</dt><dd>{pct(ev.confidence)}</dd></div>
              </dl>
              <p className="text-sm">{ev.reason}</p>
              <Link className="btn btn-primary w-full" to={`/events/${ev.id}`}>Open event</Link>
            </div>
          ) : <p className="text-muted">No open events. Unit baseline: {num(selected.baseline_ppm, 1)} ppm.</p>}
          {history.length > 0 && (
            <div className="mt-6 border-t border-line pt-4">
              <h2 className="mb-2">Unit history</h2>
              <ul className="space-y-2 text-sm">
                {history.map(h => <li key={h.id} className="flex flex-wrap items-center justify-between gap-2"><Link className="link" to={`/events/${h.id}`}>#{h.id}, {date(h.detected_at)}</Link><StatusTag s={h.status} /></li>)}
              </ul>
            </div>
          )}
        </Panel>
      </div>
    </Page>
  )
}
