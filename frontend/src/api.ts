export type Role = 'manager' | 'engineer'
export type Priority = 'Critical' | 'High' | 'Medium' | 'Low'

export interface EventRow {
  id: number; equipment_id: number; equipment_code: string; equipment: string
  latitude: number; longitude: number; source: 'recorded' | 'csv'; status: string
  detected_at: string; ended_at: string; active: boolean; reason: string; confidence: number
  peak_ppm: number; rate: number; duration_h: number
  loss: number; loss_min: number; loss_max: number; loss_forecast: number
  priority: Priority; priority_score: number; repeat_of_id: number | null; has_task: boolean
}
export interface Task {
  id: number; event_id: number; equipment: string; assigned_to: string; description: string
  repair_cost: number; planned_date: string; completed_date: string | null; created_at: string
  status: string; priority: Priority; priority_score: number; overdue: boolean
}
export interface Settings { price_per_m3: number; methane_fraction: number; uncertainty: number; forecast_days: number }
export interface Comparison {
  repaired_at: string | null; readings_after: number; span_h: number; rate_before: number; rate_after: number | null; reduction: number | null
  saved_m3_observed: number | null; saved_m3_forecast: number | null
  savings_observed: number | null; savings_forecast: number | null; forecast_days: number
  can_verify: boolean; checks: { key: string; label: string; passed: boolean; detail: string }[]
}
export interface EventDetail extends EventRow {
  meter: { unit: string | null; rate: number | null } | null; typical_repair_cost: number
  calc: Settings & { mass_kg: number; volume_m3: number; density: number }
  factors: { key: string; label: string; max: number; points: number; input: string }[]
  comparison: Comparison; task: Task | null
  allowed: { status: string; label: string; blocked: string | null }[]
  repeat_event_ids: number[]
  history: { id: number; at: string; actor: string; kind: string; status: string | null; text: string }[]
}
export interface Daily { date: string; kg: number; loss: number }
export interface DashboardData {
  events: number; confirmed: number; resolved: number; verified: number; false_positive: number
  open_tasks: number; overdue_tasks: number; loss: number; loss_min: number; loss_max: number
  prevented: number; forecast_days: number; active_rate: number; active_events: number
  active_loss_forecast: number; active_units: string[]; daily: Daily[]; queue: EventRow[]
}
export interface MapData {
  facility: { name: string; latitude: number; longitude: number }
  equipment: { id: number; code: string; name: string; type: string; latitude: number; longitude: number; events: EventRow[] }[]
  sensors: { name: string; latitude: number; longitude: number; height: number }[]
}
export interface AnalyticsData {
  by_equipment: { code: string; name: string; events: number; loss: number; loss_min: number; loss_max: number; hours: number; repair_cost: number; savings: number }[]
  daily: Daily[]; forecast_days: number
  repairs: { event_id: number; equipment: string; status: string; rate_before: number; rate_after: number | null; reduction: number | null; repair_cost: number; savings: number | null; hours_to_fix: number }[]
  totals: { loss: number; repair_done: number; repair_planned: number; savings: number }
}
export interface Prf { precision: number; recall: number; f1: number; tp: number; fp: number; fn: number }
export interface MetricSet { period: string; sensors: number; readings: number; releases: number; events: Prf; methods: Record<'rules' | 'isolation_forest' | 'combined', Prf> }
export interface Quality {
  week: MetricSet & { right_unit: number; within_factor_3: number; median_ratio: number; items: { start: string; unit: string; true_rate: number; found_unit: string | null; estimated_rate: number | null }[] }
  holdout: MetricSet
}
export interface PlumeRow { date: string; lat: number; lon: number; rate: number; uncertainty: number; type: string }
export interface Meta { model_now: string; model_start: string; hours_left: number; sensors: number; facility: string; statuses: Record<string, string>; equipment: { code: string; name: string }[]; settings: Settings }

const store = {
  get token() { return sessionStorage.getItem('mi_token') },
  get role() { return sessionStorage.getItem('mi_role') as Role | null },
}
export const currentRole = () => store.role

export async function login(role: Role) {
  const r = await fetch('/api/auth/demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }) })
  if (!r.ok) throw new Error('The server did not respond. Try again in a minute.')
  const d = await r.json()
  sessionStorage.setItem('mi_token', d.token)
  sessionStorage.setItem('mi_role', d.role)
}
export function logout() { sessionStorage.clear() }

async function call(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  let r: Response
  try {
    r = await fetch(path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${store.token}` } })
  } catch {
    throw new Error('Cannot reach the server. Check your connection and try again.')
  }
  // Tokens expire when the server restarts: sign in again quietly with the same role.
  if (r.status === 401 && retry && store.role) { await login(store.role); return call(path, init, false) }
  if (!r.ok) {
    const d = await r.json().catch(() => null)
    throw new Error(typeof d?.detail === 'string' ? d.detail : r.status === 422 ? 'Check the form fields.' : `Server error (${r.status}).`)
  }
  return r
}
export const get = async <T,>(path: string): Promise<T> => (await call(path)).json()
export const send = async <T,>(method: 'POST' | 'PUT', path: string, body?: unknown): Promise<T> =>
  (await call(path, body instanceof FormData ? { method, body }
    : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })).json()

export async function download(path: string, name: string) {
  const url = URL.createObjectURL(await (await call(path)).blob())
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

const nf = (d: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: d })
export const num = (x: number, d = 0) => nf(d).format(x)
export const money = (x: number | null) => (x === null ? 'no data' : `$${Math.abs(x) < 10 && x ? x.toFixed(2) : num(x)}`)
export const pct = (x: number, d = 0) => `${num(x * 100, d)}%`
// Timestamps arrive as naive UTC and are shown as is.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const day = (s: string) => `${Number(s.slice(8, 10))} ${MONTHS[Number(s.slice(5, 7)) - 1]}`
export const date = (s: string) => `${day(s)} ${s.slice(0, 4)}`
export const dt = (s: string) => `${date(s)}, ${s.slice(11, 16)}`
export const SOURCES = { recorded: 'Site sensors', csv: 'CSV upload' }
export const PRIORITIES: Record<Priority, string> = { Critical: 'Critical', High: 'High', Medium: 'Medium', Low: 'Low' }
/** Days covered by the recording up to demo time, for day pickers. */
export function days(from: string, to: string): string[] {
  const list: string[] = []
  for (let t = Date.parse(`${from.slice(0, 10)}T00:00:00Z`); t <= Date.parse(`${to.slice(0, 10)}T00:00:00Z`); t += 86400000) list.push(new Date(t).toISOString().slice(0, 10))
  return list
}
