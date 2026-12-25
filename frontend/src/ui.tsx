import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { get, money, PRIORITIES, type Meta, type Priority, type Role } from './api'

export interface AppCtx { meta: Meta; role: Role; refresh: () => Promise<void>; notify: (text: string, bad?: boolean) => void }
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
  return { data: state.data, error: state.error, stale: state.path !== path, reload: load }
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
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0"><h1>{title}</h1>{note && <p className="mt-3 max-w-2xl text-muted">{note}</p>}</div>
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
      {note && <p className="mt-1 text-sm text-muted">{note}</p>}
      <div className={title ? 'mt-4' : ''}>{children}</div>
    </section>
  )
}

export function Stat({ label, value, sub, big }: { label: string; value: ReactNode; sub?: ReactNode; big?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-sm text-muted">{label}</div>
      <div className={`figure mt-1.5 ${big ? 'text-6xl' : 'text-4xl'}`}>{value}</div>
      {sub && <div className="mt-1 text-sm text-muted">{sub}</div>}
    </div>
  )
}

export const PRIORITY_COLOR: Record<Priority, string> = { Critical: '#ff5a4e', High: '#ff9a4d', Medium: '#f5c84b', Low: '#a3bcc1' }
const BARS: Record<Priority, number> = { Critical: 4, High: 3, Medium: 2, Low: 1 }

export function PriorityTag({ p, score }: { p: Priority; score?: number }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <svg width="16" height="14" aria-hidden="true">
        {[0, 1, 2, 3].map(i => <rect key={i} x={i * 4} y={10 - i * 3} width="3" height={4 + i * 3} rx="0.5" fill={i < BARS[p] ? PRIORITY_COLOR[p] : '#28474f'} />)}
      </svg>
      {PRIORITIES[p]}{score !== undefined && <span className="text-muted tabular-nums">{Math.round(score)}</span>}
    </span>
  )
}

export function StatusTag({ s }: { s: string }) {
  const { meta } = useApp()
  const style = s === 'Verified' ? 'bg-good/15 text-good' : s === 'False Positive' ? 'bg-raised text-muted' : s === 'Detected' ? 'bg-warning/15 text-warning' : 'bg-accent/15 text-accent'
  return <span className={`inline-block rounded-full px-2.5 py-1 font-medium text-xs whitespace-nowrap ${style}`}>{s === 'Verified' && '✓ '}{meta.statuses[s]}</span>
}

export function Table({ head, children, empty }: { head: (string | [string, 'num'])[]; children: ReactNode; empty?: string | false }) {
  if (empty) return <p className="py-6 text-center text-muted">{empty}</p>
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6" tabIndex={0} role="region" aria-label="Table">
      <table className="tbl"><thead><tr>
        {head.map(h => Array.isArray(h) ? <th key={h[0]} className="num">{h[0]}</th> : <th key={h}>{h}</th>)}
      </tr></thead><tbody>{children}</tbody></table>
    </div>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="block"><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}</label>
}

/** Estimate range: a bar from minimum to maximum with a tick at the base value. */
export function RangeBar({ min, base, max }: { min: number; base: number; max: number }) {
  const w = (x: number) => `${max ? (x / (max * 1.08)) * 100 : 0}%`
  return (
    <div className="mt-5">
      <div className="relative h-3 rounded-full bg-raised">
        <div className="absolute inset-y-0 rounded-full bg-gas/55" style={{ left: w(min), width: w(max - min) }} />
        <div className="absolute -inset-y-1 w-1 -translate-x-1/2 rounded bg-ink" style={{ left: w(base) }} />
      </div>
      <div className="mt-2.5 flex justify-between text-sm"><span className="text-muted">Minimum <b className="font-semibold text-ink">{money(min)}</b></span><span className="text-muted">Maximum <b className="font-semibold text-ink">{money(max)}</b></span></div>
    </div>
  )
}
