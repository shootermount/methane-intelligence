import { Link, useSearchParams } from 'react-router-dom'
import { dt, money, num, pct, PRIORITIES, SOURCES, type EventRow } from '../api'
import { Field, Loading, Page, Panel, PriorityTag, StatusTag, Table, useApp, useData } from '../ui'

export default function Events() {
  const { meta } = useApp()
  const [q, setQ] = useSearchParams()
  const { data, error, reload } = useData<EventRow[]>(`/api/events?${q}`)
  const set = (k: string, v: string) => setQ(p => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n }, { replace: true })
  const select = (k: string, label: string, options: [string, string][]) => (
    <Field label={label}><select className="field" value={q.get(k) ?? ''} onChange={e => set(k, e.target.value)}>
      <option value="">All</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select></Field>
  )
  return (
    <Page title="Events" note="Every event is a potential leak until an engineer confirms it on site.">
      <section className="panel grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Field label="From"><input type="date" className="field" value={q.get('date_from') ?? ''} onChange={e => set('date_from', e.target.value)} /></Field>
        <Field label="To"><input type="date" className="field" value={q.get('date_to') ?? ''} onChange={e => set('date_to', e.target.value)} /></Field>
        {select('equipment', 'Unit', meta.equipment.map(e => [e.code, e.name]))}
        {select('source', 'Source', Object.entries(SOURCES))}
        {select('priority', 'Priority', Object.entries(PRIORITIES))}
        {select('status', 'Status', Object.entries(meta.statuses))}
      </section>
      {!data ? <Loading error={error} retry={reload} /> : (
        <Panel>
          <div className="mb-3 flex min-h-8 items-center justify-between text-sm text-muted">
            <span>Found: {data.length}</span>
            {q.size > 0 && <button className="link min-h-8" onClick={() => setQ({}, { replace: true })}>Clear filters</button>}
          </div>
          <Table head={['Unit, coordinates', 'Priority', 'Status', 'Detected, source', ['kg/h', 'num'], ['Confidence', 'num'], ['Loss, estimate', 'num']]}
            empty={!data.length && 'Nothing matches these filters.'}>
            {data.map(e => (
              <tr key={e.id} className="hover:bg-raised">
                <td className="min-w-44"><Link className="link" to={`/events/${e.id}`}>{e.equipment}</Link><span className="block text-xs text-muted tabular-nums">#{e.id}: {e.latitude.toFixed(4)}, {e.longitude.toFixed(4)}</span></td>
                <td><PriorityTag p={e.priority} score={e.priority_score} /></td><td><StatusTag s={e.status} />{e.active && <span className="mt-1 block pl-2.5 text-xs text-muted">ongoing</span>}</td>
                <td className="whitespace-nowrap">{dt(e.detected_at)}<span className="block text-xs text-muted">{SOURCES[e.source]}</span></td><td className="num">{num(e.rate, 1)}</td><td className="num">{pct(e.confidence)}</td>
                <td className="num">{money(e.loss)}<span className="block text-xs text-muted">{money(e.loss_min)} – {money(e.loss_max)}</span></td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}
    </Page>
  )
}
