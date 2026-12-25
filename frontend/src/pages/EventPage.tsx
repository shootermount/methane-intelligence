import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { date, dt, money, num, pct, send, SOURCES, type EventDetail } from '../api'
import { PpmChart } from '../charts'
import { Field, Loading, Page, Panel, PriorityTag, RangeBar, Stat, StatusTag, useApp, useData } from '../ui'

const STEPS = ['Detected', 'Under Review', 'Confirmed', 'Repair Scheduled', 'In Progress', 'Repaired', 'Verified']
const ACTIONS: Record<string, string> = {
  'Under Review': 'Start review', Confirmed: 'Confirm leak', 'Repair Scheduled': 'Schedule repair',
  'In Progress': 'Start repair', Repaired: 'Complete repair', Verified: 'Verify result', 'False Positive': 'False positive',
}

export default function EventPage() {
  const { id } = useParams()
  return <Detail key={id} id={id!} />
}

function Detail({ id }: { id: string }) {
  const { meta, role, refresh, notify } = useApp()
  const { data: e, error, reload } = useData<EventDetail>(`/api/events/${id}`)
  const series = useData<{ t: string; ppm: number; anomaly: boolean }[]>(`/api/events/${id}/series`)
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
    if (s === 'Repaired' && !confirm('Complete the repair? The completion date will be set to the current demo time.')) return
    if (await act('POST', `/api/events/${id}/status`, { status: s, comment }, `New status: ${meta.statuses[s]}`)) setComment('')
  }
  const addComment = async (f: FormEvent) => {
    f.preventDefault()
    if (await act('POST', `/api/events/${id}/comments`, { text: comment }, 'Comment added')) setComment('')
  }
  const engineer = role === 'engineer'
  const canTask = !e.task && ['Detected', 'Under Review', 'Confirmed'].includes(e.status)
  const canEdit = e.task && !['Repaired', 'Verified', 'False Positive'].includes(e.status)
  const step = STEPS.indexOf(e.status)
  const c = e.comparison, k = e.calc

  return (
    <Page title={e.equipment} note={`Event #${e.id}, detected ${dt(e.detected_at)} UTC. Source: ${SOURCES[e.source].toLowerCase()}. ${e.active ? 'The leak is ongoing.' : 'The anomaly has ended.'}`}
      actions={<Link className="btn btn-plain" to="/events">All events</Link>}>
      {e.repeat_of_id && <p className="rounded-2xl bg-serious/15 px-5 py-4">This anomaly appeared after the repair of <Link className="link" to={`/events/${e.repeat_of_id}`}>event #{e.repeat_of_id}</Link>.</p>}
      {e.repeat_event_ids.length > 0 && <p className="rounded-2xl bg-serious/15 px-5 py-4">The anomaly came back after the repair: <Link className="link" to={`/events/${e.repeat_event_ids[0]}`}>event #{e.repeat_event_ids[0]}</Link>. Work continues there.</p>}

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_24rem]">
        <aside className="grid min-w-0 gap-6 md:grid-cols-2 xl:order-2 xl:grid-cols-1">
          <Panel title="Progress">
            {step < 0 ? <StatusTag s={e.status} /> : (
              <ol>
                {STEPS.map((s, i) => (
                  <li key={s} className="relative flex gap-3 pb-3.5 last:pb-0" aria-current={i === step ? 'step' : undefined}>
                    {i < STEPS.length - 1 && <span className={`absolute top-4 left-[7px] h-full w-0.5 ${i < step ? 'bg-accent' : 'bg-line'}`} />}
                    <span className={`relative mt-1 size-4 shrink-0 rounded-full border-2 ${i < step ? 'border-accent bg-accent' : i === step ? 'border-accent bg-bg ring-4 ring-accent/20' : 'border-line bg-panel'}`} />
                    <span className={i === step ? 'font-semibold' : i < step ? '' : 'text-muted'}>{meta.statuses[s]}</span>
                  </li>
                ))}
              </ol>
            )}
            <div className="mt-6 space-y-2">
              {engineer ? <>
                {e.allowed.map(a => (
                  <button key={a.status} disabled={busy || !!a.blocked} onClick={() => setStatus(a.status)} className={`btn w-full ${a.status === 'False Positive' ? 'btn-plain' : 'btn-primary'}`}>
                    {e.status === 'False Positive' ? 'Return to review' : ACTIONS[a.status]}
                  </button>
                ))}
                {e.allowed.filter(a => a.blocked).map(a => <p key={a.status} className="text-sm text-muted">{a.blocked}.</p>)}
                {e.status === 'Verified' && <><p className="text-sm text-good">Event closed, the result is confirmed by readings.</p><Link className="btn btn-primary w-full" to="/reports">Go to report</Link></>}
              </> : <p className="text-sm text-muted">Engineers change statuses and tasks. Switch the role in the menu.</p>}
            </div>
          </Panel>

          {c.repaired_at && (
            <Panel title="Before and after repair">
              <div className="flex items-end justify-between gap-3">
                <Stat label="Before, ppm" value={num(c.ppm_before, 1)} />
                <span className="pb-1 text-2xl text-muted" aria-hidden="true">→</span>
                <Stat label="After, ppm" value={c.ppm_after === null ? 'none' : <span className={c.can_verify ? 'text-good' : 'text-serious'}>{num(c.ppm_after, 1)}</span>} />
              </div>
              <ul className="mt-5 space-y-2.5 text-sm">
                {c.checks.map(x => <li key={x.key} className="flex gap-2.5"><span aria-hidden="true" className={x.passed ? 'text-good' : 'text-serious'}>{x.passed ? '✓' : '✕'}</span><span>{x.label}<span className="block text-muted">{x.detail}</span><span className="sr-only">{x.passed ? ' (met)' : ' (not met)'}</span></span></li>)}
              </ul>
              {c.saved_m3_observed !== null && <div className="mt-5 border-t border-line pt-4 text-sm">
                <p>Saved over {num(c.span_h)} h: {num(c.saved_m3_observed)} m³, {money(c.savings_observed)}</p>
                <p className="mt-1">{c.forecast_days}-day forecast: {num(c.saved_m3_forecast!)} m³, {money(c.savings_forecast)}</p>
                <p className="mt-2 text-muted">The forecast assumes the leak would have continued at the same rate without the repair.</p>
              </div>}
              {engineer && e.status === 'Repaired' && c.span_h < 168 && !e.repeat_event_ids.length && (
                <div className="mt-5 border-t border-line pt-4">
                  <p className="mb-3 text-sm text-muted">Add 48 hours of synthetic readings and choose the repair outcome.</p>
                  <div className="space-y-2">
                    <button className="btn btn-primary w-full" disabled={busy} onClick={() => act('POST', `/api/events/${id}/simulate`, { outcome: 'success' }, 'Added 48 h of readings: repair succeeded')}>Repair succeeded</button>
                    <button className="btn btn-plain w-full" disabled={busy} onClick={() => act('POST', `/api/events/${id}/simulate`, { outcome: 'failure' }, 'Added 48 h of readings: leak remains')}>Leak remains</button>
                  </div>
                </div>
              )}
            </Panel>
          )}

          <Panel title="Repair task">
            {e.task && !editing && (
              <div className="space-y-4">
                <p>{e.task.description}</p>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="text-muted">Assignee</dt><dd>{e.task.assigned_to}</dd></div>
                  <div><dt className="text-muted">Estimate</dt><dd>{money(e.task.repair_cost)}</dd></div>
                  <div><dt className="text-muted">Due</dt><dd>{date(e.task.planned_date)}{e.task.overdue && <span className="block text-serious">overdue</span>}</dd></div>
                  <div><dt className="text-muted">Completed</dt><dd>{e.task.completed_date ? dt(e.task.completed_date) : 'not yet'}</dd></div>
                </dl>
                {engineer && canEdit && <button className="btn btn-plain" onClick={() => setEditing(true)}>Edit task</button>}
              </div>
            )}
            {engineer && (canTask || editing) && (
              <TaskForm e={e} busy={busy} now={meta.model_now} cancel={editing ? () => setEditing(false) : undefined}
                save={async body => {
                  const ok = await act(e.task ? 'PUT' : 'POST', e.task ? `/api/tasks/${e.task.id}` : `/api/events/${id}/task`, body, e.task ? 'Task updated' : 'Task created')
                  if (ok) setEditing(false)
                }} />
            )}
            {!e.task && !(engineer && canTask) && <p className="text-muted">This event has no task.</p>}
          </Panel>
        </aside>

        <div className="min-w-0 space-y-6">
          <Panel title="Why it was flagged">
            <p className="mb-5 max-w-3xl">{e.reason}</p>
            {series.data ? <PpmChart data={series.data} baseline={e.baseline_ppm} repairedAt={c.repaired_at} /> : <Loading error={series.error} retry={series.reload} />}
            <p className="mt-1 text-sm text-muted">Confidence {pct(e.confidence)}: how well the rules and Isolation Forest agree. It is not the probability of a leak.</p>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="What it costs" note="A scenario estimate, not an actual loss">
              <div className="figure text-7xl">{money(e.loss)}</div>
              <RangeBar min={e.loss_min} base={e.loss} max={e.loss_max} />
              <dl className="mt-6 space-y-2.5 border-t border-line pt-5 text-sm">
                {[['Emission rate', `(${num(e.mean_ppm, 1)} − ${num(e.baseline_ppm, 1)}) ppm × ${num(e.kg_h_per_ppm, 2)} = ${num(e.rate, 1)} kg/h`],
                  ['Methane mass', `${num(e.rate, 1)} kg/h × ${num(e.duration_h, 1)} h = ${num(k.mass_kg)} kg`],
                  ['Gas volume', `${num(k.mass_kg)} / (${num(k.density, 3)} × ${num(k.methane_fraction, 2)}) = ${num(k.volume_m3)} m³`],
                  ['Cost', `${num(k.volume_m3)} m³ × $${num(k.price_per_m3, 2)} = ${money(e.loss)}`],
                  ['Range', `emission rate uncertainty ±${pct(k.uncertainty)}`]].map(([a, b]) => (
                  <div key={a}><dt className="text-muted">{a}</dt><dd className="tabular-nums">{b}</dd></div>
                ))}
              </dl>
            </Panel>
            <Panel title="How urgent it is" note="Points contributed by each factor">
              <div className="flex flex-wrap items-end gap-x-4 gap-y-2"><span className="figure text-7xl">{num(e.priority_score)}</span><span className="pb-1.5"><span className="block text-sm text-muted">out of 100</span><PriorityTag p={e.priority} /></span></div>
              <ul className="mt-6 space-y-3.5">
                {e.factors.map(f => (
                  <li key={f.key}>
                    <div className="mb-1.5 flex justify-between gap-3 text-sm"><span>{f.label} <span className="text-muted">{f.input}</span></span><span className="whitespace-nowrap tabular-nums">{num(f.points, 1)} / {f.max}</span></div>
                    <div className="h-1.5 rounded-full bg-raised" style={{ width: `${f.max * 5}%` }}><div className="h-full rounded-full bg-accent" style={{ width: `${(f.points / f.max) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>

          <Panel title="History">
            <form onSubmit={addComment} className="mb-6 flex flex-col gap-2 sm:flex-row">
              <input className="field" aria-label="Comment" placeholder="Comment" maxLength={1000} value={comment} onChange={x => setComment(x.target.value)} />
              <button className="btn btn-plain" disabled={busy || !comment.trim()}>Add</button>
            </form>
            <ol className="space-y-3.5 text-sm">
              {e.history.map(h => (
                <li key={h.id} className="grid gap-x-4 sm:grid-cols-[9rem_1fr]">
                  <span className="text-muted tabular-nums">{dt(h.at)}</span>
                  <span className="min-w-0"><span className="font-medium">{h.actor}</span>{h.status && <>: {meta.statuses[h.status].toLowerCase()}</>}{h.text && <span className="block break-words text-muted">{h.text}</span>}</span>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>
    </Page>
  )
}

function TaskForm({ e, busy, now, save, cancel }: { e: EventDetail; busy: boolean; now: string; save: (b: unknown) => void; cancel?: () => void }) {
  const t = e.task
  const due = new Date(Date.parse(`${now.slice(0, 10)}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={f => {
      f.preventDefault()
      const d = new FormData(f.currentTarget)
      save({ assigned_to: d.get('who'), description: d.get('what'), repair_cost: Number(d.get('cost')), planned_date: d.get('due') })
    }}>
      <div className="sm:col-span-2"><Field label="What to do"><textarea name="what" required minLength={2} maxLength={500} rows={2} className="field" defaultValue={t?.description ?? 'Locate the leak, fix it and check for tightness.'} /></Field></div>
      <div className="sm:col-span-2"><Field label="Assignee"><input name="who" required minLength={2} maxLength={120} className="field" defaultValue={t?.assigned_to ?? 'Shift mechanic'} /></Field></div>
      <Field label="Estimate, $" hint={t ? undefined : 'Typical cost for this unit'}><input name="cost" type="number" required min={0} max={10000000} step="any" className="field" defaultValue={t?.repair_cost ?? e.typical_repair_cost} /></Field>
      <Field label="Due"><input name="due" type="date" required min={t ? undefined : now.slice(0, 10)} className="field" defaultValue={t?.planned_date.slice(0, 10) ?? due} /></Field>
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn btn-primary" disabled={busy}>{t ? 'Save' : 'Create task'}</button>
        {cancel && <button type="button" className="btn btn-plain" onClick={cancel}>Cancel</button>}
      </div>
    </form>
  )
}
