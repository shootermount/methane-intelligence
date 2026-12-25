import { Link } from 'react-router-dom'
import { money, num, pct, type AnalyticsData } from '../api'
import { DailyChart, HBars, COOL } from '../charts'
import { Loading, Page, Panel, Stat, StatusTag, Table, useData } from '../ui'

export default function Analytics() {
  const { data: d, error, reload } = useData<AnalyticsData>('/api/analytics')
  if (!d) return <Loading error={error} retry={reload} />
  const bars = (f: 'loss' | 'hours') => [...d.by_equipment].sort((a, b) => b[f] - a[f]).map(e => ({ label: e.name, value: e[f] }))
  return (
    <Page title="Analytics" note="Where gas and money are lost, and what repairs bring back. False alarms are not counted.">
      <section className="panel grid grid-cols-2 gap-6 lg:grid-cols-4" aria-label="Totals">
        <Stat label="Gas lost so far" value={money(d.totals.loss)} sub="Estimate" />
        <Stat label="Loss prevented" value={<span className="text-good">{money(d.totals.savings)}</span>} sub={`Forecast for ${d.forecast_days} days, verified repairs`} />
        <Stat label="Spent on repairs" value={money(d.totals.repair_done)} sub="Demo costs" />
        <Stat label="Planned repairs" value={money(d.totals.repair_planned)} sub="Demo costs" />
      </section>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Cost of lost gas by unit"><HBars data={bars('loss')} name="Cost of lost gas by unit" format={money} /></Panel>
        <Panel title="Hours of leaking by unit"><HBars data={bars('hours')} name="Hours of leaking by unit" color={COOL} format={v => `${num(v, 1)} h`} /></Panel>
      </div>
      <Panel title="Cost of lost gas per day"><DailyChart data={d.daily} field="loss" name="Lost gas" /></Panel>
      <Panel title="Did repairs work?">
        <Table name="Repair results" head={['Repair', 'Status', ['Before', 'num'], ['After', 'num'], ['Reduction', 'num'], ['Time to fix', 'num'], ['Repair cost', 'num'], ['Loss prevented', 'num']]} empty={!d.repairs.length && 'No finished repairs yet.'}>
          {d.repairs.map(r => <tr key={r.event_id}><td className="min-w-44"><Link className="link" to={`/events/${r.event_id}`}>{r.equipment}, #{r.event_id}</Link></td><td><StatusTag s={r.status} /></td>
            <td className="num">{num(r.rate_before, 2)} kg/h</td><td className="num">{r.rate_after === null ? 'No data' : `${num(r.rate_after, 2)} kg/h`}</td><td className="num">{r.reduction === null ? 'No data' : pct(Math.min(1, r.reduction))}</td>
            <td className="num">{num(r.hours_to_fix, 1)} h</td><td className="num">{money(r.repair_cost)}</td><td className="num">{r.savings === null ? 'Not verified yet' : money(r.savings)}</td></tr>)}
        </Table>
      </Panel>
      <Panel title="Units in detail">
        <Table name="Units in detail" head={['Unit', ['Alerts', 'num'], ['Gas lost', 'num'], ['Low to high', 'num'], ['Repair costs', 'num'], ['Loss prevented', 'num']]}>
          {d.by_equipment.map(e => <tr key={e.code}><td className="min-w-40">{e.name}</td><td className="num">{e.events}</td><td className="num">{money(e.loss)}</td><td className="num">{money(e.loss_min)} to {money(e.loss_max)}</td><td className="num">{money(e.repair_cost)}</td><td className="num">{money(e.savings)}</td></tr>)}
        </Table>
      </Panel>
    </Page>
  )
}
