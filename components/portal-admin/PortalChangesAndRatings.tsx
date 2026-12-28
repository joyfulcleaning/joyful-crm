'use client'

import { useEffect, useState } from 'react'
import { Star } from 'lucide-react'
import { useSyncPoll } from '@/lib/useSyncPoll'
import { useI18n } from '@/lib/i18n'
import ErrorBanner from '@/components/ErrorBanner'
import ClosedDayNotice, { closedLines, confirmClosedDays, useClosedDays } from '@/components/ClosedDayNotice'
import DaySchedule from './DaySchedule'

// Requests → Client Portal: reschedule / cancellation requests on services
// Joyful scheduled in the CRM (no portal request behind them), and client
// ratings of completed services.

type Change = {
  id: string; kind: string; status: string; reason: string; adminNote: string | null; newDate: string | null
  createdAt: string; requesterName: string; clientId: string; clientName: string
  service: { id: string; number: number; date: string; time: string; type: string; unit: string | null; status: string }
}

type Rating = {
  id: string; stars: number; comment: string | null; raterName: string; createdAt: string
  clientName: string; serviceNumber: number; serviceDate: string; serviceType: string; unit: string | null
}

const fmtYmd = (ymd: string | null) => { if (!ymd) return ''; const [y, m, d] = ymd.split('-'); return `${m}-${d}-${y}` }
const fmtTime = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); if (Number.isNaN(h)) return hhmm; return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
const inputCls = 'w-full bg-[#0d0f14] border border-[#2a2f3d] rounded-lg px-3 py-2 text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4A3FB0]'

