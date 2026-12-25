import { Link } from 'react-router-dom'
import { date, money, num, type DashboardData, type MapData } from '../api'
import { DailyChart } from '../charts'
import { Scene } from '../Scene'
import { Loading, Page, Panel, PriorityTag, RangeBar, Stat, StatusTag, useApp, useData } from '../ui'

export default function Dashboard() {
  const { meta } = useApp()
  const { data: d, error, reload } = useData<DashboardData>('/api/dashboard')
  const map = useData<MapData>('/api/map')
  if (!d) return <Loading error={error} retry={reload} />
  const urgent = d.queue.find(e => e.active)
  const leaking = d.active_events > 0
  return (
    <Page title="Overview" note={`${meta.facility}: ${meta.equipment.length} units watched by ${meta.sensors} methane sensors.`}>
      <section className="panel overflow-hidden !p-0">
        <div className="grid lg:grid-cols-[22rem_1fr]">
          <div className="p-5 sm:p-7">
            <h2 className={leaking ? 'text-critical' : 'text-good'}>{leaking ? `Leaking now: ${d.active_units.join(', ').toLowerCase()}` : 'No active leaks right now'}</h2>
            {leaking ? <>
              <p className="figure mt-3 text-5xl">{num(d.active_rate, 1)} <span className="text-2xl font-semibold tracking-normal">kg per hour</span></p>
              <p className="mt-3 text-muted">If nobody fixes it, this could cost about <b className="font-semibold text-ink">{money(d.active_loss_forecast)}</b> over {d.forecast_days} days.</p>
              {urgent && <Link className="btn btn-primary mt-5 w-full" to={`/events/${urgent.id}`}>Go to this leak</Link>}
            </> : <p className="mt-3 text-muted">Older alerts below may still need a check.</p>}
          </div>
          <div className="flex items-end border-t border-line bg-linear-to-b from-[#eef4f4] from-70% to-[#d5e2e3] to-90% lg:border-t-0 lg:border-l">{map.data ? <Scene data={map.data} /> : <div className="aspect-[1000/350] w-full" />}</div>
        </div>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Panel title="Fix these first" note="Open alerts, most urgent at the top. Costs show what a leak could lose if it is not fixed.">
          {!d.queue.length && <p>Nothing to fix. All alerts are closed.</p>}
          <ol className="-mx-3">
            {d.queue.map((e, i) => (
              <li key={e.id} className="border-t border-line first:border-0">
                <Link to={`/events/${e.id}`} className="grid grid-cols-[1.5rem_1fr_auto] items-center gap-x-3 rounded-xl px-3 py-4 hover:bg-raised">
                  <span className="text-xl font-semibold text-muted">{i + 1}</span>
                  <span className="min-w-0">
                    <span className="block text-lg font-semibold">{e.equipment}{e.active && <span className="ml-2 text-base text-critical">leaking now</span>}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5"><PriorityTag p={e.priority} score={e.priority_score} /><StatusTag s={e.status} /><span className="text-muted">{date(e.detected_at)}</span></span>
                  </span>
                  <span className="text-right"><span className="figure block text-2xl">{money(e.loss_forecast)}</span><span className="text-sm text-muted">in {d.forecast_days} days</span></span>
                </Link>
              </li>
            ))}
          </ol>
          <Link className="btn btn-plain mt-4" to="/events">See all alerts</Link>
        </Panel>
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-1">
          <Panel title="Gas lost so far" note="Estimate for the days recorded"><p className="figure text-4xl">{money(d.loss)}</p><RangeBar min={d.loss_min} base={d.loss} max={d.loss_max} /></Panel>
          <Panel title="Loss prevented by repairs"><p className="figure text-4xl text-good">{money(d.prevented)}</p><p className="mt-2 text-muted">Forecast for {d.forecast_days} days. Counts only repairs confirmed by new readings. The repairs are demo examples.</p></Panel>
        </div>
      </div>

      <section className="panel grid grid-cols-2 gap-x-6 gap-y-6 md:grid-cols-4" aria-label="Key numbers">
        <Stat label="Alerts" value={d.events} sub={`${d.false_positive} were false alarms`} />
        <Stat label="Confirmed leaks" value={d.confirmed} />
        <Stat label="Repaired" value={d.resolved} sub={`${d.verified} verified by readings`} />
        <Stat label="Open repair tasks" value={d.open_tasks} sub={d.overdue_tasks ? `${d.overdue_tasks} overdue` : 'None overdue'} />
      </section>
      <Panel title="Methane released per day" note="Estimated from sensor readings. False alarms are not counted.">
        <DailyChart data={d.daily} field="kg" name="Methane" />
      </Panel>
    </Page>
  )
}
