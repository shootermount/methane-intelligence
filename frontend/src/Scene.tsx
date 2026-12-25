import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { num, type EventRow, type MapData } from './api'

const BODY = '#315a65', LIGHT = '#4b7a86', DARK = '#1f424c'
interface Unit { x: number; w: number; gas: [number, number]; art: ReactNode }

const UNITS: Record<string, Unit> = {
  'F-5': { x: 40, w: 140, gas: [112, 92], art: <>
    <path d="M100 350 109 96h6l9 254z" fill={BODY} className="body" />
    <path d="M102 310h20M104 262h16M106 214h12M107 166h10" stroke={DARK} strokeWidth="3" />
    <path d="M112 130 58 350M112 130l54 220" stroke={DARK} strokeWidth="2" />
    <rect x="105" y="88" width="14" height="12" rx="2" fill={LIGHT} /></> },
  'K-1': { x: 205, w: 195, gas: [330, 196], art: <>
    <rect x="318" y="196" width="22" height="60" fill={DARK} /><rect x="354" y="212" width="16" height="44" fill={DARK} />
    <path d="M212 350V262l88-26 92 26v88z" fill={BODY} className="body" />
    <path d="m204 264 96-29 100 29" fill="none" stroke={LIGHT} strokeWidth="6" />
    <path d="M232 290h34v22h-34zM282 290h34v22h-34zM332 290h40v60h-40z" fill={DARK} /></> },
  'S-2': { x: 425, w: 180, gas: [540, 238], art: <>
    <path d="M462 312h18v38h-18zM550 312h18v38h-18z" fill={DARK} />
    <rect x="432" y="254" width="166" height="66" rx="33" fill={BODY} className="body" />
    <path d="M466 255v64M564 255v64" stroke={DARK} strokeWidth="3" /><path d="M460 268h110" stroke={LIGHT} strokeWidth="5" strokeLinecap="round" />
    <rect x="530" y="238" width="20" height="18" fill={LIGHT} /></> },
  'R-4': { x: 630, w: 190, gas: [682, 200], art: <>
    <path d="M730 350V246q43-22 86 0v104z" fill={DARK} />
    <path d="M636 350V222q46-24 92 0v128z" fill={BODY} className="body" />
    <path d="M636 222q46 22 92 0" fill="none" stroke={LIGHT} strokeWidth="4" /><path d="M636 266h92M636 308h92" stroke={DARK} strokeWidth="2.5" />
    <rect x="676" y="200" width="12" height="13" fill={LIGHT} /></> },
  'T-3': { x: 840, w: 160, gas: [908, 268], art: <>
    <path d="M858 306h10v44h-10zM950 306h10v44h-10z" fill={DARK} />
    <path d="M830 334h14q10 0 10-12v-8q0-12 12-12h112q18 0 18 18v30h-20v-24q0-4-4-4H872q-6 0-6 8v4q0 16-16 16h-20z" fill={BODY} className="body" />
    <path d="M908 302v-22M892 278h32" stroke={LIGHT} strokeWidth="6" strokeLinecap="round" /><rect x="894" y="296" width="28" height="32" rx="4" fill={LIGHT} /></> },
}

function Plume({ at: [x, y], rate }: { at: [number, number]; rate: number }) {
  const s = Math.sqrt(rate), r = 13 + s * 3.6
  return (
    <g aria-hidden="true" pointerEvents="none">
      {Array.from({ length: 9 }, (_, i) => (
        <circle key={i} className="puff" cx={x} cy={y} r={r} fill="url(#gas)"
          style={{ animationDelay: `${-i * 0.78}s`, '--dx': `${30 + s * 8 + (i % 3) * 14}px`, '--dy': `${-(30 + s * 11) - (i % 2) * 14}px` } as React.CSSProperties} />
      ))}
    </g>
  )
}

/** Schematic view of the site: plume size depends on the estimated rate, kg/h. */
export function Scene({ data }: { data?: MapData }) {
  const active = (code: string): EventRow | undefined => data?.equipment.find(e => e.code === code)?.events
    .filter(e => e.active && e.status !== 'False Positive').sort((a, b) => b.rate - a.rate)[0]
  return (
    <svg viewBox="0 0 1000 420" className="block w-full overflow-visible" role={data ? 'group' : 'img'} aria-label="Schematic view of the site with methane plumes">
      <defs>
        <radialGradient id="gas"><stop offset="0" stopColor="#ffd98a" stopOpacity="0.62" /><stop offset="0.35" stopColor="#f58a35" stopOpacity="0.42" /><stop offset="0.7" stopColor="#c2413f" stopOpacity="0.16" /><stop offset="1" stopColor="#c2413f" stopOpacity="0" /></radialGradient>
      </defs>
      <path d="M0 350q130-58 270-48t270-18 250 14 210 52z" fill="#16323a" />
      <path d="M0 350h1000v70H0z" fill="#0f252c" />
      <path d="M124 338h720" stroke={DARK} strokeWidth="9" />
      {Object.entries(UNITS).map(([code, u]) => {
        const eq = data?.equipment.find(e => e.code === code), ev = active(code)
        const art = <><rect x={u.x} y="80" width={u.w} height="325" fill="transparent" />{u.art}</>
        if (!eq) return <g key={code}>{art}</g>
        const label = <>
          <text x={u.x + u.w / 2} y="384" textAnchor="middle" fill="#f0f6f5" className="font-display text-[38px] font-semibold sm:text-[23px]">{eq.name.split(' ').pop()}</text>
          <text x={u.x + u.w / 2} y="405" textAnchor="middle" fill={ev ? '#ff9a4d' : '#a3bcc1'} className="hidden text-[14px] sm:block">{ev ? `${num(ev.rate)} kg/h` : 'no leak'}</text>
        </>
        return ev ? <Link key={code} to={`/events/${ev.id}`} className="unit" aria-label={`${eq.name}: ${num(ev.rate)} kg/h, open event`}>{art}{label}</Link>
          : <g key={code}><title>{eq.name}: no leak</title>{art}{label}</g>
      })}
      {data ? Object.entries(UNITS).map(([code, u]) => { const ev = active(code); return ev && <Plume key={code} at={u.gas} rate={ev.rate} /> })
        : <Plume at={UNITS['K-1'].gas} rate={140} />}
    </svg>
  )
}
