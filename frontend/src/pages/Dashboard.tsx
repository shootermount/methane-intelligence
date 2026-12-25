import { Link } from 'react-router-dom'
import { money, num, type DashboardData, type MapData } from '../api'
import { DailyChart } from '../charts'
import { Scene } from '../Scene'
import { Loading, Panel, PriorityTag, RangeBar, Stat, StatusTag, useApp, useData } from '../ui'
import { useEffect } from 'react'

export default function Dashboard() {
  const { meta } = useApp()
  const { data: d, error, reload } = useData<DashboardData>('/api/dashboard')
  const map = useData<MapData>('/api/map')
  useEffect(() => { document.title = 'Overview | Methane Intelligence' }, [])
  if (!d) return <Loading error={error} retry={reload} />
  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-2xl bg-linear-to-b from-[#0e2229] to-[#1b3d47]">
        <div className="flex flex-wrap items-start justify-between gap-5 p-5 sm:p-8 sm:pb-0">
          <div className="relative z-1">
            <h1 className="!text-2xl font-semibold text-muted">{meta.facility}</h1>
            <div className="mt-4 text-sm">Leaking right now</div>
            <div className="figure mt-1 text-7xl sm:text-9xl">{num(d.active_rate)}<span className="ml-2 text-4xl font-semibold text-muted sm:text-5xl">kg/h of methane</span></div>
            <p className="mt-3 text-muted">Active events: {d.active_events}. That is about {money(d.active_loss_per_day)} per day.</p>
          </div>
          <Link className="btn btn-primary" to="/map">Open map</Link>
        </div>
        <div>{map.data ? <Scene data={map.data} /> : <div className="aspect-[1000/420]" />}</div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
        <Panel title="What to fix first">
          {!d.queue.length && <p className="text-muted">No open events.</p>}
          <ol className="-mx-2 -my-2">
            {d.queue.map((e, i) => (
              <li key={e.id}>
                <Link to={`/events/${e.id}`} className="grid grid-cols-[2rem_1fr_auto] items-center gap-x-3 rounded-xl px-2 py-3.5 hover:bg-raised">
                  <span className="figure text-3xl text-muted">{i + 1}</span>
                  <span className="min-w-0">
                    <span className="block font-semibold">{e.equipment}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm"><PriorityTag p={e.priority} score={e.priority_score} /><StatusTag s={e.status} /></span>
                  </span>
                  <span className="text-right"><span className="figure block text-3xl">{money(e.loss)}</span><span className="text-sm text-muted">{num(e.rate, 1)} kg/h</span></span>
                </Link>
              </li>
            ))}
          </ol>
        </Panel>
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-1">
          <Panel><Stat big label="Gas lost in this period, estimate" value={money(d.loss)} /><RangeBar min={d.loss_min} base={d.loss} max={d.loss_max} /></Panel>
          <Panel><Stat big label="Prevented loss, forecast" value={<span className="text-good">{money(d.prevented)}</span>} sub={`Next ${d.forecast_days} days, verified repairs only`} /></Panel>
        </div>
      </div>

      <section className="grid grid-cols-2 gap-x-6 gap-y-7 px-1 py-2 md:grid-cols-4">
        <Stat label="Events detected" value={d.events} sub={`false positives: ${d.false_positive}`} />
        <Stat label="Leaks confirmed" value={d.confirmed} />
        <Stat label="Fixed" value={d.resolved} sub={`verified: ${d.verified}`} />
        <Stat label="Open tasks" value={d.open_tasks} sub={d.overdue_tasks ? `overdue: ${d.overdue_tasks}` : 'none overdue'} />
      </section>
      <Panel title="Daily methane emissions" note="Estimated mass across all events except false positives">
        <DailyChart data={d.daily} field="kg" unit="kg" name="Emissions" />
      </Panel>
    </div>
  )
}
