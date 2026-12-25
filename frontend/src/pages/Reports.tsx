import { useState } from 'react'
import { download } from '../api'
import { DayField, Loading, Page, Panel, useApp, useData } from '../ui'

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
    <Page title="Reports" note="Download alerts, cost estimates, repairs and before/after results in one file.">
      <Panel title="Choose the days">
        <div className="grid gap-4 sm:grid-cols-2">
          <DayField label="From" any="First day" value={from} onChange={setFrom} error={wrong ? 'The first day is after the last day.' : undefined} />
          <DayField label="To" any="Last day" value={to} onChange={setTo} />
        </div>
        <p className="mt-3 text-muted">An alert is included in full if any part of it falls on these days.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <button className="btn btn-primary" disabled={!!busy || wrong} onClick={() => get('pdf')}>{busy === 'pdf' ? 'Preparing…' : 'Download PDF'}</button>
          <button className="btn btn-plain" disabled={!!busy || wrong} onClick={() => get('xlsx')}>{busy === 'xlsx' ? 'Preparing…' : 'Download Excel'}</button>
        </div>
      </Panel>
      {!data ? <Loading error={error} retry={reload} /> : (
        <Panel title="Report summary">
          <dl>{data.rows.map(r => <div key={r.label} className="flex justify-between gap-4 border-b border-line py-3 last:border-0"><dt>{r.label}</dt><dd className="text-right font-semibold">{r.value}</dd></div>)}</dl>
        </Panel>
      )}
    </Page>
  )
}
