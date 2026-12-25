import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { download, num, pct, send, type MetricSet, type Quality } from '../api'
import { Loading, Page, Panel, Stat, Table, useApp, useData } from '../ui'

interface Result { rows: number; imported: number; duplicates: number; rejected: number; errors: string[]; new_events: number[] }
const METHODS = { rules: 'Threshold rules', isolation_forest: 'Isolation Forest', combined: 'Combined (in use)' } as const

function Metrics({ m }: { m: MetricSet }) {
  return (
    <>
      <div className="mb-5 grid grid-cols-3 gap-4">
        <Stat label="Precision" value={pct(m.events.precision)} /><Stat label="Recall" value={pct(m.events.recall)} /><Stat label="F1" value={pct(m.events.f1)} />
      </div>
      <p className="mb-5 text-sm text-muted">By event: {m.events.tp} correct, {m.events.fp} false, {m.events.fn} missed.</p>
      <Table head={['By individual reading', ['Precision', 'num'], ['Recall', 'num'], ['F1', 'num'], ['False', 'num']]}>
        {(Object.keys(METHODS) as (keyof typeof METHODS)[]).map(k => <tr key={k}><td>{METHODS[k]}</td><td className="num">{pct(m.methods[k].precision, 1)}</td><td className="num">{pct(m.methods[k].recall, 1)}</td><td className="num">{pct(m.methods[k].f1, 1)}</td><td className="num">{m.methods[k].fp}</td></tr>)}
      </Table>
    </>
  )
}

export default function Data() {
  const { role, notify, refresh } = useApp()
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
      await Promise.all([refresh(), reload()])
    } catch (e) { setFail((e as Error).message) } finally { setBusy(false); if (input.current) input.current.value = '' }
  }
  return (
    <Page title="Data and model">
      <Panel title="Upload sensor readings" note="UTF-8 CSV, timestamps in UTC, up to 20,000 rows. The detector updates events after each upload.">
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-plain" onClick={() => download('/api/readings/sample.csv', 'sensor_sample.csv').catch(e => notify(e.message, true))}>Download sample CSV</button>
          {role === 'engineer' && <button className="btn btn-primary" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Processing…' : 'Choose file'}</button>}
          <input ref={input} type="file" accept=".csv,text/csv" className="hidden" aria-label="CSV file" onChange={e => e.target.files?.[0] && upload(e.target.files[0])} />
        </div>
        <p className="mt-3 text-sm text-muted">{role === 'engineer' ? 'The sample has 24 hours of readings from separator S-2 with a new leak.' : 'Engineers can upload readings.'} Columns: <span className="break-words">equipment_id, recorded_at, methane_concentration, pressure, temperature, gas_flow</span>. Units: K-1, S-2, T-3, R-4, F-5.</p>
        {fail && <p role="alert" className="mt-4 text-serious">{fail}</p>}
        {result && (
          <div role="status" className="mt-4 border-t border-line pt-4">
            <p>Imported {result.imported} of {result.rows}. Duplicates: {result.duplicates}, rejected: {result.rejected}.</p>
            {result.errors.map(e => <p key={e} className="text-sm text-serious">{e}</p>)}
            <p className="mt-2">{result.new_events.length ? <>New events: {result.new_events.map(i => <Link key={i} className="link mr-3" to={`/events/${i}`}>#{i}</Link>)}</> : 'No new events detected.'}</p>
          </div>
        )}
      </Panel>
      {!q ? <Loading error={error} retry={reload} /> : (
        <>
          <div className="grid gap-6 2xl:grid-cols-2">
            <Panel title="Quality on separate data" note={`${q.holdout.datasets} synthetic months with random leaks, ${num(q.holdout.readings)} readings. Computed in advance.`}><Metrics m={q.holdout} /></Panel>
            <Panel title="Quality on current demo data" note={`${num(q.demo.readings)} labelled readings. CSV uploads are excluded because they have no labels.`}><Metrics m={q.demo} /></Panel>
          </div>
          <p className="text-muted">These figures apply to synthetic data only. Quality must be measured again on a real site.</p>
          <Panel title="Accuracy of gas mass estimates" note={q.mean_abs_error === null ? undefined : `Mean error against the simulator ground truth: ${pct(q.mean_abs_error, 1)}. Real error will be higher, since sensor calibration is known here.`}>
            <Table head={['Event', ['Truth, kg', 'num'], ['Estimate, kg', 'num'], ['Error', 'num']]}>
              {q.mass_errors.map(m => <tr key={m.event_id}><td><Link className="link" to={`/events/${m.event_id}`}>#{m.event_id}, {m.equipment}</Link></td><td className="num">{num(m.true_kg)}</td><td className="num">{num(m.estimated_kg)}</td><td className="num">{m.error > 0 ? '+' : ''}{pct(m.error, 1)}</td></tr>)}
            </Table>
          </Panel>
        </>
      )}
    </Page>
  )
}
