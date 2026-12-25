import { useState, type FormEvent } from 'react'
import { send } from '../api'
import { Field, Page, Panel, useApp } from '../ui'

export default function SettingsPage() {
  const { meta, role, refresh, notify } = useApp()
  const [busy, setBusy] = useState(false)
  const s = meta.settings, locked = role !== 'manager'
  const submit = async (f: FormEvent<HTMLFormElement>) => {
    f.preventDefault()
    const d = new FormData(f.currentTarget), n = (k: string) => Number(d.get(k))
    setBusy(true)
    try {
      await send('PUT', '/api/settings', { price_per_m3: n('price'), methane_fraction: n('fraction') / 100, uncertainty: n('unc') / 100, forecast_days: n('days') })
      await refresh(); notify('Saved, losses and priorities updated')
    } catch (e) { notify((e as Error).message, true) } finally { setBusy(false) }
  }
  const pc = (x: number) => Math.round(x * 1000) / 10
  return (
    <Page title="Calculation settings" note="The price is an assumption. Enter your own and every estimate updates.">
      <Panel className="max-w-2xl">
        <form onSubmit={submit}>
          <fieldset disabled={locked || busy} className="grid gap-4 disabled:opacity-70 sm:grid-cols-2">
            <Field label="Gas price, $ per m³"><input name="price" type="number" required min={0.001} max={100} step="any" className="field" defaultValue={s.price_per_m3} /></Field>
            <Field label="Methane fraction, %"><input name="fraction" type="number" required min={50} max={100} step="any" className="field" defaultValue={pc(s.methane_fraction)} /></Field>
            <Field label="Emission rate uncertainty, ±%" hint="Sets the minimum and maximum loss"><input name="unc" type="number" required min={0} max={90} step="any" className="field" defaultValue={pc(s.uncertainty)} /></Field>
            <Field label="Forecast horizon, days" hint="Used for prevented loss"><input name="days" type="number" required min={1} max={365} step={1} className="field" defaultValue={s.forecast_days} /></Field>
            {!locked && <button className="btn btn-primary sm:w-fit">{busy ? 'Saving…' : 'Save'}</button>}
          </fieldset>
          {locked && <p className="mt-4 text-sm text-muted">Managers can change these settings. Switch the role in the menu.</p>}
        </form>
      </Panel>
    </Page>
  )
}
