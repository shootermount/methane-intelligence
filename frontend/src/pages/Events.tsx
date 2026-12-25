import { Link, useSearchParams } from 'react-router-dom'
import { dt, money, num, PRIORITIES, SOURCES, type EventRow } from '../api'
import { DayField, Field, Loading, Page, Panel, PriorityTag, StatusTag, Table, useApp, useData } from '../ui'

export default function Events() {
  const { meta } = useApp()
  const [q, setQ] = useSearchParams()
  const { data, error, reload } = useData<EventRow[]>(`/api/events?${q}`)
  const set = (k: string, v: string) => setQ(p => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n }, { replace: true })
  const select = (k: string, label: string, all: string, options: [string, string][]) => (
    <Field label={label}><select className="field" value={q.get(k) ?? ''} onChange={e => set(k, e.target.value)}>
      <option value="">{all}</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select></Field>
  )
  return (
    <Page title="Alerts" note="An alert is a possible leak until an engineer confirms it on site. The most urgent ones are at the top.">
      <section className="panel" aria-label="Filters">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {select('equipment', 'Unit', 'All units', meta.equipment.map(e => [e.code, e.name]))}
          {select('status', 'Status', 'Any status', Object.entries(meta.statuses))}
          {select('priority', 'Priority', 'Any priority', Object.entries(PRIORITIES))}
          <DayField label="From" any="First day" value={q.get('date_from') ?? ''} onChange={v => set('date_from', v)} />
          <DayField label="To" any="Last day" value={q.get('date_to') ?? ''} onChange={v => set('date_to', v)} />
          {select('source', 'Data source', 'All sources', Object.entries(SOURCES))}
        </div>
      </section>
      {!data ? <Loading error={error} retry={reload} /> : (
        <Panel>
          <div className="mb-2 flex min-h-11 items-center justify-between gap-3">
            <p role="status" className="font-medium">{data.length === 1 ? '1 alert' : `${data.length} alerts`}</p>
            {q.size > 0 && <button className="link min-h-11" onClick={() => setQ({}, { replace: true })}>Clear filters</button>}
          </div>
          {!data.length && <p className="py-6 text-center text-muted">No alerts match these filters.</p>}
          <ul className="md:hidden">
            {data.map(e => (
              <li key={e.id} className="border-t border-line py-4">
                <div className="flex justify-between gap-3"><Link className="link text-lg" to={`/events/${e.id}`}>{e.equipment}</Link><span className="font-semibold">{money(e.loss_forecast)}</span></div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2"><PriorityTag p={e.priority} score={e.priority_score} /><StatusTag s={e.status} /></div>
                <p className="mt-2 text-muted">#{e.id}, {dt(e.detected_at)}, {num(e.rate, 1)} kg/h{e.active && <span className="font-medium text-critical">, leaking now</span>}</p>
              </li>
            ))}
          </ul>
          {data.length > 0 && <div className="hidden md:block">
            <Table name="Alerts" head={['Unit', 'Priority', 'Status', 'Detected (UTC)', ['Leak rate', 'num'], [`Cost in ${meta.settings.forecast_days} days`, 'num']]}>
              {data.map(e => (
                <tr key={e.id} className="hover:bg-bg">
                  <td><Link className="link" to={`/events/${e.id}`}>{e.equipment}</Link><span className="block text-sm text-muted tabular-nums">#{e.id}, {e.latitude.toFixed(5)}, {e.longitude.toFixed(5)}</span></td>
                  <td><PriorityTag p={e.priority} score={e.priority_score} /></td><td><StatusTag s={e.status} />{e.active && <span className="mt-1 block text-sm font-medium text-critical">Leaking now</span>}</td>
                  <td className="whitespace-nowrap">{dt(e.detected_at)}<span className="block text-sm text-muted">{SOURCES[e.source]}</span></td><td className="num">{num(e.rate, 2)} kg/h</td>
                  <td className="num font-medium">{money(e.loss_forecast)}</td>
                </tr>
              ))}
            </Table>
          </div>}
        </Panel>
      )}
    </Page>
  )
}