export function PortalServiceChanges({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n()
  const s = t.portalRequestsPanel
  const [rows, setRows] = useState<Change[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    try {
      const res = await fetch('/api/portal-change-requests')
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || s.loadError)
      setRows(data)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : s.loadError)
    }
  }
  useEffect(() => { queueMicrotask(load) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useSyncPoll(['portalRequests'], load)

  if (error) return <ErrorBanner message={error} onRetry={load} />
  if (!rows) return <div className="text-xs text-[#6b7280] py-6 text-center">{s.loading}</div>
  if (rows.length === 0) return <div className="text-xs text-[#6b7280] py-10 text-center bg-[#161922] border border-[#2a2f3d] rounded-xl">{s.changesEmpty}</div>
  return (
    <div className="space-y-2">
      <p className="text-xs text-[#6b7280]">{s.changesSubtitle}</p>
      {rows.map(c => <ChangeCard key={c.id} c={c} onDone={() => { load(); onChanged() }} />)}
    </div>
  )
}

function ChangeCard({ c, onDone }: { c: Change; onDone: () => void }) {
  const { t, lang } = useI18n()
  const s = t.portalRequestsPanel
  // Days Joyful doesn't work: warn, never block (Settings → Business Hours).
  const closedCfg = useClosedDays()
  const [date, setDate] = useState(c.newDate || c.service.date)
  const [time, setTime] = useState(c.service.time)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = c.status === 'pending'

  async function resolve(action: 'approve' | 'reject') {
    if (action === 'approve' && c.kind === 'reschedule' && !confirmClosedDays(closedLines([date], closedCfg, t, lang), t, 'date')) return
    if (action === 'approve' && !confirm(s.changeApproveConfirm(c.kind))) return
    setSaving(true); setError(null)
    try {
      const res = await fetch(`/api/portal-change-requests/${c.id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, date, time, note }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || s.updateFailed); return }
      onDone()
    } catch {
      setError(s.updateFailed)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`rounded-xl border p-4 space-y-2 ${pending ? 'border-[#f59e0b]/40 bg-[#f59e0b]/10' : 'border-[#2a2f3d] bg-[#161922]'}`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className={`text-sm font-bold ${pending ? 'text-[#f59e0b]' : 'text-[#e8eaf0]'}`}>{s.changeTitle(c.kind)}</div>
          <div className="text-xs text-[#e8eaf0] mt-0.5">#{c.service.number} · {c.service.type} · {c.clientName}{c.service.unit ? ` · ${c.service.unit}` : ''}</div>
          <div className="text-[11px] text-[#9ca3af]">{fmtYmd(c.service.date)} {fmtTime(c.service.time)}{c.newDate ? ` → ${s.changeTo(fmtYmd(c.newDate))}` : ''} · {c.requesterName}</div>
        </div>
        {!pending && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/5 text-[#9ca3af]">{s.changeStatus[c.status] || c.status}</span>}
      </div>
      <div className="text-xs text-[#9ca3af] whitespace-pre-wrap">“{c.reason}”</div>
      {pending && (
        <>
          {c.kind === 'reschedule' && (
            <div className="grid grid-cols-2 gap-3">
              <input type="date" className={inputCls} value={date} onChange={e => setDate(e.target.value)} aria-label={s.date} />
              <input type="time" className={inputCls} value={time} onChange={e => setTime(e.target.value)} aria-label={s.time} />
            </div>
          )}
          {c.kind === 'reschedule' && (
            <ClosedDayNotice dates={[date]} cfg={closedCfg} />
          )}
          {c.kind === 'reschedule' && <DaySchedule date={date} clientId={c.clientId} excludeServiceId={c.service.id} />}
          <textarea rows={2} className={inputCls} placeholder={s.changeNote} value={note} onChange={e => setNote(e.target.value)} />
          {error && <div className="text-xs text-[#f87171]">{error}</div>}
          <div className="flex gap-2 flex-wrap">
            <button disabled={saving} onClick={() => resolve('approve')} className="px-4 py-2 rounded-lg text-xs font-bold bg-[#26BD97] text-white disabled:opacity-50">{s.changeApprove(c.kind)}</button>
            <button disabled={saving} onClick={() => resolve('reject')} className="px-4 py-2 rounded-lg text-xs font-bold border border-[#2a2f3d] text-[#9ca3af] disabled:opacity-50">{s.changeReject}</button>
          </div>
        </>
      )}
    </div>
  )
}

export function PortalRatings() {
  const { t } = useI18n()
  const s = t.portalRequestsPanel
  const [rows, setRows] = useState<Rating[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    try {
      const res = await fetch('/api/portal-ratings')
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || s.loadError)
      setRows(data)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : s.loadError)
    }
  }
  useEffect(() => { queueMicrotask(load) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <ErrorBanner message={error} onRetry={load} />
  if (!rows) return <div className="text-xs text-[#6b7280] py-6 text-center">{s.loading}</div>
  if (rows.length === 0) return <div className="text-xs text-[#6b7280] py-10 text-center bg-[#161922] border border-[#2a2f3d] rounded-xl">{s.ratingsEmpty}</div>
  const avg = rows.reduce((a, r) => a + r.stars, 0) / rows.length
  return (
    <div className="space-y-3">
      <p className="text-xs text-[#6b7280]">{s.ratingsSummary(rows.length, avg.toFixed(1))}</p>
      <div className="bg-[#161922] border border-[#2a2f3d] rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <tbody>
            {rows.map(r => (
              <tr key={r.id} className="border-b border-[#2a2f3d]/50 align-top">
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <div className="flex gap-0.5">{[1, 2, 3, 4, 5].map(n => <Star key={n} size={12} className={n <= r.stars ? 'text-[#f59e0b] fill-[#f59e0b]' : 'text-[#3a3f4d]'} />)}</div>
                  <div className="text-[10px] text-[#6b7280] mt-1">{fmtYmd(r.createdAt.slice(0, 10))}</div>
                </td>
                <td className="px-3 py-2.5 text-xs">
                  <div className="text-[#e8eaf0] font-medium">#{r.serviceNumber} · {r.serviceType} · {r.clientName}{r.unit ? ` · ${r.unit}` : ''}</div>
                  <div className="text-[#6b7280]">{fmtYmd(r.serviceDate)} · {r.raterName}</div>
                  {r.comment && <div className="text-[#9ca3af] mt-1 whitespace-pre-wrap">“{r.comment}”</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
