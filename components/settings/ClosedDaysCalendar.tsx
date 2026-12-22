'use client'

// Settings → Business → Business Hours: the calendar of days Joyful doesn't
// work. Blocked ranges, the company holidays and the "block closed weekdays in
// the portal" switch save on their own (no need for "Save changes"); the
// weekly hours next to it still go through the page's Save button.

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Trash2, Pencil, CheckCircle, RotateCcw } from 'lucide-react'
import { useI18n } from '@/lib/i18n'
import {
  CLOSED_SETTING, HOLIDAY_KEYS, WEEK_KEYS, closedDaysFromSettings, closedInfo, serializeRanges,
  type ClosedInfo, type ClosedRange,
} from '@/lib/closed-days'
import { holidaysOf } from '@/lib/staff-absence'

type View = 'month' | 'year' | 'list'
type Draft = { id: string | null; from: string; to: string; reason: string; showReason: boolean }
type Booked = {
  services: { id: string; number: number; date: string; time: string; type: string; unit: string | null; client: string }[]
  requests: { id: string; reference: string; date: string; status: string; unit: string; type: string; client: string }[]
}

const pad = (n: number) => String(n).padStart(2, '0')
const ymdOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`
const utc = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`)
function addDays(ymd: string, n: number) {
  const d = utc(ymd)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const dayCount = (from: string, to: string) => Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000) + 1
function localToday() {
  const d = new Date()
  return ymdOf(d.getFullYear(), d.getMonth(), d.getDate())
}
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `r${Date.now()}`)

// Cells of a month grid, Sunday first, padded to whole weeks.
function monthCells(y: number, m: number): { ymd: string; inMonth: boolean }[] {
  const first = new Date(Date.UTC(y, m, 1))
  const start = addDays(first.toISOString().slice(0, 10), -first.getUTCDay())
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const total = Math.ceil((first.getUTCDay() + days) / 7) * 7
  return Array.from({ length: total }, (_, i) => {
    const ymd = addDays(start, i)
    return { ymd, inMonth: utc(ymd).getUTCMonth() === m }
  })
}

const STYLE = {
  range:   { background: 'rgba(248,113,113,.22)', color: '#dc2626', fontWeight: 700 },
  holiday: { background: 'rgba(245,158,11,.24)', color: '#b45309', fontWeight: 700 },
  weekly:  { background: 'repeating-linear-gradient(135deg, rgba(107,114,128,.16) 0 4px, transparent 4px 8px)', color: '#6b7280' },
  off:     { boxShadow: 'inset 0 0 0 1px rgba(245,158,11,.6)' },
} as const

const inputCls = 'w-full px-3 py-2 bg-[#0d0f14] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] placeholder-[#6b7280] focus:outline-none focus:border-[#4f8ef7] transition-colors'
const labelCls = 'text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5'
const subCard  = 'rounded-xl border border-[#2a2f3d] p-4'

