import { useState, type FormEvent } from 'react'
import { send } from '../api'
import { Field, Page, Panel, useApp } from '../ui'

const FIELDS = [
  { name: 'price', label: 'Gas price, $ per m³', min: 0.001, max: 100, hint: '0.30 is the average US price in May 2022.' },
  { name: 'fraction', label: 'Methane share in the gas, %', min: 50, max: 100, hint: 'Natural gas is usually 85 to 95% methane.' },
  { name: 'unc', label: 'How far the leak rate may be off, times', min: 1, max: 10, hint: '3 means the real rate may be 3 times lower or higher. It sets the low and high cost.' },
  { name: 'days', label: 'Forecast length, days', min: 1, max: 365, hint: 'Used for future losses and savings.' },
]

export default function SettingsPage() {
  const { meta, role, refresh, notify, switchRole } = useApp()
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const s = meta.settings, locked = role !== 'manager'
  const values: Record<string, number> = { price: s.price_per_m3, fraction: Math.round(s.methane_fraction * 1000) / 10, unc: s.uncertainty, days: s.forecast_days }
  const submit = async (f: FormEvent<HTMLFormElement>) => {
    f.preventDefault()
    const form = f.currentTarget, d = new FormData(form), n = (k: string) => Number(String(d.get(k)).trim().replace(',', '.') || NaN)
    const bad = Object.fromEntries(FIELDS.filter(x => !(n(x.name) >= x.min && n(x.name) <= x.max) || (x.name === 'days' && !Number.isInteger(n('days'))))
      .map(x => [x.name, `Enter a ${x.name === 'days' ? 'whole ' : ''}number from ${x.min} to ${x.max}.`]))
    setErrors(bad)
    const first = Object.keys(bad)[0]
    if (first) return (form.elements.namedItem(first) as HTMLElement).focus()
    setBusy(true)
    try {
      await send('PUT', '/api/settings', { price_per_m3: n('price'), methane_fraction: n('fraction') / 100, uncertainty: n('unc'), forecast_days: n('days') })
      await refresh(); notify('Saved. Costs and priorities are updated.')
    } catch (e) { notify((e as Error).message, true) } finally { setBusy(false) }
  }
  return (
    <Page title="Settings" note="Use your own numbers. Every cost and priority updates right away.">
      <Panel className="max-w-3xl">
        {locked && <div className="notice mb-6 flex flex-wrap items-center justify-between gap-3 bg-accent-soft"><p>Only managers can change these settings.</p><button className="btn btn-plain" onClick={() => switchRole('manager')}>Switch to manager</button></div>}
        <form noValidate onSubmit={submit}>
          <fieldset disabled={locked || busy} className="grid gap-6 sm:grid-cols-2">
            <legend className="sr-only">Calculation settings</legend>
            {FIELDS.map(x => <Field key={x.name} label={x.label} hint={x.hint} error={errors[x.name]}><input name={x.name} inputMode="decimal" className="field disabled:bg-raised" defaultValue={values[x.name]} /></Field>)}
            {!locked && <button className="btn btn-primary sm:col-span-2 sm:w-fit">{busy ? 'Saving…' : 'Save'}</button>}
          </fieldset>
        </form>
      </Panel>
    </Page>
  )
}
