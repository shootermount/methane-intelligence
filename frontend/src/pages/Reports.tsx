import { useState } from 'react'
import { download } from '../api'
import { Field, Loading, Page, Panel, useApp, useData } from '../ui'

export default function Reports() {
  const { notify } = useApp()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState('')
  const q = new URLSearchParams({ ...(from && { date_from: from }), ...(to && { date_to: to }) }).toString()
  const { data, error, reload } = useData<{ rows: { label: string; value: string }[]; events: number }>(`/api/reports/summary?${q}`)
  const get = async (kind: 'pdf' | 'xlsx') => {
    setBusy(kind)
    try { await download(`/api/reports/${kind}?${q}`, `methane_report.${kind}`); notify('Report downloaded') }
    catch (e) { notify((e as Error).message, true) } finally { setBusy('') }
  }
  const wrong = !!from && !!to && from > to
  return (
    <Page title="Reports" note="Includes events, analysis results, loss estimates, repair work and before/after comparison.">
      <Panel>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
          <Field label="From"><input type="date" className="field" value={from} onChange={e => setFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" className="field" value={to} onChange={e => setTo(e.target.value)} /></Field>
          <button className="btn btn-primary" disabled={!!busy || wrong} onClick={() => get('pdf')}>{busy === 'pdf' ? 'Preparing…' : 'Download PDF'}</button>
          <button className="btn btn-plain" disabled={!!busy || wrong} onClick={() => get('xlsx')}>{busy === 'xlsx' ? 'Preparing…' : 'Download Excel'}</button>
        </div>
        <p className={`mt-3 text-sm ${wrong ? 'text-serious' : 'text-muted'}`}>{wrong ? 'The start date is after the end date.' : 'Without dates the report covers all data. Each event counts in full even if it started earlier.'}</p>
      </Panel>
      {!data ? <Loading error={error} retry={reload} /> : (
        <Panel title="What the summary includes">
          <dl>{data.rows.map(r => <div key={r.label} className="flex justify-between gap-4 border-b border-line/60 py-2.5 last:border-0"><dt className="text-muted">{r.label}</dt><dd className="text-right font-medium">{r.value}</dd></div>)}</dl>
        </Panel>
      )}
    </Page>
  )
}
