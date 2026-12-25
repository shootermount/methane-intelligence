import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { date, days, dt, money, num, pct, send, SOURCES, type EventDetail } from '../api'
import { PpmChart } from '../charts'
import { Field, Loading, Page, Panel, PriorityTag, RangeBar, Stat, StatusTag, useApp, useData } from '../ui'

const STEPS = ['Detected', 'Under Review', 'Confirmed', 'Repair Scheduled', 'In Progress', 'Repaired', 'Verified']

export default function EventPage() {
  const { id } = useParams()
  return <Detail key={id} id={id!} />
}

function Detail({ id }: { id: string }) {
  const { meta, role, refresh, notify, ask, playNext, playing, switchRole } = useApp()
  const { data: e, error, reload } = useData<EventDetail>(`/api/events/${id}`)
  const series = useData<{ t: string; ppm: number; anomaly: boolean; other: boolean }[]>(`/api/events/${id}/series`)
  const [busy, setBusy] = useState(false)
  const [comment, setComment] = useState('')
  const [editing, setEditing] = useState(false)
  if (!e) return <Loading error={error} retry={reload} />

  const act = async (method: 'POST' | 'PUT', path: string, body: unknown, done: string) => {
    setBusy(true)
    try {
      await send(method, path, body)
      await Promise.all([reload(), series.reload(), refresh()])
      notify(done)
      return true
    } catch (x) { notify((x as Error).message, true); return false } finally { setBusy(false) }
  }
  const setStatus = async (s: string) => {
    if (s === 'Repaired' && !await ask({ title: 'Is the repair finished?', text: `The completion time will be ${dt(meta.model_now)} UTC. After that, new readings will show whether it worked.`, action: 'Yes, finished' })) return
    await act('POST', `/api/events/${id}/status`, { status: s }, `Status changed: ${meta.statuses[s]}`)
  }
  const saveTask = async (body: unknown) => {
    const ok = await act(e.task ? 'PUT' : 'POST', e.task ? `/api/tasks/${e.task.id}` : `/api/events/${id}/task`, body, e.task ? 'Task updated' : 'Repair task created')
    if (ok) setEditing(false)
  }
  const addComment = async (f: FormEvent) => {
    f.preventDefault()
    if (!comment.trim()) return
    if (await act('POST', `/api/events/${id}/comments`, { text: comment }, 'Comment added')) setComment('')
  }
  const engineer = role === 'engineer'
  const canEdit = e.task && !['Repaired', 'Verified', 'False Positive'].includes(e.status)
  const step = STEPS.indexOf(e.status)
  const c = e.comparison, k = e.calc, unit = e.equipment.toLowerCase()
  const go = (s: string, label: string, plain?: boolean) => <button key={s} disabled={busy} onClick={() => setStatus(s)} className={`btn ${plain ? 'btn-plain' : 'btn-primary'}`}>{label}</button>
  const falseAlarm = go('False Positive', 'False alarm', true)

  const next: Record<string, [string, string, ReactNode]> = {
    Detected: ['Look into this alert', `Sensors picked up methane near the ${unit}. Nobody has checked it yet.`, <>{go('Under Review', 'Start review')}{falseAlarm}</>],
    'Under Review': ['Is there a leak?', `Check the ${unit} on site with a gas detector, then record what you found.`, <>{go('Confirmed', 'Yes, leak confirmed')}{falseAlarm}</>],
    Confirmed: ['Plan the repair', 'Say what needs to be done, who will do it and by when.', e.task ? go('Repair Scheduled', 'Schedule repair') : <><TaskForm e={e} busy={busy} save={saveTask} />{falseAlarm}</>],
    'Repair Scheduled': ['Start the repair', e.task ? `${e.task.assigned_to} should finish by ${date(e.task.planned_date)}.` : '', go('In Progress', 'Start repair')],
    'In Progress': ['Finish the repair', 'When the work is done, mark it as finished. The sensors will then check the result.', go('Repaired', 'Repair finished')],
    Repaired: c.can_verify ? ['The repair worked', `New readings show the leak rate is down by ${pct(Math.min(1, c.reduction ?? 0))}. Confirm it to close the event.`, go('Verified', 'Confirm and close')]
      : e.repeat_event_ids.length ? ['The leak came back', 'Gas was detected at this unit again after the repair, so this event cannot be closed as verified.', <Link className="btn btn-primary" to={`/events/${e.repeat_event_ids[0]}`}>Go to the new alert</Link>]
        : meta.hours_left > 0 ? ['Wait for new readings', 'The site needs at least 24 hours of readings after the repair. Move the recording forward to get them.', <button className="btn btn-primary" disabled={playing} onClick={playNext}>{playing ? 'Adding readings…' : 'Show the next readings'}</button>]
          : ['The result is not confirmed', 'The recording has ended and the conditions below are not all met.', null],
    Verified: ['Closed: the repair worked', 'New readings confirmed the result. Nothing else to do here.', <Link className="btn btn-primary" to="/reports">Go to reports</Link>],
    'False Positive': ['Closed as a false alarm', 'No leak was found on site. It is not counted in losses.', go('Under Review', 'Reopen', true)],
  }
  const [title, text, actions] = next[e.status]
  const closed = step < 0 || e.status === 'Verified'

  return (
    <Page title={e.equipment} note={`Alert #${e.id}. Detected ${dt(e.detected_at)} UTC. ${e.active ? 'Gas is still leaking.' : `No gas detected since ${dt(e.ended_at)} UTC.`}`}
      actions={<Link className="btn btn-plain" to="/events">All alerts</Link>}>
      {e.repeat_of_id && <p className="notice bg-warning-soft">Gas appeared here again after the repair in <Link className="link" to={`/events/${e.repeat_of_id}`}>alert #{e.repeat_of_id}</Link>.</p>}

      <section className={`rounded-2xl border-2 bg-panel p-5 sm:p-7 ${closed ? 'border-line' : 'border-accent'}`} aria-labelledby="next">
        <div className="grid gap-7 lg:grid-cols-[1fr_17rem]">
          <div className="min-w-0">
            {!closed && <p className="font-medium text-accent">Next step</p>}
            <h2 id="next" className="!text-2xl">{title}</h2>
            <p className="mt-1.5 max-w-2xl text-lg">{text}</p>
            {engineer || e.status === 'Verified' || (e.status === 'Repaired' && !c.can_verify) ? actions && <div className="mt-5 flex flex-wrap items-start gap-3">{actions}</div>
              : <div className="mt-5"><p className="mb-3 text-muted">Only engineers can change this event.</p><button className="btn btn-plain" onClick={() => switchRole('engineer')}>Switch to engineer</button></div>}
          </div>
          {step < 0 ? <div><StatusTag s={e.status} /></div> : (
            <ol aria-label="Progress">
              {STEPS.map((s, i) => (
                <li key={s} className="relative flex gap-3 pb-2.5 last:pb-0" aria-current={i === step ? 'step' : undefined}>
                  {i < STEPS.length - 1 && <span aria-hidden="true" className={`absolute top-5 left-[9px] h-full w-0.5 ${i < step ? 'bg-accent' : 'bg-line'}`} />}
                  <span aria-hidden="true" className={`relative mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 text-xs font-bold text-white ${i < step || e.status === 'Verified' ? 'border-accent bg-accent' : i === step ? 'border-accent bg-white ring-4 ring-accent-soft' : 'border-[#6d8388] bg-white'}`}>{(i < step || e.status === 'Verified') && '✓'}</span>
                  <span className={i === step ? 'font-semibold' : i < step ? '' : 'text-muted'}>{meta.statuses[s]}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      {c.repaired_at && (
        <Panel title="Did the repair work?" note="Leak rate before and after, estimated from sensor readings and wind">
          <div className="grid gap-7 lg:grid-cols-2">
            <div>
              <div className="flex flex-wrap gap-x-10 gap-y-4">
                <Stat label="Before" value={`${num(c.rate_before, 2)} kg/h`} />
                <Stat label="After" value={c.rate_after === null ? 'No readings yet' : <span className={c.can_verify ? 'text-good' : ''}>{num(c.rate_after, 2)} kg/h</span>} />
              </div>
              {!!c.saved_m3_forecast && !e.repeat_event_ids.length && <p className="mt-5">Gas saved over the next {c.forecast_days} days: about <b className="font-semibold">{num(c.saved_m3_forecast!)} m³</b>, worth <b className="font-semibold">{money(c.savings_forecast)}</b>. This assumes the leak would have continued at the same rate.</p>}
            </div>
            <ul className="space-y-3">
              {c.checks.map(x => <li key={x.key} className="flex gap-3"><span aria-hidden="true" className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-sm font-bold text-white ${x.passed ? 'bg-good' : 'bg-[#5b6f76]'}`}>{x.passed ? '✓' : '–'}</span><span><span className="font-medium">{x.label}</span><span className="sr-only">{x.passed ? ' (met)' : ' (not met yet)'}</span><span className="block text-muted">{x.detail}</span></span></li>)}
            </ul>
          </div>
        </Panel>
      )}

      <Panel title="What the sensors saw">
        {series.data ? <PpmChart data={series.data} repairedAt={c.repaired_at} /> : <Loading error={series.error} retry={series.reload} />}
        <div className="mt-5 grid gap-6 border-t border-line pt-5 lg:grid-cols-2">
          <div><h3>Why this is an alert</h3><p className="mt-1">{e.reason}</p><p className="mt-2 text-muted">Confidence {pct(e.confidence)}. It shows how well the detection methods agree, not the chance of a leak. Source: {SOURCES[e.source].toLowerCase()}.</p></div>
          {e.meter && <div><h3>What really happened</h3><p className="mt-1">{e.meter.unit ? <>The test site released gas from the <b className="font-semibold">{e.meter.unit.toLowerCase()}</b> at <b className="font-semibold">{num(e.meter.rate!, 2)} kg/h</b>. The system estimated {num(e.rate, 2)} kg/h{e.meter.unit === e.equipment ? ' and picked the right unit.' : ` and pointed to the wrong unit (${unit}).`}</> : 'The test site was not releasing gas at this time, so this is a false alarm.'}</p><p className="mt-2 text-muted">A flow meter recorded this. The detector never sees it, and a normal site would not have it.</p></div>}
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="What it costs" note={`If the leak runs for ${k.forecast_days} days without repair`}>
          <p className="figure text-5xl">{money(e.loss_forecast)}</p>
          <RangeBar min={e.loss_forecast / k.uncertainty} base={e.loss_forecast} max={e.loss_forecast * k.uncertainty} />
          <p className="mt-4">Lost during this event: <b className="font-semibold">{money(e.loss)}</b> (from {money(e.loss_min)} to {money(e.loss_max)}).</p>
          <details className="mt-3">
            <summary className="link inline-block py-2">How this is calculated</summary>
            <dl className="mt-2 space-y-2.5">
              {[['Methane mass', `${num(e.rate, 2)} kg/h × ${num(e.duration_h, 1)} h = ${num(k.mass_kg, 1)} kg`],
                ['Gas volume', `${num(k.mass_kg, 1)} kg ÷ (${num(k.density, 3)} × ${num(k.methane_fraction, 2)}) = ${num(k.volume_m3, 1)} m³`],
                ['Cost of this event', `${num(k.volume_m3, 1)} m³ × $${num(k.price_per_m3, 2)} = ${money(e.loss)}`],
                ['Range', `The true leak rate may be ${num(k.uncertainty, 1)} times lower or higher`]].map(([a, b]) => (
                <div key={a}><dt className="text-muted">{a}</dt><dd className="tabular-nums">{b}</dd></div>
              ))}
            </dl>
          </details>
        </Panel>
        <Panel title="How urgent it is" note="Seven factors add up to a score from 0 to 100">
          <p className="flex flex-wrap items-end gap-x-4 gap-y-2"><span className="figure text-5xl">{num(e.priority_score)}</span><span className="text-lg"><PriorityTag p={e.priority} /></span></p>
          <ul className="mt-5 space-y-3">
            {e.factors.map(f => (
              <li key={f.key}>
                <div className="mb-1 flex justify-between gap-3"><span>{f.label} <span className="text-muted">{f.input}</span></span><span className="whitespace-nowrap tabular-nums">{num(f.points, 1)} of {f.max}</span></div>
                <div aria-hidden="true" className="h-2 rounded-full bg-raised" style={{ width: `${f.max * 5}%` }}><div className="h-full rounded-full bg-accent" style={{ width: `${(f.points / f.max) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        </Panel>

        {e.task && <Panel title="Repair task">
          {editing ? <TaskForm e={e} busy={busy} save={saveTask} cancel={() => setEditing(false)} /> : (
            <div className="space-y-4">
              <p>{e.task.description}</p>
              <dl className="grid grid-cols-2 gap-4">
                <div><dt className="text-muted">Who</dt><dd>{e.task.assigned_to}</dd></div>
                <div><dt className="text-muted">Cost</dt><dd>{money(e.task.repair_cost)}</dd></div>
                <div><dt className="text-muted">Due</dt><dd>{date(e.task.planned_date)}{e.task.overdue && <span className="block font-medium text-critical">Overdue</span>}</dd></div>
                <div><dt className="text-muted">Finished</dt><dd>{e.task.completed_date ? dt(e.task.completed_date) : 'Not yet'}</dd></div>
              </dl>
              {engineer && canEdit && <button className="btn btn-plain" onClick={() => setEditing(true)}>Edit task</button>}
            </div>
          )}
        </Panel>}

        <Panel title="History" className={e.task ? '' : 'lg:col-span-2'}>
          <ol className="space-y-3.5">
            {e.history.map(h => (
              <li key={h.id}>
                <span className="font-medium">{h.status ? meta.statuses[h.status] : h.kind === 'comment' ? 'Comment' : 'Task'}</span> <span className="text-muted">{h.actor}, {dt(h.at)}</span>
                {h.text && <span className="block break-words">{h.text}</span>}
              </li>
            ))}
          </ol>
          <form onSubmit={addComment} className="mt-6 flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-end">
            <div className="flex-1"><Field label="Add a comment"><input className="field" maxLength={1000} value={comment} onChange={x => setComment(x.target.value)} /></Field></div>
            <button className="btn btn-plain" disabled={busy || !comment.trim()}>Add</button>
          </form>
        </Panel>
      </div>
    </Page>
  )
}

function TaskForm({ e, busy, save, cancel }: { e: EventDetail; busy: boolean; save: (b: unknown) => void; cancel?: () => void }) {
  const { meta } = useApp()
  const t = e.task
  const [errors, setErrors] = useState<Record<string, string>>({})
  const later = (n: number) => new Date(Date.parse(`${meta.model_now.slice(0, 10)}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
  const due = days(meta.model_now, later(14)), old = t?.planned_date.slice(0, 10)
  if (old && !due.includes(old)) due.unshift(old)
  const submit = (f: FormEvent<HTMLFormElement>) => {
    f.preventDefault()
    const form = f.currentTarget, d = new FormData(form), text = (k: string) => String(d.get(k)).trim(), cost = Number(text('cost'))
    const bad: Record<string, string> = {}
    if (text('what').length < 2) bad.what = 'Describe the work.'
    if (text('who').length < 2) bad.who = 'Enter a name or a team.'
    if (!text('cost') || !(cost >= 0 && cost <= 1e7)) bad.cost = 'Enter an amount from 0 to 10,000,000.'
    setErrors(bad)
    const first = Object.keys(bad)[0]
    if (first) return (form.elements.namedItem(first) as HTMLElement).focus()
    save({ assigned_to: text('who'), description: text('what'), repair_cost: cost, planned_date: text('due') })
  }
  return (
    <form noValidate className="grid w-full max-w-2xl gap-4 sm:grid-cols-2" onSubmit={submit}>
      <div className="sm:col-span-2"><Field label="What needs to be done" error={errors.what}><textarea name="what" maxLength={500} rows={2} className="field" defaultValue={t?.description ?? 'Find the leak, fix it and check that it is tight.'} /></Field></div>
      <div className="sm:col-span-2"><Field label="Who will do it" error={errors.who}><input name="who" maxLength={120} className="field" defaultValue={t?.assigned_to ?? 'Shift mechanic'} /></Field></div>
      <Field label="Repair cost, $" hint={t ? undefined : 'Typical cost for this unit (demo value)'} error={errors.cost}><input name="cost" inputMode="decimal" className="field" defaultValue={t?.repair_cost ?? e.typical_repair_cost} /></Field>
      <Field label="Finish by"><select name="due" className="field" defaultValue={old ?? later(1)}>{due.map(d => <option key={d} value={d}>{date(d)}</option>)}</select></Field>
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <button className="btn btn-primary" disabled={busy}>{t ? 'Save task' : 'Create repair task'}</button>
        {cancel && <button type="button" className="btn btn-plain" onClick={cancel}>Cancel</button>}
      </div>
    </form>
  )
}
