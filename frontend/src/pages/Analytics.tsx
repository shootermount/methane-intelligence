import { Link } from 'react-router-dom'
import { money, num, pct, type AnalyticsData } from '../api'
import { DailyChart, HBars, COOL } from '../charts'
import { Loading, Page, Panel, Stat, StatusTag, Table, useData } from '../ui'

export default function Analytics() {
  const { data: d, error, reload } = useData<AnalyticsData>('/api/analytics')
  if (!d) return <Loading error={error} retry={reload} />
  const bars = (f: 'loss' | 'hours') => [...d.by_equipment].sort((a, b) => b[f] - a[f]).map(e => ({ label: e.name, value: e[f] }))
  return (
    <Page title="Financial analytics" note="False positives are excluded. Savings count verified repairs only.">
      <section className="panel grid grid-cols-2 gap-5 lg:grid-cols-4">
        <Stat label="Loss, estimate" value={money(d.totals.loss)} />
        <Stat label="Savings, forecast" value={money(d.totals.savings)} sub={`over ${d.forecast_days} days`} />
        <Stat label="Completed repairs" value={money(d.totals.repair_done)} />
        <Stat label="Open estimates" value={money(d.totals.repair_planned)} />
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Loss by unit"><HBars data={bars('loss')} name="Loss by unit" format={money} /></Panel>
        <Panel title="Most problematic units" note="Total leak duration"><HBars data={bars('hours')} name="Leak duration" color={COOL} format={v => `${num(v)} h`} /></Panel>
      </div>
      <Panel title="Daily loss"><DailyChart data={d.daily} field="loss" unit="$" name="Loss" /></Panel>
      <Panel title="Summary by unit">
        <Table head={['Unit', ['Events', 'num'], ['Loss', 'num'], ['Range', 'num'], ['Repair estimates', 'num'], ['Savings, forecast', 'num']]}>
          {d.by_equipment.map(e => <tr key={e.code}><td className="min-w-44">{e.name}</td><td className="num">{e.events}</td><td className="num">{money(e.loss)}</td><td className="num">{money(e.loss_min)} – {money(e.loss_max)}</td><td className="num">{money(e.repair_cost)}</td><td className="num">{money(e.savings)}</td></tr>)}
        </Table>
      </Panel>
      <Panel title="Repair effectiveness">
        <Table head={['Unit', 'Status', ['Before, ppm', 'num'], ['After, ppm', 'num'], ['Reduction', 'num'], ['Time to fix', 'num'], ['Estimate', 'num'], ['Savings, forecast', 'num']]} empty={!d.repairs.length && 'No completed repairs yet.'}>
          {d.repairs.map(r => <tr key={r.event_id}><td className="min-w-44"><Link className="link" to={`/events/${r.event_id}`}>#{r.event_id}, {r.equipment}</Link></td><td><StatusTag s={r.status} /></td>
            <td className="num">{num(r.ppm_before, 1)}</td><td className="num">{r.ppm_after === null ? 'no data' : num(r.ppm_after, 1)}</td><td className="num">{r.reduction === null ? 'no data' : pct(r.reduction)}</td>
            <td className="num">{num(r.hours_to_fix)} h</td><td className="num">{money(r.repair_cost)}</td><td className="num">{r.savings === null ? 'awaiting verification' : money(r.savings)}</td></tr>)}
        </Table>
      </Panel>
    </Page>
  )
}
