'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState, type CSSProperties } from 'react'
import FilterSelect from './FilterSelect'
import Icon from './Icon'
import { usePortalBase } from './PortalBase'
import { APPROX_NOTE, approxTime } from '@/lib/portal/dates'
import type { PortalStatusKey } from '@/lib/portal/request-status'
import { portalSizeShort } from '@/lib/service-types'
import type { ClosedDay } from '@/lib/closed-days'

export type CalEvent = {
  id: string
  href: string
  date: string
  time: string
  // Confirmed, but the time waits for that day's published calendar.
  timePending: boolean
  unit: string
  serviceType: string
  // #5941 for a CRM service, PR-1010 for a portal request.
  reference: string
  roomSize: string
  // For requests not confirmed yet: 'Requested' or 'Proposed'.
  dateLabel: string
  // A reschedule or cancellation the client asked for and Joyful hasn't answered.
  change: null | { kind: 'reschedule' | 'cancel'; newDate: string | null }
  propertyId: string
  propertyName: string
  status: PortalStatusKey
  statusLabel: string
  statusCls: string
  // A request Joyful hasn't confirmed yet (dashed on the calendar).
  unconfirmed: boolean
}

// Colours from the approved prototype (portal-data.js → PT_STATUS).
const COLORS: Record<PortalStatusKey, { color: string; bg: string }> = {
  submitted: { color: '#5A49C0', bg: '#ECE9FB' },
  review: { color: '#4a3aa8', bg: '#e4dff8' },
  info: { color: '#8a5d06', bg: '#fde8c9' },
  proposed: { color: '#8a5d06', bg: '#fde8c9' },
  scheduled: { color: '#1f6b55', bg: '#dff3ec' },
  progress: { color: '#1e5a8e', bg: '#dbeefe' },
  done: { color: '#ffffff', bg: '#3F3186' },
  invoiced: { color: '#ffffff', bg: '#2C2266' },
  cancelled: { color: '#b3364a', bg: '#fbe3e7' },
}

// Calendar days are plain YYYY-MM-DD strings, handled in UTC so the browser's
// timezone can never shift a service to the neighbouring day.
const toKey = (d: Date) => d.toISOString().slice(0, 10)
const fromKey = (k: string) => new Date(`${k}T00:00:00Z`)
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x }
const fmt = (k: string, o: Intl.DateTimeFormatOptions) => fromKey(k).toLocaleDateString('en-US', { ...o, timeZone: 'UTC' })
// "9:00 AM" → minutes since midnight, so 9 AM sorts before 10 AM and 1 PM.
// Events without a time go last.
const minutes = (t: string) => {
  const m = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(t)
  return m ? (Number(m[1]) % 12) * 60 + Number(m[2]) + (m[3] === 'PM' ? 720 : 0) : 24 * 60
}
const byTime = (x: CalEvent, y: CalEvent) => minutes(x.time) - minutes(y.time)
// Within a day, cancelled services go last so the live ones get the visible slots.
const byDayOrder = (x: CalEvent, y: CalEvent) =>
  Number(x.status === 'cancelled') - Number(y.status === 'cancelled') || byTime(x, y)
const changeText = (c: NonNullable<CalEvent['change']>) => c.kind === 'cancel'
  ? 'Cancellation requested · waiting for Joyful'
  : `Reschedule to ${c.newDate ? fmt(c.newDate, { weekday: 'short', month: 'short', day: 'numeric' }) : 'a new date'} requested · waiting for Joyful`
// Phone grid: a dot per event. Pale statuses use their text colour, the dark
// ones (completed / invoiced) their fill.
const dotStyle = (e: CalEvent): CSSProperties => {
  const c = COLORS[e.status]
  const fill = e.status === 'done' || e.status === 'invoiced' ? c.bg : c.color
  return e.unconfirmed
    ? { background: '#fff', boxShadow: `inset 0 0 0 1.5px ${fill}` }
    : { background: fill, boxShadow: e.change ? '0 0 0 1.5px #fff, 0 0 0 3px #c9921b' : undefined }
}
const evCls = (e: CalEvent, base: string) =>
  base + (e.unconfirmed ? ' dash' : '') + (e.status === 'cancelled' ? ' can' : '') + (e.change ? ' chg' : '')

