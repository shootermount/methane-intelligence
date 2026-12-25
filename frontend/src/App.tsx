import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { currentRole, dt, get, login, logout, send, type Meta, type Role } from './api'
import { Scene } from './Scene'
import { Ctx, Dialog, Loading, type Question } from './ui'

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
  ['/events', 'Alerts', 'M3 16h4l3-10 4 14 3-8h4'],
  ['/maintenance', 'Repairs', 'm14 7 3-3a5 5 0 0 1-6 7l-6 6a2 2 0 0 0 3 3l6-6a5 5 0 0 0 7-6l-3 3-3-1z'],
  ['/analytics', 'Analytics', 'M4 20h16M7 16v-5M12 16V5M17 16V9'],
  ['/reports', 'Reports', 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5'],
  ['/data', 'Data and accuracy', 'M5 6c0-3 14-3 14 0v12c0 3-14 3-14 0zM5 6c0 3 14 3 14 0M5 12c0 3 14 3 14 0'],
  ['/settings', 'Settings', 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4'],
]
const Icon = ({ d }: { d: string }) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d={d} /></svg>

const Logo = () => (
  <span className="flex items-center gap-2.5 text-xl leading-none font-bold whitespace-nowrap">
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><circle cx="9" cy="17" r="7" fill="#c2540a" /><circle cx="17" cy="10" r="4.500" fill="#e8702a" /><circle cx="22.500" cy="4" r="2.500" fill="#f0a36b" /></svg>
    Methane Intelligence
  </span>
)

const HOW = [
  ['Find', 'Sensors around the site show when methane rises and which unit it comes from.'],
  ['Estimate', 'You see how much gas escapes and what it could cost, as a range.'],
  ['Fix', 'Leaks are sorted by urgency, and each one becomes a repair task.'],
  ['Check', 'New readings show whether the repair really worked.'],
]

function Login({ enter }: { enter: (r: Role) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const go = async (r: Role) => {
    setBusy(true); setError('')
    try { await enter(r) } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-7 sm:px-8">
      <header><Logo /></header>
      <main className="pt-10 sm:pt-14">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div>
            <h1 className="sm:!text-5xl">Find methane leaks and fix the costly ones first</h1>
            <p className="mt-5 max-w-xl text-lg text-muted">Methane is invisible, but it costs money and it is dangerous. This demo turns real sensor records into a clear repair list.</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <button className="btn btn-primary min-h-14 px-7 text-lg" disabled={busy} onClick={() => go('engineer')}>{busy ? 'Opening…' : 'Open the demo'}</button>
              <button className="btn btn-plain min-h-14 px-7 text-lg" disabled={busy} onClick={() => go('manager')}>Open as manager</button>
            </div>
            {error && <p role="alert" className="mt-4 font-medium text-critical">{error}</p>}
            <p className="mt-5 max-w-xl text-muted">No sign-up needed. Engineers handle leaks and repairs. Managers can also change the gas price.</p>
          </div>
          <div className="panel overflow-hidden !p-0"><Scene /></div>
        </div>
        <ol className="mt-14 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
          {HOW.map(([t, x]) => <li key={t} className="border-t-2 border-accent pt-4"><h2>{t}</h2><p className="mt-1 text-muted">{x}</p></li>)}
        </ol>
        <p className="mt-12 max-w-3xl border-t border-line pt-5 text-muted">Readings were recorded in May 2022 at METEC, a test site in Colorado where gas is released on purpose to test sensors. Repairs, costs and money amounts are assumptions for this demo.</p>
      </main>
    </div>
  )
}

export default function App() {
  const [role, setRole] = useState<Role | null>(currentRole())
  const [meta, setMeta] = useState<Meta>()
  const [error, setError] = useState('')
  const [toast, setToast] = useState<{ text: string; bad?: boolean }>()
  const [question, setQuestion] = useState<Question & { done: (yes: boolean) => void }>()
  const [playing, setPlaying] = useState(false)
  const [version, setVersion] = useState(0)
  const [more, setMore] = useState(false)
  const timer = useRef(0)
  const main = useRef<HTMLElement>(null)
  const first = useRef(true)
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const refresh = useCallback(async () => {
    try { setMeta(await get<Meta>('/api/meta')); setError('') } catch (e) { setError((e as Error).message) }
  }, [])
  const notify = useCallback((text: string, bad?: boolean) => {
    setToast({ text, bad })
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(undefined), 7000)
  }, [])
  const ask = useCallback((q: Question) => new Promise<boolean>(done => setQuestion({ ...q, done })), [])
  useEffect(() => { if (role) void refresh() }, [role, refresh])
  useEffect(() => {
    window.scrollTo(0, 0); setMore(false)
    if (first.current) first.current = false
    else main.current?.focus({ preventScroll: true }) // screen readers continue from the new page
  }, [pathname])

  const enter = async (r: Role) => { await login(r); setRole(r) }
  if (!role) return <Login enter={enter} />
  if (!meta) return <Loading error={error} retry={refresh} />

  const switchRole = (r: Role) => void enter(r).then(() => notify(`You are now working as ${r === 'engineer' ? 'an engineer' : 'a manager'}`), e => notify(e.message, true))
  const reset = async () => {
    if (!await ask({ title: 'Start the demo over?', text: 'Your changes will be removed for everyone who uses this demo.', action: 'Start over' })) return
    try {
      await send('POST', '/api/demo/reset')
      await refresh(); navigate('/'); setMore(false); setVersion(v => v + 1); notify('The demo is back to its starting point')
    } catch (e) { notify((e as Error).message, true) }
  }
  const playNext = async () => {
    setPlaying(true)
    try {
      const r = await send<{ new_events: number[] }>('POST', '/api/demo/next')
      await refresh(); setVersion(v => v + 1)
      notify(`Next readings added. New leak alerts: ${r.new_events.length}`)
    } catch (e) { notify((e as Error).message, true) } finally { setPlaying(false) }
  }
  const account = (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 px-1 text-sm text-muted" id="role-label">Your role</p>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-raised p-1" role="group" aria-labelledby="role-label">
          {(['engineer', 'manager'] as const).map(r => (
            <button key={r} aria-pressed={role === r} className={`min-h-11 rounded-lg ${role === r ? 'bg-accent font-semibold text-white' : 'hover:bg-white'}`}
              onClick={() => role !== r && switchRole(r)}>{r === 'engineer' ? 'Engineer' : 'Manager'}</button>
          ))}
        </div>
      </div>
      <div className="flex justify-between px-1">
        <button className="min-h-11 text-muted underline-offset-4 hover:text-ink hover:underline" onClick={reset}>Start over</button>
        <button className="min-h-11 text-muted underline-offset-4 hover:text-ink hover:underline" onClick={() => { logout(); setRole(null); navigate('/') }}>Sign out</button>
      </div>
    </div>
  )
  const item = ({ isActive }: { isActive: boolean }) => `flex min-h-12 items-center gap-3 rounded-xl px-4 ${isActive ? 'bg-accent-soft font-semibold text-accent' : 'hover:bg-raised'}`
  const tab = (on: boolean) => `flex min-h-16 flex-col items-center justify-center gap-1 text-[13px] ${on ? 'font-semibold text-accent' : 'text-muted'}`
  const hidden = NAV.slice(4)

  return (
    <Ctx value={{ meta, role, refresh, notify, ask, playNext, playing, switchRole }}>
      <a href="#main" onClick={e => { e.preventDefault(); main.current?.focus() }} className="btn btn-primary fixed top-2 left-2 z-[3000] -translate-y-24 focus:translate-y-0">Skip to content</a>
      <div className="lg:pl-68">
        <aside className="fixed inset-y-0 left-0 z-10 hidden w-68 flex-col justify-between overflow-y-auto border-r border-line bg-panel p-4 lg:flex">
          <div>
            <Link to="/" className="mt-2 mb-7 ml-2 block rounded-lg" aria-label="Methane Intelligence, home"><Logo /></Link>
            <nav className="space-y-1" aria-label="Main menu">
              {NAV.map(([to, label, d]) => <NavLink key={to} to={to} end={to === '/'} className={item}><Icon d={d} />{label}</NavLink>)}
            </nav>
          </div>
          <div className="pt-6">{account}</div>
        </aside>

        <div className="mx-auto max-w-[80rem] px-4 pb-28 sm:px-8 lg:pb-12">
          <header className="lg:hidden"><Link to="/" className="mt-4 inline-block rounded-lg py-1" aria-label="Methane Intelligence, home"><Logo /></Link></header>
          <section aria-label="Demo time" className="my-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl bg-accent-soft px-4 py-3 lg:mt-6">
            <p>You are viewing <b className="font-semibold">{dt(meta.model_now)} UTC</b> in a real recording. <Link className="link" to="/data">About the data</Link></p>
            {meta.hours_left > 0 ? <button className="btn btn-plain" disabled={playing} onClick={playNext}>{playing ? 'Adding readings…' : `Show the next ${Math.min(24, Math.ceil(meta.hours_left))} hours`}</button>
              : <span className="text-muted">End of the recording</span>}
          </section>
          <main key={version} ref={main} id="main" tabIndex={-1} className="!outline-none">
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

      <div className="fixed inset-x-0 bottom-0 z-[1500] border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] lg:hidden">
        {more && (
          <div id="more" className="max-h-[70dvh] space-y-4 overflow-y-auto border-b border-line p-4">
            <nav className="grid gap-1 min-[420px]:grid-cols-2" aria-label="More sections">{hidden.map(([to, label, d]) => <NavLink key={to} to={to} className={item}><Icon d={d} />{label}</NavLink>)}</nav>
            {account}
          </div>
        )}
        <nav className="grid grid-cols-5" aria-label="Main menu">
          {NAV.slice(0, 4).map(([to, label, d]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => tab(isActive)}><Icon d={d} />{label}</NavLink>)}
          <button aria-expanded={more} aria-controls="more" className={tab(more || hidden.some(n => pathname.startsWith(n[0])))} onClick={() => setMore(!more)}><Icon d="M5 12h.01M12 12h.01M19 12h.01" />More</button>
        </nav>
      </div>

      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-20 z-[2000] flex justify-center lg:bottom-6 lg:left-68">
        {toast && <div className={`max-w-lg rounded-xl px-5 py-3.5 font-medium text-white shadow-lg ${toast.bad ? 'bg-critical' : 'bg-ink'}`}>{toast.text}</div>}
      </div>
      {question && <Dialog q={question} close={yes => { question.done(yes); setQuestion(undefined) }} />}
    </Ctx>
  )
}
