import { cloneElement, createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { date, days, get, money, type Meta, type Priority, type Role } from './api'

export interface Question { title: string; text: string; action: string }
export interface AppCtx {
  meta: Meta; role: Role; refresh: () => Promise<void>; notify: (text: string, bad?: boolean) => void
  ask: (q: Question) => Promise<boolean>
  playNext: () => Promise<void>; playing: boolean; switchRole: (r: Role) => void
}
export const Ctx = createContext<AppCtx>(null!)
export const useApp = () => useContext(Ctx)

export function useData<T>(path: string) {
  const [state, set] = useState<{ path: string; data?: T; error?: string }>({ path })
  const load = useCallback(async () => {
    try { const data = await get<T>(path); set({ path, data }) }
    catch (e) { set({ path, error: (e as Error).message }) }
  }, [path])
  useEffect(() => {
    let live = true
    get<T>(path).then(data => live && set({ path, data }), e => live && set({ path, error: e.message }))
    return () => { live = false }
  }, [path])
  return { data: state.data, error: state.error, reload: load }
}

export function Loading({ error, retry }: { error?: string; retry?: () => void }) {
  if (!error) return <p className="py-16 text-center text-muted" role="status">Loading data…</p>
  return (
    <div className="panel mx-auto mt-10 max-w-md text-center" role="alert">
      <p className="mb-4">{error}</p>
      {retry && <button className="btn btn-plain" onClick={retry}>Try again</button>}
    </div>
  )
}

export function Page({ title, note, actions, children }: { title: string; note?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} | Methane Intelligence` }, [title])
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0"><h1>{title}</h1>{note && <p className="mt-2 max-w-3xl text-lg text-muted">{note}</p>}</div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  )
}

export function Panel({ title, note, children, className = '' }: { title?: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel min-w-0 ${className}`}>
      {title && <h2>{title}</h2>}
      {note && <p className="mt-1 max-w-3xl text-muted">{note}</p>}
      <div className={title ? 'mt-4' : ''}>{children}</div>
    </section>
  )
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-muted">{label}</div>
      <div className="figure mt-1.5 text-3xl">{value}</div>
      {sub && <div className="mt-1.5 text-sm text-muted">{sub}</div>}
    </div>
  )
}

export const PRIORITY_COLOR: Record<Priority, string> = { Critical: '#b3201f', High: '#c2540a', Medium: '#8a6100', Low: '#5b6f76' }
const BARS: Record<Priority, number> = { Critical: 4, High: 3, Medium: 2, Low: 1 }

export function PriorityTag({ p, score }: { p: Priority; score?: number }) {
  return (
    <span className="inline-flex items-center gap-2 font-medium whitespace-nowrap">
      <svg width="20" height="16" aria-hidden="true">
        {[0, 1, 2, 3].map(i => <rect key={i} x={i * 5} y={11 - i * 3} width="4" height={5 + i * 3} rx="1" fill={i < BARS[p] ? PRIORITY_COLOR[p] : '#cbd7d8'} />)}
      </svg>
      {p}{score !== undefined && <span className="font-normal text-muted tabular-nums">{Math.round(score)}<span className="sr-only"> out of 100</span></span>}
    </span>
  )
}

export function StatusTag({ s }: { s: string }) {
  const { meta } = useApp()
  const style = s === 'Verified' ? 'bg-good-soft text-good' : s === 'False Positive' ? 'bg-raised text-ink' : s === 'Detected' ? 'bg-warning-soft text-warning' : 'bg-accent-soft text-accent'
  return <span className={`inline-block rounded-lg px-2.5 py-1 text-sm font-semibold whitespace-nowrap ${style}`}>{s === 'Verified' && <span aria-hidden="true">✓ </span>}{meta.statuses[s]}</span>
}

export function Table({ name, head, children, empty }: { name: string; head: (string | [string, 'num'])[]; children: ReactNode; empty?: string | false }) {
  if (empty) return <p className="py-6 text-center text-muted">{empty}</p>
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6" tabIndex={0} role="region" aria-label={name}>
      <table className="tbl"><caption className="sr-only">{name}</caption><thead><tr>
        {head.map(h => Array.isArray(h) ? <th scope="col" key={h[0]} className="num">{h[0]}</th> : <th scope="col" key={h}>{h}</th>)}
      </tr></thead><tbody>{children}</tbody></table>
    </div>
  )
}

export function Field({ label, children, hint, error }: { label: string; children: ReactElement; hint?: string; error?: string }) {
  const id = useId(), note = hint || error
  const props = { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? `${id}-note` : undefined }
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      {cloneElement(children, props as object)}
      {note && <p id={`${id}-note`} className={`mt-1.5 text-sm ${error ? 'font-medium text-critical' : 'text-muted'}`}>{error ?? hint}</p>}
    </div>
  )
}

/** The browser's own date picker follows the system language, so days are a plain list. */
export function DayField({ label, value, any, onChange, error }: { label: string; value: string; any: string; onChange: (v: string) => void; error?: string }) {
  const { meta } = useApp()
  return (
    <Field label={label} error={error}>
      <select className="field" value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{any}</option>
        {days(meta.model_start, meta.model_now).map(d => <option key={d} value={d}>{date(d)}</option>)}
      </select>
    </Field>
  )
}

export function Dialog({ q, close }: { q: Question; close: (yes: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} aria-labelledby="ask-title" aria-describedby="ask-text" onCancel={e => { e.preventDefault(); close(false) }}
      className="w-[min(30rem,calc(100vw-2rem))] rounded-2xl bg-panel p-6 text-ink">
      <h2 id="ask-title">{q.title}</h2>
      <p id="ask-text" className="mt-2 text-muted">{q.text}</p>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button className="btn btn-plain" onClick={() => close(false)}>Cancel</button>
        <button className="btn btn-primary" onClick={() => close(true)}>{q.action}</button>
      </div>
    </dialog>
  )
}

/** Estimate range: a bar from minimum to maximum with a tick at the base value. */
export function RangeBar({ min, base, max }: { min: number; base: number; max: number }) {
  const w = (x: number) => `${max ? (x / (max * 1.05)) * 100 : 0}%`
  return (
    <div className="mt-5">
      <div className="relative h-3 rounded-full bg-raised" aria-hidden="true">
        <div className="absolute inset-y-0 rounded-full bg-gas/50" style={{ left: w(min), width: w(max - min) }} />
        <div className="absolute -inset-y-1 w-1 -translate-x-1/2 rounded bg-ink" style={{ left: w(base) }} />
      </div>
      <div className="mt-2 flex justify-between gap-3 text-muted"><span>Low <b className="font-semibold text-ink">{money(min)}</b></span><span>High <b className="font-semibold text-ink">{money(max)}</b></span></div>
    </div>
  )
}