export default function PortalCalendar({ events, properties, today, historyDays, closedDays }: {
  events: CalEvent[]
  properties: { id: string; name: string }[]
  today: string
  historyDays: number
  // Days Joyful doesn't work (Settings → Business Hours): no "+" on them.
  closedDays: ClosedDay[]
}) {
  const base = usePortalBase()
  const router = useRouter()
  const [view, setView] = useState<'month' | 'week'>('month')
  const [anchor, setAnchor] = useState(today)
  const [prop, setProp] = useState('all')
  // The day whose services are listed under the calendar (desktop).
  const [selected, setSelected] = useState(today)
  const panelRef = useRef<HTMLElement>(null)

  const a = fromKey(anchor)
  const first = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1))
  const mStart = addDays(first, -first.getUTCDay())
  const wStart = addDays(a, -a.getUTCDay())
  const wEnd = addDays(wStart, 6)
  const days = view === 'month'
    ? Array.from({ length: 42 }, (_, i) => addDays(mStart, i))
    : Array.from({ length: 7 }, (_, i) => addDays(wStart, i))

  const visible = events.filter(e => prop === 'all' || e.propertyId === prop)
  const byDay: Record<string, CalEvent[]> = {}
  for (const e of visible) (byDay[e.date] ||= []).push(e)
  for (const k of Object.keys(byDay)) byDay[k].sort(byDayOrder)

  const shift = (n: number) => {
    if (view === 'month') setAnchor(toKey(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1))))
    else setAnchor(toKey(addDays(a, 7 * n)))
  }
  const title = view === 'month'
    ? fmt(toKey(first), { month: 'long', year: 'numeric' })
    : `${fmt(toKey(wStart), { month: 'short', day: 'numeric' })} – ${fmt(toKey(wEnd), wStart.getUTCMonth() === wEnd.getUTCMonth() ? { day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })}`
  const inRange = (k: string) => view === 'month' ? k.slice(0, 7) === toKey(first).slice(0, 7) : k >= toKey(wStart) && k <= toKey(wEnd)
  const listEvents = visible.filter(e => inRange(e.date)).sort((x, y) => x.date.localeCompare(y.date) || byDayOrder(x, y))
  const closedMap = new Map(closedDays.map(c => [c.date, c.reason]))
  const isClosed = (k: string) => k >= today && closedMap.has(k)
  const closedLabel = (k: string) => closedMap.get(k) || 'Closed'
  // A day where Joyful scheduled something for this client anyway (the office
  // can book a closed day) shows the service, not the "Closed" look. New
  // requests stay off either way.
  const bookedDays = new Set(events.filter(e => e.status !== 'cancelled').map(e => e.date))
  const looksClosed = (k: string) => isClosed(k) && !bookedDays.has(k)
  const newOn = (k: string | null) => router.push(`${base}/new${k && !isClosed(k) ? `?date=${k}` : ''}`)
  // Calendar entries show the unit's size (1BR, 2BR…) instead of the service
  // type; the type stays in the tooltip, the day panel and the list.
  const sizeOrType = (e: CalEvent) => portalSizeShort(e.roomSize) ?? e.serviceType.replace(/ (Cleaning|Unit Turn)$/, '')
  const short = (e: CalEvent) => [e.unit, sizeOrType(e)].filter(Boolean).join(' · ')
  const tooOld = toKey(addDays(fromKey(today), -historyDays))
  const pick = (k: string) => {
    setSelected(k)
    // Bring the day's list into view when it's below the fold.
    requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }
  // Phone grid: only the weeks this month needs (5 or 6 rows, sometimes 4).
  const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const phoneDays = Array.from({ length: Math.ceil((first.getUTCDay() + daysInMonth) / 7) * 7 }, (_, i) => addDays(mStart, i))
  const dayEvents = byDay[selected] || []
  const dayCancelled = dayEvents.filter(e => e.status === 'cancelled').length
  const dayLive = dayEvents.length - dayCancelled
  const selectedPast = selected < today

  return (
    <div>
      <div className="cal-bar">
        <div className="cal-nav">
          <button className="ib" aria-label={'Previous ' + view} onClick={() => shift(-1)}><Icon n="chevl" /></button>
          <button className="ib" aria-label={'Next ' + view} onClick={() => shift(1)}><Icon n="chev" /></button>
        </div>
        <h2 className="fd">{title}</h2>
        <button className="pill" onClick={() => setAnchor(today)}>Today</button>
        <div className="seg" role="tablist" aria-label="Calendar view">
          <button className={view === 'month' ? 'on' : ''} onClick={() => setView('month')}>Month</button>
          <button className={view === 'week' ? 'on' : ''} onClick={() => setView('week')}>Week</button>
        </div>
        {properties.length > 1 && (
          // A menu, not a row of buttons, so many properties still fit.
          <div className="cal-prop">
            <FilterSelect
              label="Property"
              value={prop}
              options={[['all', 'All properties'], ...properties.map(p => [p.id, p.name] as const)]}
              onChange={setProp}
              active={prop !== 'all'}
            />
          </div>
        )}
      </div>

      {view === 'month' ? (
        <div className="cal">
          <div className="cal-h">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <div key={d}>{d}</div>)}</div>
          <div className="cal-g">
            {days.map(d => {
              const k = toKey(d)
              const out = d.getUTCMonth() !== first.getUTCMonth()
              const past = k < today
              const evs = byDay[k] || []
              return (
                <div key={k} className={'cd' + (out ? ' out' : '') + (past && !out ? ' past' : '') + (k === today ? ' today' : '') + (!past && !isClosed(k) ? ' can' : '') + (looksClosed(k) ? ' closed' : '') + (k === selected ? ' sel' : '')}
                  role="button" tabIndex={0} aria-pressed={k === selected} aria-label={`${fmt(k, { weekday: 'long', month: 'long', day: 'numeric' })}, ${evs.length} item${evs.length === 1 ? '' : 's'}`}
                  onClick={() => pick(k)} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(k) } }}>
                  <span className="dn">{d.getUTCDate()}</span>
                  {looksClosed(k) && <span className="cl-tag" title="Joyful is closed — no requests this day">{closedLabel(k)}</span>}
                  {!past && !isClosed(k) && <button className="add" title="Request a unit turn on this day" aria-label="Request a unit turn on this day" onClick={e => { e.stopPropagation(); newOn(k) }}>+</button>}
                  {evs.slice(0, 3).map(e => (
                    <Link key={e.id} href={base + e.href} className={evCls(e, 'ev')} style={{ background: COLORS[e.status].bg, color: COLORS[e.status].color }}
                      onClick={ev => ev.stopPropagation()}
                      title={`${e.serviceType} · ${e.propertyName}${e.unit ? ' · ' + e.unit : ''}${e.status === 'cancelled' ? ' · Cancelled' : ''}${e.change ? ' · ' + changeText(e.change) : ''}`}>
                      {e.change && <span aria-hidden="true">↻ </span>}{short(e)}
                    </Link>
                  ))}
                  {evs.length > 3 && <button className="lnk" style={{ fontSize: 11.5, textAlign: 'left' }} onClick={ev => { ev.stopPropagation(); pick(k) }}>+{evs.length - 3} more</button>}
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="wkw"><div className="cal wk">
          {days.map(d => {
            const k = toKey(d)
            const past = k < today
            const evs = byDay[k] || []
            return (
              <div key={k} className={'wd' + (k === today ? ' today' : '') + (past ? ' past' : '') + (looksClosed(k) ? ' closed' : '') + (k === selected ? ' sel' : '')}>
                <button className="wd-h" aria-pressed={k === selected} onClick={() => pick(k)}><span>{fmt(k, { weekday: 'short' })}</span><b>{d.getUTCDate()}</b></button>
                <div className="wd-b">
                  {evs.map(e => {
                    const c = COLORS[e.status]
                    return (
                      <Link key={e.id} href={base + e.href} className={evCls(e, 'wev')} style={{ borderLeftColor: c.bg === '#3F3186' || c.bg === '#2C2266' ? c.bg : c.color, textDecoration: 'none' }}>
                        <small>{approxTime(e.time) || (e.timePending ? 'Time pending' : e.status === 'proposed' ? 'Proposed' : e.unconfirmed ? 'Not confirmed' : '')}</small>
                        <b>{e.unit || '—'}</b>
                        <span>{sizeOrType(e)}</span>
                        <span className="wp">{e.propertyName}</span>
                        <span className={'chip ' + e.statusCls}><i></i>{e.statusLabel}</span>
                        {e.change && <span className="chg-n">↻ {e.change.kind === 'cancel' ? 'Cancellation requested' : 'Change requested'}</span>}
                      </Link>
                    )
                  })}
                  {looksClosed(k) && <span className="cl-tag">{closedLabel(k)}</span>}
                  {!past && !isClosed(k) && <button className="wadd" onClick={() => newOn(k)}><Icon n="plus" />Request</button>}
                </div>
              </div>
            )
          })}
        </div></div>
      )}

      {/* Phone: a compact month grid; tap a day to list it below. */}
      <div className="mcal">
        <div className="mcal-h">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <div key={i}>{d}</div>)}</div>
        <div className="mcal-g">
          {phoneDays.map(d => {
            const k = toKey(d)
            const out = d.getUTCMonth() !== first.getUTCMonth()
            const evs = byDay[k] || []
            return (
              <button key={k} className={'md' + (out ? ' out' : '') + (k < today ? ' past' : '') + (looksClosed(k) ? ' closed' : '') + (k === today ? ' today' : '') + (k === selected ? ' sel' : '')}
                aria-pressed={k === selected}
                aria-label={`${fmt(k, { weekday: 'long', month: 'long', day: 'numeric' })}, ${evs.length} item${evs.length === 1 ? '' : 's'}`}
                onClick={() => pick(k)}>
                <span className="dn">{d.getUTCDate()}</span>
                <span className="dots" aria-hidden="true">
                  {evs.slice(0, 3).map(e => <i key={e.id} style={dotStyle(e)} />)}
                  {evs.length > 3 && <b>+</b>}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="legend">
        <span><i style={{ background: '#dff3ec', boxShadow: 'inset 0 0 0 1.5px #1f6b55' }}></i>Confirmed</span>
        <span><i style={{ background: '#dbeefe' }}></i>In progress</span>
        <span><i style={{ background: '#3F3186' }}></i>Completed / invoiced</span>
        <span><i style={{ background: '#fff', boxShadow: 'inset 0 0 0 1.5px #4a3aa8' }}></i>Request — not confirmed yet</span>
        <span><i style={{ background: '#dff3ec', boxShadow: 'inset 0 0 0 2px #c9921b' }}></i>↻ Change requested</span>
        <span><i style={{ background: '#fbe3e7' }}></i><s>Cancelled</s></span>
        {closedDays.length > 0 && <span><i className="cl-sw"></i>Closed — no requests</span>}
        <span style={{ marginLeft: 'auto', color: 'var(--mute)' }}>Times are approximate · Click a day to see its services · + to request a unit turn</span>
      </div>
      {anchor < tooOld && <p style={{ fontSize: 13, marginTop: 8 }}>The calendar shows the last {historyDays} days and everything ahead.</p>}

      <section className="card dayp" ref={panelRef} aria-live="polite">
        <div className="ch">
          <div>
            <h3>{fmt(selected, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</h3>
            <span className="dayp-n">
              {dayLive === 0 && dayCancelled === 0 ? 'Nothing scheduled' : `${dayLive} service${dayLive === 1 ? '' : 's'}`}
              {dayCancelled > 0 ? ` · ${dayCancelled} cancelled` : ''}{selected === today ? ' · Today' : ''}
              {looksClosed(selected) ? ` · Joyful is closed${closedMap.get(selected) ? ` (${closedMap.get(selected)})` : ''}` : ''}
            </span>
          </div>
          {!selectedPast && !isClosed(selected) && <button className="btn btn-p btn-sm" onClick={() => newOn(selected)}><Icon n="plus" />Request a unit turn on this day</button>}
        </div>
        {dayEvents.length === 0 && (
          <div className="empty"><b>No services on this day</b>{selectedPast || isClosed(selected) ? 'Pick another day on the calendar.' : 'Use the button above to request a unit turn.'}</div>
        )}
        {dayEvents.map(e => (
          <Link className={'row dr' + (e.status === 'cancelled' ? ' can' : '')} key={e.id} href={base + e.href}>
            <span className={'dr-t' + (e.timePending ? ' tba' : '')}>{e.time ? <><small>approx.</small>{e.time}</> : e.timePending ? 'Time pending' : e.unconfirmed ? 'Time TBD' : '—'}</span>
            <span className="tx">
              <b>{[e.unit, e.serviceType].filter(Boolean).join(' · ')}</b>
              <span>{[e.propertyName, e.roomSize, e.reference].filter(Boolean).join(' · ')}</span>
              {e.unconfirmed && <span className="dr-n">Not confirmed yet · {e.dateLabel || 'Requested'} date</span>}
              {e.change && <span className="dr-n">↻ {changeText(e.change)}</span>}
            </span>
            <span className={'chip ' + e.statusCls}><i></i>{e.statusLabel}</span>
          </Link>
        ))}
        {dayEvents.some(e => e.time && e.status !== 'cancelled') && <p className="dp-note">{APPROX_NOTE}</p>}
      </section>

      <div className="agenda">
        <section className="card">
          <div className="ch">
            <h3>{view === 'month' ? fmt(toKey(first), { month: 'long' }) : 'This week'}</h3>
            <button className="btn btn-p btn-sm" onClick={() => newOn(null)}><Icon n="plus" />Request</button>
          </div>
          {listEvents.length === 0 && <div className="empty"><b>Nothing scheduled</b>Tap Request to add a unit turn.</div>}
          {listEvents.map(e => (
            <Link className="row" key={e.id} href={base + e.href}>
              <span className="dt"><b>{Number(e.date.slice(8, 10))}</b><span>{fmt(e.date, { weekday: 'short' })}</span></span>
              <span className="tx"><b>{e.serviceType}</b><span>{[e.propertyName, e.unit, approxTime(e.time) || (e.timePending ? 'Time pending' : '')].filter(Boolean).join(' · ')}</span>
                {e.change && <span className="chg-n">↻ {e.change.kind === 'cancel' ? 'Cancellation requested' : 'Change requested'}</span>}</span>
              <span className={'chip ' + e.statusCls}><i></i>{e.statusLabel}</span>
            </Link>
          ))}
        </section>
      </div>
    </div>
  )
}