export default function ClosedDaysCalendar({ cfg, set, isAdmin, belowCalendar }: {
  cfg: Record<string, string>
  set: (key: string, value: string) => void
  isAdmin: boolean
  // Rendered under the calendar, in the same column (the weekly hours).
  belowCalendar?: ReactNode
}) {
  const { t, lang } = useI18n()
  const c = t.closedDays
  const locale = lang === 'es' ? 'es-US' : 'en-US'
  const today = localToday()

  const closed = useMemo(() => closedDaysFromSettings(cfg), [cfg])
  const [view, setView] = useState<View>('month')
  const [cursor, setCursor] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }))
  const [draft, setDraft] = useState<Draft | null>(null)
  // First click of a range: the next click on another day extends the draft.
  const [anchor, setAnchor] = useState<string | null>(null)
  const [focusHoliday, setFocusHoliday] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  const fmt = (ymd: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${ymd}T12:00:00.000Z`).toLocaleDateString(locale, { ...opts, timeZone: 'UTC' })
  const fmtRange = (from: string, to: string) => from === to
    ? fmt(from, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
    : `${fmt(from, { month: 'short', day: 'numeric' })} – ${fmt(to, { month: 'short', day: 'numeric', year: 'numeric' })}`
  const dayName = (k: string) => fmt(ymdOf(2026, 0, 4 + WEEK_KEYS.indexOf(k as typeof WEEK_KEYS[number])), { weekday: 'long' })
  const holidayName = (key: string) => t.staffAbsence.holidays[key] ?? key

  // What a reason line says for a closed day, in the CRM's language.
  function why(info: ClosedInfo): string {
    if (info.kind === 'range') return info.reason || c.legend.blocked
    if (info.kind === 'holiday') return holidayName(info.key)
    return c.weekly(dayName(info.key))
  }

  async function persist(values: Record<string, string>) {
    Object.entries(values).forEach(([k, v]) => set(k, v))
    setStatus('saving')
    try {
      const res = await fetch('/api/settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
      })
      if (!res.ok) throw new Error()
      setStatus('saved')
      setTimeout(() => setStatus(s => (s === 'saved' ? 'idle' : s)), 2000)
    } catch {
      setStatus('error')
    }
  }
  const saveRanges = (ranges: ClosedRange[]) => persist({ [CLOSED_SETTING.ranges]: serializeRanges(ranges) })

  // Bookings already on the draft's days, remembered per range.
  const draftKey = isAdmin && draft && draft.to >= draft.from ? `${draft.from}_${draft.to}` : ''
  const [bookedFor, setBookedFor] = useState<{ key: string; data: Booked | 'error' } | null>(null)
  useEffect(() => {
    if (!draftKey) return
    let cancelled = false
    const [from, to] = draftKey.split('_')
    const timer = setTimeout(() => {
      fetch(`/api/closed-days/conflicts?from=${from}&to=${to}`)
        .then(r => (r.ok ? r.json() : 'error'))
        .catch(() => 'error' as const)
        .then(data => { if (!cancelled) setBookedFor({ key: draftKey, data }) })
    }, 250)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [draftKey])
  const booked = bookedFor?.key === draftKey ? bookedFor.data : null
  const bookedLoading = !!draftKey && bookedFor?.key !== draftKey

  function clickDay(ymd: string) {
    if (!isAdmin) return
    setFocusHoliday(null)
    const existing = closed.ranges.find(r => ymd >= r.from && ymd <= r.to)
    if (anchor && draft && !draft.id && !existing) {
      const [from, to] = ymd < anchor ? [ymd, anchor] : [anchor, ymd]
      setDraft({ ...draft, from, to })
      setAnchor(null)
      return
    }
    if (existing) {
      setDraft({ id: existing.id, from: existing.from, to: existing.to, reason: existing.reason, showReason: existing.showReason })
      setAnchor(null)
      return
    }
    const holiday = holidaysOf(Number(ymd.slice(0, 4))).get(ymd)
    if (holiday && closed.holidays.includes(holiday)) {
      setDraft(null)
      setAnchor(null)
      setFocusHoliday(holiday)
      return
    }
    setDraft({ id: null, from: ymd, to: ymd, reason: '', showReason: true })
    setAnchor(ymd)
  }

  function commitDraft() {
    if (!draft || draft.to < draft.from) return
    const range: ClosedRange = { id: draft.id ?? newId(), from: draft.from, to: draft.to, reason: draft.reason.trim(), showReason: draft.showReason }
    const rest = closed.ranges.filter(r => r.id !== draft.id)
    saveRanges([...rest, range].sort((a, b) => a.from.localeCompare(b.from)))
    setDraft(null)
    setAnchor(null)
  }

  function removeRange(id: string) {
    saveRanges(closed.ranges.filter(r => r.id !== id))
    if (draft?.id === id) setDraft(null)
  }

  function toggleHoliday(key: string) {
    const on = closed.holidays.includes(key)
    const next = HOLIDAY_KEYS.filter(k => (k === key ? !on : closed.holidays.includes(k)))
    persist({ [CLOSED_SETTING.holidays]: next.join(',') })
  }

  function move(step: number) {
    if (view === 'year') { setCursor(cu => ({ ...cu, y: cu.y + step })); return }
    setCursor(cu => {
      const m = cu.m + step
      return { y: cu.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 }
    })
  }

  function goTo(ymd: string) {
    setCursor({ y: Number(ymd.slice(0, 4)), m: Number(ymd.slice(5, 7)) - 1 })
    setView('month')
  }

  function cellStyle(ymd: string): CSSProperties {
    const info = closedInfo(ymd, closed)
    let style: CSSProperties = {}
    if (info) style = { ...STYLE[info.kind] }
    else {
      const h = holidaysOf(Number(ymd.slice(0, 4))).get(ymd)
      if (h) style = { ...STYLE.off }
    }
    const inDraft = draft && ymd >= draft.from && ymd <= draft.to
    if (inDraft) style.boxShadow = 'inset 0 0 0 2px #4A3FB0'
    return style
  }

  function cellTitle(ymd: string): string {
    const info = closedInfo(ymd, closed)
    const date = fmt(ymd, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    if (info) return `${date} — ${why(info)}`
    const h = holidaysOf(Number(ymd.slice(0, 4))).get(ymd)
    return h ? `${date} — ${holidayName(h)} (${c.legend.off})` : date
  }

  const years = useMemo(() => {
    const y0 = Number(today.slice(0, 4))
    return Array.from({ length: 8 }, (_, i) => y0 - 2 + i)
  }, [today])

  const visibleRanges = closed.ranges.filter(r => showPast || r.to >= today)

  // ── Pieces ──────────────────────────────────────────────────────

  const monthView = (
    <div>
      <div className="grid grid-cols-7 gap-1 mb-1">
        {c.weekShort.map((d, i) => (
          <div key={d} className={`text-[10px] font-bold text-center uppercase tracking-wider ${closed.weeklyClosed.includes(WEEK_KEYS[i]) ? 'text-[#4b5563]' : 'text-[#6b7280]'}`}>{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {monthCells(cursor.y, cursor.m).map(({ ymd, inMonth }) => (
          <button
            key={ymd}
            type="button"
            title={cellTitle(ymd)}
            onClick={() => clickDay(ymd)}
            disabled={!isAdmin}
            className={`h-10 rounded-lg text-xs text-[#e8eaf0] flex items-center justify-center transition-colors ${isAdmin ? 'hover:bg-[#1e2330] cursor-pointer' : 'cursor-default'} ${inMonth ? '' : 'opacity-35'}`}
            style={cellStyle(ymd)}
          >
            <span className={ymd === today ? 'w-7 h-7 rounded-full bg-[#4f8ef7] text-white flex items-center justify-center font-bold' : ''}>
              {Number(ymd.slice(8, 10))}
            </span>
          </button>
        ))}
      </div>
      {isAdmin && <p className="text-[10px] text-[#6b7280] mt-3">{c.clickHint}</p>}
    </div>
  )

  const yearView = (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
      {Array.from({ length: 12 }, (_, m) => (
        <div key={m}>
          <button type="button" onClick={() => { setCursor({ y: cursor.y, m }); setView('month') }}
            className="text-[11px] font-bold text-[#e8eaf0] hover:text-[#4f8ef7] mb-1 capitalize">
            {fmt(ymdOf(cursor.y, m, 1), { month: 'long' })}
          </button>
          <div className="grid grid-cols-7 gap-px">
            {monthCells(cursor.y, m).map(({ ymd, inMonth }) => inMonth ? (
              <button key={ymd} type="button" title={cellTitle(ymd)} disabled={!isAdmin}
                onClick={() => { clickDay(ymd); setCursor({ y: cursor.y, m }); setView('month') }}
                className="h-5 rounded text-[9px] text-[#9ca3af] flex items-center justify-center"
                style={{ ...cellStyle(ymd), ...(ymd === today ? { outline: '1.5px solid #4A3FB0' } : {}) }}>
                {Number(ymd.slice(8, 10))}
              </button>
            ) : <span key={ymd} className="h-5" />)}
          </div>
        </div>
      ))}
    </div>
  )

  const rangeRow = (r: ClosedRange) => (
    <div key={r.id} className={`flex items-center gap-3 py-2 border-b border-[#2a2f3d] last:border-0 ${r.to < today ? 'opacity-50' : ''}`}>
      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: '#f87171' }} />
      <button type="button" onClick={() => goTo(r.from)} className="flex-1 min-w-0 text-left">
        <div className="text-xs font-semibold text-[#e8eaf0]">{fmtRange(r.from, r.to)} <span className="text-[#6b7280] font-normal">· {c.days(dayCount(r.from, r.to))}</span></div>
        <div className="text-[11px] text-[#6b7280] truncate">
          {r.reason || c.noReason}{r.reason && !r.showReason ? ` · ${c.hiddenReason}` : ''}
        </div>
      </button>
      {isAdmin && (
        <>
          <button type="button" title={c.editBlock} onClick={() => { goTo(r.from); setFocusHoliday(null); setDraft({ id: r.id, from: r.from, to: r.to, reason: r.reason, showReason: r.showReason }) }}
            className="p-1.5 rounded-lg text-[#6b7280] hover:text-[#4f8ef7] hover:bg-[#1e2330]"><Pencil size={13} /></button>
          <button type="button" title={c.remove} onClick={() => removeRange(r.id)}
            className="p-1.5 rounded-lg text-[#6b7280] hover:text-[#f87171] hover:bg-[#1e2330]"><Trash2 size={13} /></button>
        </>
      )}
    </div>
  )

  const listView = (
    <div className="space-y-5">
      <div>
        <div className="flex items-center justify-between mb-2">
          <div className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider">{c.blocks}</div>
          <label className="flex items-center gap-1.5 text-[11px] text-[#6b7280] cursor-pointer">
            <input type="checkbox" checked={showPast} onChange={e => setShowPast(e.target.checked)} /> {c.showPast}
          </label>
        </div>
        {visibleRanges.length === 0
          ? <p className="text-xs text-[#6b7280] italic">{c.noBlocks}</p>
          : visibleRanges.map(rangeRow)}
      </div>
      <div>
        <div className={labelCls}>{c.holidays} · {cursor.y}</div>
        {[...holidaysOf(cursor.y).entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ymd, key]) => (
          <div key={key} className="flex items-center gap-3 py-1.5">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: closed.holidays.includes(key) ? '#f59e0b' : 'transparent', boxShadow: 'inset 0 0 0 1.5px #f59e0b' }} />
            <span className={`text-xs flex-1 ${closed.holidays.includes(key) ? 'text-[#e8eaf0]' : 'text-[#6b7280] line-through'}`}>{holidayName(key)}</span>
            <span className="text-[11px] text-[#6b7280]">{fmt(ymd, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
          </div>
        ))}
      </div>
    </div>
  )

  const switchBtn = (on: boolean, onClick: () => void, disabled = false) => (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`w-10 h-5 rounded-full relative transition-colors shrink-0 disabled:opacity-50 ${on ? 'bg-[#4f8ef7]' : 'bg-[#2a2f3d]'}`}>
      <div className={`w-3.5 h-3.5 rounded-full bg-white absolute top-0.5 transition-all ${on ? 'left-5' : 'left-0.5'}`} />
    </button>
  )

  const draftEditor = draft && (
    <div className={subCard} style={{ boxShadow: 'inset 0 0 0 1px #4A3FB0' }}>
      <div className="text-xs font-bold text-[#e8eaf0] mb-3">{draft.id ? c.editBlock : c.newBlock}</div>
      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <label className={labelCls}>{c.from}</label>
          <input type="date" className={inputCls} value={draft.from}
            onChange={e => e.target.value && setDraft(d => d && ({ ...d, from: e.target.value, to: d.to < e.target.value ? e.target.value : d.to }))} />
        </div>
        <div>
          <label className={labelCls}>{c.to}</label>
          <input type="date" className={inputCls} value={draft.to} min={draft.from}
            onChange={e => e.target.value && setDraft(d => d && ({ ...d, to: e.target.value }))} />
        </div>
      </div>
      <div className="mb-3">
        <label className={labelCls}>{c.reason}</label>
        <input className={inputCls} value={draft.reason} maxLength={120} placeholder={c.reasonPh}
          onChange={e => setDraft(d => d && ({ ...d, reason: e.target.value }))} />
      </div>
      <label className="flex items-center gap-2 text-xs text-[#e8eaf0] mb-4 cursor-pointer">
        <input type="checkbox" checked={draft.showReason} onChange={e => setDraft(d => d && ({ ...d, showReason: e.target.checked }))} />
        {c.showReason}
      </label>

      <div className="mb-4 rounded-lg bg-[#0d0f14] border border-[#2a2f3d] p-3">
        <div className="text-[11px] font-bold text-[#e8eaf0] mb-1.5">{c.booked}</div>
        {bookedLoading ? (
          <p className="text-[11px] text-[#6b7280]">{c.bookedLoading}</p>
        ) : !booked || booked === 'error' ? (
          <p className="text-[11px] text-[#f87171]">{c.bookedError}</p>
        ) : booked.services.length === 0 && booked.requests.length === 0 ? (
          <p className="text-[11px] text-[#6b7280]">{c.bookedNone}</p>
        ) : (
          <>
            <ul className="space-y-1 max-h-40 overflow-y-auto">
              {booked.services.map(s => (
                <li key={s.id} className="text-[11px] text-[#e8eaf0]">
                  <b>#{s.number}</b> · {fmt(s.date, { month: 'short', day: 'numeric' })}{s.time ? ` ${s.time}` : ''} · {s.client}{s.unit ? ` · ${s.unit}` : ''} <span className="text-[#6b7280]">· {s.type}</span>
                </li>
              ))}
              {booked.requests.map(r => (
                <li key={r.id} className="text-[11px] text-[#e8eaf0]">
                  <b>{r.reference}</b> · {fmt(r.date, { month: 'short', day: 'numeric' })} · {r.client} · {r.unit} <span className="text-[#6b7280]">· {c.request}</span>
                </li>
              ))}
            </ul>
            <p className="text-[10px] text-[#f59e0b] mt-2">{c.bookedNote}</p>
          </>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" onClick={commitDraft} disabled={draft.to < draft.from}
          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#4f8ef7] hover:bg-[#3a7ee0] text-white disabled:opacity-50">
          {draft.id ? c.save : `${c.add} · ${c.days(dayCount(draft.from, draft.to))}`}
        </button>
        <button type="button" onClick={() => { setDraft(null); setAnchor(null) }}
          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#2a2f3d] text-[#e8eaf0] hover:bg-[#1e2330]">{c.cancel}</button>
        {draft.id && (
          <button type="button" onClick={() => removeRange(draft.id!)}
            className="ml-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg text-[#f87171] hover:bg-[#1e2330]">
            <Trash2 size={12} /> {c.remove}
          </button>
        )}
      </div>
    </div>
  )

  const weeklyOff = closed.weeklyClosed.map(dayName)

  return (
    <div className="@container min-w-0">
      <div className="flex items-start justify-between gap-3 mb-1">
        <div className="text-xs font-bold text-[#e8eaf0]">{c.title}</div>
        <div className="text-[11px] h-4">
          {status === 'saving' && <span className="flex items-center gap-1 text-[#6b7280]"><RotateCcw size={11} className="animate-spin" />{c.saving}</span>}
          {status === 'saved' && <span className="flex items-center gap-1 text-[#38d9a9]"><CheckCircle size={11} />{c.saved}</span>}
          {status === 'error' && <span className="text-[#f87171]">{c.saveError}</span>}
        </div>
      </div>
      <p className="text-[11px] text-[#6b7280] mb-4">{c.subtitle}</p>
      {!isAdmin && <p className="text-[11px] text-[#f59e0b] mb-3">{c.readOnly}</p>}

      {/* Side by side only when the card is wide enough; otherwise the side panel goes under. */}
      <div className="grid grid-cols-1 @[60rem]:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] gap-5 items-start">
        <div className="space-y-4 min-w-0">
        <div className={subCard}>
          {/* Toolbar */}
          <div className="flex items-center gap-2 flex-wrap mb-4">
            <button type="button" aria-label={c.prev} onClick={() => move(-1)} disabled={view === 'list'}
              className="p-1.5 rounded-lg border border-[#2a2f3d] text-[#e8eaf0] hover:bg-[#1e2330] disabled:opacity-40"><ChevronLeft size={14} /></button>
            {view === 'month' && (
              <select value={cursor.m} onChange={e => setCursor(cu => ({ ...cu, m: Number(e.target.value) }))}
                className="px-2 py-1.5 bg-[#0d0f14] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] capitalize focus:outline-none focus:border-[#4f8ef7]">
                {Array.from({ length: 12 }, (_, m) => <option key={m} value={m}>{fmt(ymdOf(2026, m, 1), { month: 'long' })}</option>)}
              </select>
            )}
            {view !== 'list' && (
              <select value={cursor.y} onChange={e => setCursor(cu => ({ ...cu, y: Number(e.target.value) }))}
                className="px-2 py-1.5 bg-[#0d0f14] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4f8ef7]">
                {(years.includes(cursor.y) ? years : [...years, cursor.y].sort()).map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            )}
            <button type="button" aria-label={c.next} onClick={() => move(1)} disabled={view === 'list'}
              className="p-1.5 rounded-lg border border-[#2a2f3d] text-[#e8eaf0] hover:bg-[#1e2330] disabled:opacity-40"><ChevronRight size={14} /></button>
            <button type="button" onClick={() => goTo(today)}
              className="px-2.5 py-1.5 rounded-lg border border-[#2a2f3d] text-xs text-[#e8eaf0] hover:bg-[#1e2330]">{c.today}</button>
            <div className="ml-auto flex rounded-lg border border-[#2a2f3d] overflow-hidden">
              {(['month', 'year', 'list'] as View[]).map(v => (
                <button key={v} type="button" onClick={() => setView(v)}
                  className={`px-2.5 py-1.5 text-xs font-semibold ${view === v ? 'bg-[#4f8ef7] text-white' : 'text-[#6b7280] hover:text-[#e8eaf0]'}`}>
                  {c.views[v]}
                </button>
              ))}
            </div>
          </div>

          {view === 'month' && <div className="text-sm font-bold text-[#e8eaf0] mb-3 capitalize">{fmt(ymdOf(cursor.y, cursor.m, 1), { month: 'long', year: 'numeric' })}</div>}
          {view === 'month' ? monthView : view === 'year' ? yearView : listView}

          {/* Legend */}
          {view !== 'list' && (
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-4 pt-3 border-t border-[#2a2f3d]">
              {(['range', 'holiday', 'weekly', 'off'] as const).map(k => (
                <span key={k} className="flex items-center gap-1.5 text-[10px] text-[#6b7280]">
                  <i className="w-3.5 h-3.5 rounded inline-block" style={STYLE[k]} />
                  {c.legend[k === 'range' ? 'blocked' : k]}
                </span>
              ))}
            </div>
          )}
        </div>
        {belowCalendar}
        </div>

        {/* Side panel */}
        <div className="space-y-4 min-w-0">
          {draftEditor}

          {focusHoliday && !draft && (
            <div className={subCard} style={{ boxShadow: 'inset 0 0 0 1px rgba(245,158,11,.6)' }}>
              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <div className="text-xs font-bold text-[#e8eaf0]">{holidayName(focusHoliday)}</div>
                  <div className="text-[11px] text-[#6b7280]">{c.holidays}</div>
                </div>
                {switchBtn(closed.holidays.includes(focusHoliday), () => toggleHoliday(focusHoliday), !isAdmin)}
              </div>
            </div>
          )}

          <div className={subCard}>
            <div className="flex items-start gap-3">
              <div className="flex-1">
                <div className="text-xs font-semibold text-[#e8eaf0]">{c.portalWeekly}</div>
                <div className="text-[11px] text-[#6b7280] mt-0.5">{c.portalWeeklyHint(weeklyOff.join(', '))}</div>
              </div>
              {switchBtn(closed.portalWeekly, () => persist({ [CLOSED_SETTING.portalWeekly]: String(!closed.portalWeekly) }), !isAdmin)}
            </div>
          </div>

          <div className={subCard}>
            <div className="text-xs font-bold text-[#e8eaf0] mb-0.5">{c.holidays}</div>
            <p className="text-[10px] text-[#6b7280] mb-3">{c.holidaysHint}</p>
            <div className="space-y-2">
              {[...holidaysOf(cursor.y).entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ymd, key]) => (
                <div key={key} className="flex items-center gap-3">
                  {switchBtn(closed.holidays.includes(key), () => toggleHoliday(key), !isAdmin)}
                  <button type="button" onClick={() => goTo(ymd)} className="flex-1 min-w-0 text-left">
                    <span className={`text-xs ${closed.holidays.includes(key) ? 'text-[#e8eaf0]' : 'text-[#6b7280]'}`}>{holidayName(key)}</span>
                  </button>
                  <span className="text-[10px] text-[#6b7280] shrink-0">{fmt(ymd, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</span>
                </div>
              ))}
            </div>
          </div>

          {view !== 'list' && (
            <div className={subCard}>
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs font-bold text-[#e8eaf0]">{c.blocks}</div>
                <label className="flex items-center gap-1.5 text-[11px] text-[#6b7280] cursor-pointer">
                  <input type="checkbox" checked={showPast} onChange={e => setShowPast(e.target.checked)} /> {c.showPast}
                </label>
              </div>
              {visibleRanges.length === 0
                ? <p className="text-[11px] text-[#6b7280] italic">{c.noBlocks}</p>
                : visibleRanges.map(rangeRow)}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
