import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { num, type EventRow, type MapData } from './api'

const BODY = '#8fb0b5', LIGHT = '#c4d8da', DARK = '#3d5c63'
interface Unit { x: number; w: number; gas: [number, number]; art: ReactNode }

const well = (x: number) => <>
  <path d={`M${x - 26} 262h52v18h-52z`} fill={DARK} />
  <path d={`M${x - 7} 150h14v112h-14z`} fill={BODY} />
  <path d={`M${x - 34} 196h68M${x - 24} 228h48`} stroke={DARK} strokeWidth="9" strokeLinecap="round" />
  <circle cx={x - 38} cy="196" r="10" fill={LIGHT} stroke={DARK} strokeWidth="4" /><circle cx={x + 38} cy="196" r="10" fill={LIGHT} stroke={DARK} strokeWidth="4" />
  <path d={`M${x - 15} 148h30`} stroke={DARK} strokeWidth="8" strokeLinecap="round" />
</>
const separator = (x: number) => <>
  <path d={`M${x - 52} 238h14v42h-14zM${x + 38} 238h14v42h-14z`} fill={DARK} />
  <rect x={x - 76} y="184" width="152" height="62" rx="31" fill={BODY} />
  <path d={`M${x - 46} 185v60M${x + 46} 185v60`} stroke={DARK} strokeWidth="3" /><path d={`M${x - 40} 198h72`} stroke={LIGHT} strokeWidth="6" strokeLinecap="round" />
  <rect x={x + 12} y="168" width="18" height="18" fill={DARK} />
</>
const tank = (x: number, h: number) => <>
  <path d={`M${x - 42} 280V${280 - h}q42-20 84 0v${h}z`} fill={BODY} />
  <path d={`M${x - 42} ${280 - h}q42 18 84 0`} fill="none" stroke={LIGHT} strokeWidth="5" /><path d={`M${x - 42} ${280 - h / 2}h84`} stroke={DARK} strokeWidth="3" />
</>

/* West to east, as on the real pad. */
const UNITS: Record<string, Unit> = {
  'WW-1': { x: 40, w: 130, gas: [105, 146], art: well(105) },
  'SW-1': { x: 210, w: 170, gas: [316, 168], art: separator(295) },
  'TK-1': { x: 410, w: 190, gas: [462, 148], art: <>{tank(550, 104)}{tank(462, 124)}</> },
  'SE-1': { x: 630, w: 170, gas: [736, 168], art: separator(715) },
  'WE-1': { x: 830, w: 130, gas: [895, 146], art: well(895) },
}

function Plume({ at: [x, y], rate }: { at: [number, number]; rate: number }) {
  const s = Math.sqrt(rate), r = 14 + s * 9
  return (
    <g aria-hidden="true" pointerEvents="none">
      {Array.from({ length: 8 }, (_, i) => (
        <circle key={i} className="puff" cx={x} cy={y} r={r} fill="url(#gas)"
          style={{ animationDelay: `${-i}s`, '--dx': `${40 + s * 14 + (i % 3) * 14}px`, '--dy': `${-(26 + s * 14) - (i % 2) * 12}px` } as CSSProperties} />
      ))}
    </g>
  )
}

/** Drawing of the site: plume size depends on the estimated rate, kg/h. */
export function Scene({ data }: { data?: MapData }) {
  const active = (code: string): EventRow | undefined => data?.equipment.find(e => e.code === code)?.events
    .filter(e => e.active && e.status !== 'False Positive').sort((a, b) => b.rate - a.rate)[0]
  return (
    <svg viewBox="0 0 1000 350" className="block w-full" aria-hidden="true">
      <defs>
        <radialGradient id="gas"><stop offset="0" stopColor="#e8702a" stopOpacity="0.5" /><stop offset="0.5" stopColor="#e8702a" stopOpacity="0.28" /><stop offset="1" stopColor="#c2540a" stopOpacity="0" /></radialGradient>
      </defs>
      <path d="M0 280h1000v70H0z" fill="#d5e2e3" />
      <path d="M105 270h790" stroke={DARK} strokeWidth="7" />
      {Object.entries(UNITS).map(([code, u]) => {
        const eq = data?.equipment.find(e => e.code === code), ev = active(code)
        const art = <g key={code}><rect x={u.x} y="60" width={u.w} height="280" fill="transparent" />{u.art}
          {eq && <g className="hidden sm:block">
            <text x={u.x + u.w / 2} y="307" textAnchor="middle" fill="#10262b" className="text-[21px] font-semibold">{eq.name}</text>
            <text x={u.x + u.w / 2} y="334" textAnchor="middle" fill={ev ? '#a01b1b' : '#40555b'} className={`text-[19px] ${ev ? 'font-bold' : ''}`}>{ev ? `leaking ${num(ev.rate, 1)} kg/h` : 'no leak now'}</text>
          </g>}</g>
        return ev ? <Link key={code} to={`/events/${ev.id}`} tabIndex={-1}>{art}</Link> : art
      })}
      {data ? Object.entries(UNITS).map(([code, u]) => { const ev = active(code); return ev && <Plume key={code} at={u.gas} rate={ev.rate} /> })
        : <Plume at={UNITS['TK-1'].gas} rate={5} />}
    </svg>
  )
}
