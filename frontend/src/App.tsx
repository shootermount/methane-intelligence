import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { currentRole, dt, get, login, logout, send, type Meta, type Role } from './api'
import { Scene } from './Scene'
import { Ctx, Loading } from './ui'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const MapPage = lazy(() => import('./pages/MapPage'))
const Events = lazy(() => import('./pages/Events'))
const EventPage = lazy(() => import('./pages/EventPage'))
const Analytics = lazy(() => import('./pages/Analytics'))
const Maintenance = lazy(() => import('./pages/Maintenance'))
const Reports = lazy(() => import('./pages/Reports'))
const Data = lazy(() => import('./pages/Data'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))

const NAV: [string, string, string][] = [
  ['/', 'Overview', 'M3 11 12 4l9 7M6 9v11h12V9'],
  ['/map', 'Map', 'M12 21s7-6.5 7-11.5A7 7 0 0 0 5 9.500C5 14.500 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z'],
  ['/events', 'Events', 'M3 16h4l3-10 4 14 3-8h4'],
  ['/maintenance', 'Repairs', 'm14 7 3-3a5 5 0 0 1-6 7l-6 6a2 2 0 0 0 3 3l6-6a5 5 0 0 0 7-6l-3 3-3-1z'],
  ['/analytics', 'Analytics', 'M4 20h16M7 16v-5M12 16V5M17 16V9'],
  ['/reports', 'Reports', 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5'],
  ['/data', 'Data and model', 'M5 6c0-3 14-3 14 0v12c0 3-14 3-14 0zM5 6c0 3 14 3 14 0M5 12c0 3 14 3 14 0'],
  ['/settings', 'Settings', 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4'],
]
const Icon = ({ d }: { d: string }) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d={d} /></svg>

const Logo = () => (
  <span className="flex items-center gap-2.5 font-display text-2xl leading-none font-bold whitespace-nowrap">
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><circle cx="9" cy="17" r="7" fill="#e8702a" /><circle cx="16" cy="11" r="5" fill="#ff9a4d" opacity=".85" /><circle cx="21.500" cy="5.500" r="3" fill="#ffd98a" opacity=".8" /></svg>
    Methane Intelligence
  </span>
)

function Login({ enter }: { enter: (r: Role) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const go = async (r: Role) => {
    setBusy(true); setError('')
    try { await enter(r) } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  return (
    <main className="flex min-h-dvh flex-col overflow-hidden">
      <div className="mx-auto w-full max-w-6xl px-5 pt-7 sm:px-8"><Logo /></div>
      <div className="mx-auto w-full max-w-6xl px-5 pt-12 sm:px-8 sm:pt-16">
        <h1 className="max-w-4xl text-6xl sm:text-8xl">Methane is invisible. Its cost is not.</h1>
        <p className="mt-6 max-w-xl text-lg text-muted">Find leaks from sensor data, estimate what they cost, decide what to fix first, and check every repair against new readings.</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <button className="btn btn-primary min-h-13 px-8 text-base" disabled={busy} onClick={() => go('engineer')}>{busy ? 'Signing in…' : 'Enter the demo'}</button>
          <button className="btn btn-plain min-h-13 px-8 text-base" disabled={busy} onClick={() => go('manager')}>Enter as manager</button>
        </div>
        {error && <p role="alert" className="mt-4 text-serious">{error}</p>}
        <p className="mt-5 max-w-xl text-sm text-muted">No sign-up. The site is fictional, the readings are synthetic, and all amounts are estimates.</p>
      </div>
      <div className="relative mt-auto">
        <div className="absolute inset-x-0 bottom-0 h-[16.667%] bg-[#0f252c]" />
        <div className="relative mx-auto max-w-6xl"><Scene /></div>
      </div>
    </main>
  )
}

export default function App() {
  const [role, setRole] = useState<Role | null>(currentRole())
  const [meta, setMeta] = useState<Meta>()
  const [error, setError] = useState('')
  const [toast, setToast] = useState<{ text: string; bad?: boolean }>()
  const [version, setVersion] = useState(0)
  const [more, setMore] = useState(false)
  const timer = useRef(0)
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const refresh = useCallback(async () => {
    try { setMeta(await get<Meta>('/api/meta')); setError('') } catch (e) { setError((e as Error).message) }
  }, [])
  const notify = useCallback((text: string, bad?: boolean) => {
    setToast({ text, bad })
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(undefined), 5000)
  }, [])
  useEffect(() => { if (role) void refresh() }, [role, refresh])
  useEffect(() => { window.scrollTo(0, 0); setMore(false) }, [pathname])

  const enter = async (r: Role) => { await login(r); setRole(r) }
  if (!role) return <Login enter={enter} />
  if (!meta) return <Loading error={error} retry={refresh} />

  const reset = async () => {
    if (!confirm('Restore the original demo data? Your changes will be removed for all visitors.')) return
    try {
      await send('POST', '/api/demo/reset')
      await refresh(); navigate('/'); setMore(false); setVersion(v => v + 1); notify('Demo data restored')
    } catch (e) { notify((e as Error).message, true) }
  }
  const account = (
    <div className="space-y-2">
      <div className="grid grid-cols-2 rounded-full bg-bg p-1" role="group" aria-label="Role">
        {(['engineer', 'manager'] as const).map(r => (
          <button key={r} aria-pressed={role === r} className={`min-h-10 rounded-full text-sm ${role === r ? 'bg-raised font-semibold' : 'text-muted hover:text-ink'}`}
            onClick={() => enter(r).catch(e => notify(e.message, true))}>{r === 'engineer' ? 'Engineer' : 'Manager'}</button>
        ))}
      </div>
      <div className="flex justify-between px-2 text-sm text-muted">
        <button className="min-h-10 hover:text-ink" onClick={reset}>Reset demo</button>
        <button className="min-h-10 hover:text-ink" onClick={() => { logout(); setRole(null); navigate('/') }}>Sign out</button>
      </div>
    </div>
  )
  const item = ({ isActive }: { isActive: boolean }) => `flex min-h-11 items-center gap-3 rounded-full px-4 text-[15px] ${isActive ? 'bg-raised font-semibold text-ink' : 'text-muted hover:text-ink'}`
  const tab = (on: boolean) => `flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] ${on ? 'text-ink' : 'text-muted'}`
  const hidden = NAV.slice(4)

  return (
    <Ctx value={{ meta, role, refresh, notify }}>
      <div className="lg:pl-64">
        <aside className="fixed inset-y-0 left-0 z-10 hidden w-64 flex-col justify-between overflow-y-auto bg-panel p-4 lg:flex">
          <div>
            <Link to="/" className="mt-2 mb-8 ml-2 block" aria-label="Methane Intelligence, home"><Logo /></Link>
            <nav className="space-y-1" aria-label="Sections">
              {NAV.map(([to, label, d]) => <NavLink key={to} to={to} end={to === '/'} className={item}><Icon d={d} />{label}</NavLink>)}
            </nav>
          </div>
          <div className="pt-6">{account}</div>
        </aside>

        <div className="mx-auto max-w-[84rem] px-4 pb-28 sm:px-8 lg:pb-12">
          <Link to="/" className="block pt-5 lg:hidden" aria-label="Methane Intelligence, home"><Logo /></Link>
          <p className="flex flex-wrap gap-x-4 py-4 text-sm lg:pt-6">
            <span className="text-warning">Synthetic data, amounts are estimates</span>
            <span className="text-muted">Demo time {dt(meta.model_now)} UTC</span>
          </p>
          <main key={version}>
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route path="/" element={<Dashboard />} />
                <Route path="/map" element={<MapPage />} />
                <Route path="/events" element={<Events />} />
                <Route path="/events/:id" element={<EventPage />} />
                <Route path="/analytics" element={<Analytics />} />
                <Route path="/maintenance" element={<Maintenance />} />
                <Route path="/reports" element={<Reports />} />
                <Route path="/data" element={<Data />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </main>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-[1500] rounded-t-2xl bg-panel pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_#0006] lg:hidden">
        {more && (
          <div id="more" className="space-y-4 border-b border-line p-4">
            <nav className="grid grid-cols-2 gap-1" aria-label="More sections">{hidden.map(([to, label, d]) => <NavLink key={to} to={to} className={item}><Icon d={d} />{label}</NavLink>)}</nav>
            {account}
          </div>
        )}
        <nav className="grid grid-cols-5" aria-label="Sections">
          {NAV.slice(0, 4).map(([to, label, d]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => tab(isActive)}><Icon d={d} />{label}</NavLink>)}
          <button aria-expanded={more} aria-controls="more" className={tab(more || hidden.some(n => pathname.startsWith(n[0])))} onClick={() => setMore(!more)}><Icon d="M5 12h.01M12 12h.01M19 12h.01" />More</button>
        </nav>
      </div>

      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-20 z-[2000] flex justify-center lg:bottom-6 lg:left-64">
        {toast && <div className={`max-w-lg rounded-full px-5 py-3 text-sm font-medium shadow-lg ${toast.bad ? 'bg-critical text-bg' : 'bg-ink text-bg'}`}>{toast.text}</div>}
      </div>
    </Ctx>
  )
}
