import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { download, dt, num, pct, send, type MetricSet, type Quality } from '../api'
import { Loading, Page, Panel, Stat, Table, useApp, useData } from '../ui'

interface Result { rows: number; imported: number; duplicates: number; rejected: number; errors: string[]; new_events: number[] }
const METHODS = { rules: 'Threshold rules', isolation_forest: 'Isolation Forest', combined: 'Both (used here)' } as const
const Out = ({ to, children }: { to: string; children: string }) => <a className="link" href={to} target="_blank" rel="noreferrer">{children}</a>

function Metrics({ m, name }: { m: MetricSet; name: string }) {
  const e = m.events
  return (
    <>
      <p className="text-lg">Found <b className="font-semibold">{e.tp} of {m.releases}</b> real leaks and raised <b className="font-semibold">{e.fp}</b> false {e.fp === 1 ? 'alarm' : 'alarms'}.</p>
      <div className="my-5 grid grid-cols-3 gap-4"><Stat label="Precision" value={pct(e.precision)} /><Stat label="Recall" value={pct(e.recall)} /><Stat label="F1" value={pct(e.f1)} /></div>
      <Table name={name} head={['By 5-minute step', ['Precision', 'num'], ['Recall', 'num'], ['F1', 'num']]}>
        {(Object.keys(METHODS) as (keyof typeof METHODS)[]).map(k => <tr key={k}><td>{METHODS[k]}</td><td className="num">{pct(m.methods[k].precision)}</td><td className="num">{pct(m.methods[k].recall)}</td><td className="num">{pct(m.methods[k].f1)}</td></tr>)}
      </Table>
    </>
  )
}

export default function Data() {
  const { role, notify, refresh, switchRole } = useApp()
  const { data: q, error, reload } = useData<Quality>('/api/quality')
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result>()
  const [fail, setFail] = useState('')
  const upload = async (file: File) => {
    setBusy(true); setResult(undefined); setFail('')
    try {
      const f = new FormData(); f.append('file', file)
      setResult(await send<Result>('POST', '/api/readings/upload', f))
      await refresh()
    } catch (e) { setFail((e as Error).message) } finally { setBusy(false); if (input.current) input.current.value = '' }
  }
  return (
    <Page title="Data and accuracy" note="Where the numbers come from and how far you can trust them.">
      <Panel title="Where the data comes from">
        <dl className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
          <div><dt className="font-semibold">Methane and wind readings: real</dt><dd className="mt-1">8 sensors at the METEC test site in Colorado, 9 to 15 May 2022. Gas was released on purpose and measured with a flow meter, so we know the right answers. <Out to="https://github.com/wsdaniels/DLQ">Dataset</Out>, <Out to="https://doi.org/10.1525/elementa.2023.00110">paper</Out>.</dd></div>
          <div><dt className="font-semibold">Satellite map: real</dt><dd className="mt-1">1,332 oil and gas plumes seen by Sentinel-5P in 2021. <Out to="https://zenodo.org/records/8087134">Dataset</Out>, <Out to="https://doi.org/10.5194/acp-23-9071-2023">paper</Out>.</dd></div>
          <div><dt className="font-semibold">Gas price: real, you can change it</dt><dd className="mt-1">$0.30 per m³, based on the average US price in May 2022. <Out to="https://www.eia.gov/dnav/ng/hist/rngwhhdM.htm">EIA Henry Hub</Out>.</dd></div>
          <div><dt className="font-semibold">Repairs: made up for the demo</dt><dd className="mt-1">Repair history, repair costs, hazard levels, unit importance and the 92% methane share are assumptions. Leak rates and losses are estimates.</dd></div>
        </dl>
      </Panel>
      {!q ? <Loading error={error} retry={reload} /> : (
        <>
          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="Accuracy on data it had not seen" note={`Another METEC test, ${q.holdout.period}, ${q.holdout.sensors} sensors. Settings were not changed for it, so trust this result more.`}><Metrics m={q.holdout} name="Accuracy by 5-minute step, unseen data" /></Panel>
            <Panel title="Accuracy on this demo week" note={`${q.week.period}, ${q.week.sensors} sensors. Alert limits were chosen on this week, so the result looks better than it would elsewhere.`}><Metrics m={q.week} name="Accuracy by 5-minute step, demo week" /></Panel>
          </div>
          <Panel title="Right unit, right size?" note={`The system picked the right unit in ${q.week.right_unit} of ${q.week.releases} leaks. The estimated leak rate was within 3 times of the real one in ${q.week.within_factor_3} of ${q.week.releases}. That is why every cost is shown as a range.`}>
            <Table name="Estimates compared with the flow meter" head={['Leak started (UTC)', 'Real unit', 'System says', ['Real kg/h', 'num'], ['Estimated kg/h', 'num']]}>
              {q.week.items.map(m => <tr key={m.start}><td className="whitespace-nowrap">{dt(m.start)}</td><td className="whitespace-nowrap">{m.unit}</td><td className="whitespace-nowrap">{m.found_unit ?? 'Missed'}{m.found_unit && m.found_unit !== m.unit && <span className="ml-2 font-medium text-critical">wrong</span>}</td><td className="num">{m.true_rate.toFixed(2)}</td><td className="num">{m.estimated_rate === null ? 'None' : m.estimated_rate.toFixed(2)}</td></tr>)}
            </Table>
          </Panel>
        </>
      )}
      <Panel title="Upload your own readings" note="A CSV file with readings from this site's sensors, in UTC, up to 20,000 rows. Alerts update right after the upload.">
        <ol className="list-decimal space-y-1 pl-5">
          <li>Download the sample. It holds the next 24 hours of the real recording.</li>
          <li>Upload it as it is, or change the values first.</li>
        </ol>
        <div className="mt-5 flex flex-wrap gap-3">
          <button className="btn btn-plain" onClick={() => download('/api/readings/sample.csv', 'sensor_sample.csv').catch(e => notify(e.message, true))}>Download sample CSV</button>
          {role === 'engineer' ? <button className="btn btn-primary" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Checking the file…' : 'Upload CSV'}</button>
            : <button className="btn btn-plain" onClick={() => switchRole('engineer')}>Switch to engineer to upload</button>}
          <input ref={input} type="file" accept=".csv,text/csv" className="hidden" aria-label="CSV file" onChange={e => e.target.files?.[0] && upload(e.target.files[0])} />
        </div>
        <p className="mt-4 text-muted">Columns: <span className="break-words">time, sensor, methane, wind_speed, wind_direction</span>. Sensors: N, NE, E, SE, S, SW, W, NW. Wind may be left empty.</p>
        {fail && <p role="alert" className="notice mt-4 bg-critical-soft">{fail}</p>}
        {result && (
          <div role="status" className="notice mt-4 bg-good-soft">
            <p>Added {num(result.imported)} of {num(result.rows)} rows. Already present: {num(result.duplicates)}. Rejected: {num(result.rejected)}.</p>
            {result.errors.map(e => <p key={e} className="text-critical">{e}</p>)}
            <p className="mt-1">{result.new_events.length ? <>New alerts: {result.new_events.map(i => <Link key={i} className="link mr-3" to={`/events/${i}`}>#{i}</Link>)}</> : 'No new alerts.'}</p>
          </div>
        )}
      </Panel>
    </Page>
  )
}
