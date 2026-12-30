'use client'

import { useEffect, useMemo, useState } from 'react'
import { Eye, Image as ImageIcon, RefreshCw, X } from 'lucide-react'
import { useSyncPoll } from '@/lib/useSyncPoll'
import { useI18n } from '@/lib/i18n'
import ErrorBanner from '@/components/ErrorBanner'
import ClosedDayNotice, { closedLines, confirmClosedDays, useClosedDays } from '@/components/ClosedDayNotice'
import DaySchedule from './DaySchedule'
import ClientNotesPanel from '@/components/ClientNotesPanel'
import { PortalRatings, PortalServiceChanges } from './PortalChangesAndRatings'

// Requests → Client Portal tab (admin). Unit turn requests clients send from
// the portal, and their reschedule / cancellation requests on confirmed
// services. Approving creates the service; nothing is on the calendar before.

type Row = {
  id: string
  reference: string
  groupId: string
  status: string
  portalStatusLabel: string
  clientName: string
  unit: string
  roomSize: string
  serviceType: string
  requestedDate: string
  requesterName: string
  requesterRole: string | null
  priceMode: string
  createdAt: string
  service: { id: string; number: number; status: string; date: string; time: string } | null
  pendingChange: { id: string; kind: string; newDate: string | null } | null
  photoCount: number
}

type Detail = {
  id: string
  reference: string
  status: string
  portalStatusLabel: string
  client: { id: string; name: string; address: string | null; propertyCode: string | null; management: string | null }
  requester: { name: string; email: string; phone: string | null; role: string | null }
  unit: string
  roomSize: string
  serviceType: string
  requestedDate: string
  unitNotes: string | null
  accessType: string
  accessDetail: string | null
  instructions: string | null
  priceMode: string
  suggestedPrice: { base: number; fee: number } | null
  infoQuestion: string | null
  proposed: { date: string; time: string | null; price: number | null; note: string | null } | null
  rejectReason: string | null
  today: string
  service: { id: string; number: number; status: string; date: string; time: string; total: number; invoiced: boolean } | null
  group: { id: string; reference: string; unit: string; status: string }[]
  changeRequests: { id: string; kind: string; status: string; reason: string; adminNote: string | null; newDate: string | null; createdAt: string; requesterName: string }[]
  events: { id: string; kind: string; actor: string; actorName: string; message: string | null; internal: boolean; emailTo: string | null; emailStatus: string | null; data: { subject?: string; reason?: string; summary?: string; reference?: string; unit?: string } | null; createdAt: string }[]
  photos: { id: string; contentType: string; fileName: string | null; thumb: string | null; full: string | null }[]
}

const STATUS_COLORS: Record<string, string> = {
  received: '#f59e0b',
  in_review: '#f59e0b',
  needs_info: '#4f8ef7',
  date_proposed: '#4f8ef7',
  approved: '#26BD97',
  rejected: '#f87171',
}

const JOYFUL_TURN = ['received', 'in_review']
const CLIENT_TURN = ['needs_info', 'date_proposed']
const OPEN = [...JOYFUL_TURN, ...CLIENT_TURN]

// MM-DD-YYYY, like the rest of the CRM.
function fmtYmd(ymd: string | null | undefined) {
  if (!ymd) return ''
  const [y, m, d] = ymd.slice(0, 10).split('-')
  return `${m}-${d}-${y}`
}

function fmtTime(hhmm: string | null | undefined) {
  if (!hhmm) return ''
  const [h, m] = hhmm.split(':').map(Number)
  const period = h < 12 ? 'AM' : 'PM'
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${period}`
}

function fmtStamp(iso: string) {
  const d = new Date(iso)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${mm}-${dd}-${d.getFullYear()} ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
}

const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

export function usePortalPendingCount() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let cancelled = false
    const check = async () => {
      try {
        const res = await fetch('/api/sync-status')
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled) setCount(data.portalRequestsPending || 0)
      } catch {}
    }
    check()
    const id = setInterval(check, 8000)
    return () => { cancelled = true; clearInterval(id) }
  }, [])
  return count
}

export default function PortalRequestsPanel() {
  const { t } = useI18n()
  const s = t.portalRequestsPanel
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'joyful' | 'client' | 'approved' | 'closed'>('joyful')
  const [view, setView] = useState<'requests' | 'changes' | 'ratings'>('requests')

  async function load() {
    try {
      const res = await fetch('/api/portal-requests')
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || s.loadError)
      setRows(Array.isArray(data) ? data : [])
      setLoadError(null)
    } catch (err) {
      setLoadError(err instanceof Error && err.message ? err.message : s.loadError)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { queueMicrotask(load) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useSyncPoll(['portalRequests'], load)

  const waitingOnJoyful = (r: Row) => JOYFUL_TURN.includes(r.status) || !!r.pendingChange
  const counts = useMemo(() => ({
    all: rows.length,
    joyful: rows.filter(waitingOnJoyful).length,
    client: rows.filter(r => CLIENT_TURN.includes(r.status)).length,
    approved: rows.filter(r => r.status === 'approved').length,
    closed: rows.filter(r => r.status === 'rejected').length,
  }), [rows])

  const filtered = rows.filter(r =>
    filter === 'all' ? true
      : filter === 'joyful' ? waitingOnJoyful(r)
      : filter === 'client' ? CLIENT_TURN.includes(r.status)
      : filter === 'approved' ? r.status === 'approved'
      : r.status === 'rejected')

  const viewSwitch = (
    <div className="flex gap-1.5 flex-wrap">
      {([['requests', s.viewRequests], ['changes', s.viewChanges], ['ratings', s.viewRatings]] as const).map(([k, label]) => (
        <button key={k} onClick={() => setView(k)} className="px-3 py-1.5 rounded-lg text-xs font-bold border transition-all"
          style={{ borderColor: view === k ? '#4A3FB0' : '#2a2f3d', background: view === k ? 'rgba(74,63,176,0.15)' : 'transparent', color: view === k ? '#7B72D8' : '#6b7280' }}>
          {label}
        </button>
      ))}
    </div>
  )
  if (view === 'changes') return <div className="space-y-4">{viewSwitch}<PortalServiceChanges onChanged={load} /></div>
  if (view === 'ratings') return <div className="space-y-4">{viewSwitch}<PortalRatings /></div>

  return (
    <div className="space-y-4">
      {viewSwitch}
      {loadError && <ErrorBanner message={loadError} onRetry={load} />}
      <p className="text-xs text-[#6b7280]">{s.subtitle}</p>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        {([
          { key: 'all', label: s.filterAll, value: counts.all, color: '#6b7280' },
          { key: 'joyful', label: s.filterJoyful, value: counts.joyful, color: '#f59e0b' },
          { key: 'client', label: s.filterClient, value: counts.client, color: '#4f8ef7' },
          { key: 'approved', label: s.filterApproved, value: counts.approved, color: '#26BD97' },
          { key: 'closed', label: s.filterClosed, value: counts.closed, color: '#f87171' },
        ] as const).map(card => (
          <button
            key={card.key}
            onClick={() => setFilter(card.key)}
            className="bg-[#161922] border rounded-xl px-4 py-3 flex items-center gap-3 text-left transition-all"
            style={{ borderColor: filter === card.key ? card.color : '#2a2f3d' }}
          >
            <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 text-sm font-bold"
              style={{ background: `${card.color}1a`, color: card.color }}>
              {card.value}
            </div>
            <div className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider">{card.label}</div>
          </button>
        ))}
      </div>

      <div className="bg-[#161922] border border-[#2a2f3d] rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#2a2f3d]">
              {[s.colDate, s.colRequest, s.colProperty, s.colService, s.colRequested, s.colStatus].map(h => (
                <th key={h} className="text-left text-[10px] font-bold uppercase tracking-wider px-3 py-2.5 text-[#6b7280] whitespace-nowrap">{h}</th>
              ))}
              <th className="px-3 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="text-center py-10 text-[#6b7280] text-xs">{s.loading}</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={7} className="text-center py-10 text-[#6b7280] text-xs">{rows.length === 0 ? s.empty : s.emptyFiltered}</td></tr>
            ) : filtered.map(r => {
              const color = STATUS_COLORS[r.status] || '#6b7280'
              return (
                <tr key={r.id} className="border-b border-[#2a2f3d]/50 hover:bg-white/[0.04] transition-colors cursor-pointer" onClick={() => setOpenId(r.id)}>
                  <td className="px-3 py-2.5 text-xs text-[#9ca3af] whitespace-nowrap">{fmtStamp(r.createdAt)}</td>
                  <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                    <div className="text-[#7B72D8] font-bold">{r.reference}</div>
                    <div className="text-[#6b7280]">{r.requesterName}</div>
                  </td>
                  <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                    <div className="text-[#e8eaf0] font-medium">{r.clientName}</div>
                    <div className="text-[#9ca3af]">{r.unit}</div>
                  </td>
                  <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                    <div className="text-[#e8eaf0]">{r.serviceType}</div>
                    <div className="text-[#6b7280]">
                      {r.roomSize}
                      {r.priceMode === 'manual' && OPEN.includes(r.status) && <span className="ml-1.5 text-[#f59e0b] font-bold">· {s.manualPrice}</span>}
                      {r.photoCount > 0 && <span className="ml-1.5 inline-flex items-center gap-0.5"><ImageIcon size={10} />{r.photoCount}</span>}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-[#e8eaf0] whitespace-nowrap">
                    {r.service ? <>{fmtYmd(r.service.date)} <span className="text-[#6b7280]">{fmtTime(r.service.time)}</span></> : fmtYmd(r.requestedDate)}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: `${color}20`, color }}>
                      {s.status[r.status] || r.status}
                    </span>
                    {r.pendingChange && (
                      <div className="text-[10px] font-bold text-[#f59e0b] mt-1">{s.changeRequested}</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <button title={s.colRequest} onClick={e => { e.stopPropagation(); setOpenId(r.id) }} className="text-[#6b7280] hover:text-[#4f8ef7] transition-colors">
                      <Eye size={14} />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {openId && <PortalRequestModal id={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  )
}

const inputCls = 'w-full bg-[#0d0f14] border border-[#2a2f3d] rounded-lg px-3 py-2 text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4A3FB0]'
const labelCls = 'block text-[10px] font-bold uppercase tracking-wider text-[#6b7280] mb-1'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className={labelCls}>{label}</div>
      <div className="text-xs text-[#e8eaf0] leading-relaxed whitespace-pre-wrap break-words">{children}</div>
    </div>
  )
}

function PortalRequestModal({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { t, lang } = useI18n()
  // Days Joyful doesn't work: warn, never block (Settings → Business Hours).
  const closedCfg = useClosedDays()
  const closedOk = (date: string | undefined) => !date || confirmClosedDays(closedLines([date], closedCfg, t, lang), t, 'date')
  const s = t.portalRequestsPanel
  const [d, setD] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState<'approve' | 'propose' | 'ask' | 'reject'>('approve')
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([])
  const [form, setForm] = useState({ date: '', time: '09:00', basePrice: '', additionalFee: '', numericKey: '', note: '', question: '', reason: '', staffIds: [] as string[] })
  const [change, setChange] = useState({ date: '', time: '', note: '' })

  async function load() {
    const res = await fetch(`/api/portal-requests/${id}`)
    const data = await res.json().catch(() => ({}))
    if (!res.ok) { setError(data.error || s.loadError); return }
    adopt(data)
  }

  function adopt(data: Detail) {
    setD(data)
    setForm(f => ({
      ...f,
      date: data.proposed?.date || data.requestedDate,
      time: data.proposed?.time || f.time,
      basePrice: data.suggestedPrice ? String(data.suggestedPrice.base) : data.proposed?.price != null ? String(data.proposed.price) : '',
      additionalFee: data.suggestedPrice ? String(data.suggestedPrice.fee) : '',
    }))
    const pending = data.changeRequests.find(c => c.status === 'pending')
    setChange({ date: pending?.newDate || '', time: data.service?.time || '', note: '' })
  }

  useEffect(() => { queueMicrotask(load) }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // The shared JOYFUL CLEANING account is added to every service anyway.
    type StaffRow = { id: string; name: string; status: string; email: string | null }
    fetch('/api/staff').then(r => r.ok ? r.json() : []).then((list: StaffRow[]) => {
      setStaff(list.filter(u => u.status === 'active' && !/joyful@joyfulcleaningservices\.com/i.test(u.email || '')).map(u => ({ id: u.id, name: u.name })))
    }).catch(() => {})
  }, [])

  async function act(body: Record<string, unknown>, confirmText?: string) {
    if (typeof body.date === 'string' && !closedOk(body.date)) return
    if (confirmText && !confirm(confirmText)) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/portal-requests/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || s.updateFailed); return }
      adopt(data)
      onChanged()
    } catch {
      setError(s.updateFailed)
    } finally {
      setSaving(false)
    }
  }

  async function resolveChange(changeId: string, kind: string, action: 'approve' | 'reject') {
    if (action === 'approve' && kind === 'reschedule' && !closedOk(change.date)) return
    if (action === 'approve' && !confirm(s.changeApproveConfirm(kind))) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/portal-change-requests/${changeId}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, date: change.date, time: change.time, note: change.note }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || s.updateFailed); return }
      await load()
      onChanged()
    } catch {
      setError(s.updateFailed)
    } finally {
      setSaving(false)
    }
  }

  const open = d ? OPEN.includes(d.status) : false
  const pendingChange = d?.changeRequests.find(c => c.status === 'pending')
  const failedEmails = d?.events.filter(e => e.kind === 'email' && e.emailStatus === 'failed').length ?? 0
  const priceNeeded = d?.priceMode === 'manual' || !d?.suggestedPrice
  const total = (Number(form.basePrice) || 0) + (Number(form.additionalFee) || 0)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-[#161922] border border-[#2a2f3d] rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between px-5 py-4 border-b border-[#2a2f3d] sticky top-0 bg-[#161922] z-10">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#7B72D8]">
              {t.portalRequestsPanel.tab} · {d?.reference ?? ''}
            </div>
            <div className="text-base font-bold text-[#e8eaf0] mt-0.5">
              {d ? `${d.client.name} · ${d.unit}` : s.loading}
            </div>
            {d && (
              <div className="text-[11px] text-[#6b7280] mt-0.5 flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: `${STATUS_COLORS[d.status]}20`, color: STATUS_COLORS[d.status] }}>
                  {s.status[d.status] || d.status}
                </span>
                <span>{s.clientStatus}: <b className="text-[#9ca3af]">{d.portalStatusLabel}</b></span>
              </div>
            )}
          </div>
          <button onClick={onClose} className="text-[#6b7280] hover:text-[#e8eaf0] transition-colors"><X size={18} /></button>
        </div>

        {!d ? (
          <div className="px-5 py-10 text-center text-xs text-[#6b7280]">{error || s.loading}</div>
        ) : (
          <div className="px-5 py-4 space-y-5">
            {error && <div className="text-xs text-[#f87171] bg-[#f87171]/10 border border-[#f87171]/30 rounded-lg px-3 py-2">{error}</div>}

            {pendingChange && (
              <div className="rounded-xl border border-[#f59e0b]/40 bg-[#f59e0b]/10 p-4 space-y-3">
                <div className="text-sm font-bold text-[#f59e0b]">{s.changeTitle(pendingChange.kind)}</div>
                {pendingChange.newDate && <div className="text-xs text-[#e8eaf0]">{s.changeTo(fmtYmd(pendingChange.newDate))}</div>}
                <Field label={s.changeReason}>{pendingChange.reason}</Field>
                {pendingChange.kind === 'reschedule' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className={labelCls}>{s.date}</label><input type="date" className={inputCls} value={change.date} onChange={e => setChange(c => ({ ...c, date: e.target.value }))} /><ClosedDayNotice dates={[change.date]} cfg={closedCfg} /></div>
                    <div><label className={labelCls}>{s.time}</label><input type="time" className={inputCls} value={change.time} onChange={e => setChange(c => ({ ...c, time: e.target.value }))} /></div>
                  </div>
                )}
                {pendingChange.kind === 'reschedule' && (
                  <DaySchedule date={change.date} clientId={d.client.id} excludeRequestId={d.id} excludeServiceId={d.service?.id} />
                )}
                <div><label className={labelCls}>{s.changeNote}</label><textarea rows={2} className={inputCls} value={change.note} onChange={e => setChange(c => ({ ...c, note: e.target.value }))} /></div>
                <div className="flex gap-2 flex-wrap">
                  <button disabled={saving} onClick={() => resolveChange(pendingChange.id, pendingChange.kind, 'approve')} className="px-4 py-2 rounded-lg text-xs font-bold bg-[#26BD97] text-white disabled:opacity-50">{s.changeApprove(pendingChange.kind)}</button>
                  <button disabled={saving} onClick={() => resolveChange(pendingChange.id, pendingChange.kind, 'reject')} className="px-4 py-2 rounded-lg text-xs font-bold border border-[#2a2f3d] text-[#9ca3af] disabled:opacity-50">{s.changeReject}</button>
                </div>
              </div>
            )}

            {d.service && (
              <div className="rounded-xl border border-[#26BD97]/40 bg-[#26BD97]/10 px-4 py-3 text-xs text-[#26BD97] font-bold">
                {s.serviceCreated(d.service.number, fmtYmd(d.service.date), fmtTime(d.service.time))} · {money(d.service.total)}
              </div>
            )}
            {d.service && <ClientNotesPanel serviceId={d.service.id} />}

            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <Field label={s.requestedBy}>
                {d.requester.name}{d.requester.role ? ` · ${d.requester.role}` : ''}
                <div className="text-[#9ca3af]">{d.requester.email}{d.requester.phone ? ` · ${d.requester.phone}` : ''}</div>
              </Field>
              <Field label={s.property}>{d.client.name}{d.client.management ? <div className="text-[#9ca3af]">{d.client.management}</div> : null}</Field>
              <Field label={s.unit}>{d.unit}</Field>
              <Field label={s.serviceType}>{d.serviceType}</Field>
              <Field label={s.roomSize}>{d.roomSize}</Field>
              <Field label={s.requestedDate}>{fmtYmd(d.requestedDate)}</Field>
              <Field label={s.access}>{d.accessType}{d.accessDetail ? ` — ${d.accessDetail}` : ''}</Field>
              {d.unitNotes && <Field label={s.unitNotes}>{d.unitNotes}</Field>}
              {d.instructions && <Field label={s.instructions}>{d.instructions}</Field>}
              {d.group.length > 1 && (
                <Field label={s.linked}>{d.group.filter(g => g.id !== d.id).map(g => `${g.reference} (${g.unit})`).join(', ')}</Field>
              )}
            </div>

            {d.photos.length > 0 && (
              <div>
                <div className={labelCls}>{s.photos}</div>
                <div className="flex gap-2 flex-wrap">
                  {d.photos.map(p => (
                    <a key={p.id} href={p.full || '#'} target="_blank" rel="noreferrer" className="w-20 h-20 rounded-lg overflow-hidden border border-[#2a2f3d] bg-[#0d0f14] flex items-center justify-center text-[10px] text-[#6b7280]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {p.thumb ? <img src={p.thumb} alt="" className="w-full h-full object-cover" /> : (p.fileName || 'HEIC')}
                    </a>
                  ))}
                </div>
              </div>
            )}

            {d.status === 'needs_info' && d.infoQuestion && (
              <div className="text-xs text-[#4f8ef7]">{s.infoAsked}: <span className="text-[#e8eaf0]">{d.infoQuestion}</span> — {s.waitingClient}</div>
            )}
            {d.status === 'date_proposed' && d.proposed && (
              <div className="text-xs text-[#4f8ef7]">{s.proposedSummary(fmtYmd(d.proposed.date), fmtTime(d.proposed.time))}{d.proposed.price != null ? ` · ${money(d.proposed.price)}` : ''} — {s.waitingClient}</div>
            )}

            {/* Same date as the form below, so trying another day updates it. */}
            {open && <DaySchedule date={form.date} clientId={d.client.id} excludeRequestId={d.id} />}

            {open && (
              <div className="rounded-xl border border-[#2a2f3d] p-4 space-y-3">
                <div className="flex gap-1.5 flex-wrap">
                  {([
                    ['approve', s.tabApprove], ['propose', s.tabPropose], ['ask', s.tabAsk], ['reject', s.tabReject],
                  ] as const).map(([k, label]) => (
                    <button key={k} onClick={() => setTab(k)} className="px-3 py-1.5 rounded-lg text-xs font-bold border transition-all"
                      style={{ borderColor: tab === k ? '#4A3FB0' : '#2a2f3d', background: tab === k ? 'rgba(74,63,176,0.15)' : 'transparent', color: tab === k ? '#7B72D8' : '#6b7280' }}>
                      {label}
                    </button>
                  ))}
                </div>

                {(tab === 'approve' || tab === 'propose') && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div><label className={labelCls}>{s.date}</label><input type="date" className={inputCls} value={form.date} min={d.today} onChange={set('date')} /><ClosedDayNotice dates={[form.date]} cfg={closedCfg} /></div>
                      <div><label className={labelCls}>{s.time}</label><input type="time" className={inputCls} value={form.time} onChange={set('time')} /></div>
                      <div><label className={labelCls}>{s.basePrice}</label><input type="number" min="0" step="0.01" className={inputCls} value={form.basePrice} onChange={set('basePrice')} /></div>
                      {tab === 'approve' && <div><label className={labelCls}>{s.additionalFee}</label><input type="number" min="0" step="0.01" className={inputCls} value={form.additionalFee} onChange={set('additionalFee')} /></div>}
                    </div>
                    <p className={`text-[11px] ${priceNeeded ? 'text-[#f59e0b]' : 'text-[#6b7280]'}`}>
                      {priceNeeded ? s.manualPriceHint : s.autoPrice(d.client.management || '')}
                      {tab === 'approve' && <> · {s.total}: <b className="text-[#e8eaf0]">{money(total)}</b></>}
                    </p>
                  </>
                )}

                {tab === 'approve' && (
                  <>
                    <div><label className={labelCls}>{s.numericKey}</label><input className={inputCls} value={form.numericKey} onChange={set('numericKey')} placeholder={d.accessDetail || ''} /></div>
                    {staff.length > 0 && (
                      <div>
                        <div className={labelCls}>{s.staff}</div>
                        <div className="flex gap-1.5 flex-wrap">
                          {staff.map(u => {
                            const on = form.staffIds.includes(u.id)
                            return (
                              <button key={u.id} type="button"
                                onClick={() => setForm(f => ({ ...f, staffIds: on ? f.staffIds.filter(x => x !== u.id) : [...f.staffIds, u.id] }))}
                                className="px-2.5 py-1 rounded-full text-[11px] font-bold border"
                                style={{ borderColor: on ? '#26BD97' : '#2a2f3d', color: on ? '#26BD97' : '#9ca3af', background: on ? 'rgba(38,189,151,0.12)' : 'transparent' }}>
                                {u.name}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                    <button disabled={saving || !form.date || !form.time || (priceNeeded && !form.basePrice)}
                      onClick={() => act({ action: 'approve', date: form.date, time: form.time, basePrice: form.basePrice, additionalFee: form.additionalFee, numericKey: form.numericKey, staffIds: form.staffIds }, s.approveConfirm(fmtYmd(form.date), fmtTime(form.time)))}
                      className="px-4 py-2 rounded-lg text-xs font-bold bg-[#26BD97] text-white disabled:opacity-50">{s.approveBtn}</button>
                  </>
                )}

                {tab === 'propose' && (
                  <>
                    <p className="text-[11px] text-[#6b7280]">{s.proposePriceHint}</p>
                    <div><label className={labelCls}>{s.note}</label><textarea rows={2} className={inputCls} value={form.note} onChange={set('note')} /></div>
                    <button disabled={saving || !form.date || !form.time || (priceNeeded && !form.basePrice)}
                      onClick={() => act({ action: 'propose_date', date: form.date, time: form.time, basePrice: priceNeeded || form.basePrice !== String(d.suggestedPrice?.base ?? '') ? form.basePrice : '', note: form.note })}
                      className="px-4 py-2 rounded-lg text-xs font-bold bg-[#4A3FB0] text-white disabled:opacity-50">{s.proposeBtn}</button>
                  </>
                )}

                {tab === 'ask' && (
                  <>
                    <div><label className={labelCls}>{s.question}</label><textarea rows={3} className={inputCls} value={form.question} onChange={set('question')} /></div>
                    <button disabled={saving || !form.question.trim()} onClick={() => act({ action: 'ask_info', question: form.question })}
                      className="px-4 py-2 rounded-lg text-xs font-bold bg-[#4A3FB0] text-white disabled:opacity-50">{s.askBtn}</button>
                  </>
                )}

                {tab === 'reject' && (
                  <>
                    <div><label className={labelCls}>{s.reason}</label><textarea rows={2} className={inputCls} value={form.reason} onChange={set('reason')} /></div>
                    <button disabled={saving} onClick={() => act({ action: 'reject', reason: form.reason }, s.rejectConfirm)}
                      className="px-4 py-2 rounded-lg text-xs font-bold bg-[#f87171] text-white disabled:opacity-50">{s.rejectBtn}</button>
                  </>
                )}
              </div>
            )}

            {d.changeRequests.some(c => c.status !== 'pending') && (
              <div>
                <div className={labelCls}>{s.changeHistory}</div>
                <div className="space-y-1">
                  {d.changeRequests.filter(c => c.status !== 'pending').map(c => (
                    <div key={c.id} className="text-xs text-[#9ca3af]">
                      {fmtStamp(c.createdAt)} · {s.changeTitle(c.kind)}{c.newDate ? ` (${fmtYmd(c.newDate)})` : ''} — <b className="text-[#e8eaf0]">{s.changeStatus[c.status] || c.status}</b>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-2">
                <div className={labelCls + ' mb-0'}>{s.history}</div>
                {failedEmails > 0 && (
                  <button disabled={saving} onClick={() => act({ action: 'retry_emails' })} className="flex items-center gap-1 text-[11px] font-bold text-[#f59e0b] disabled:opacity-50">
                    <RefreshCw size={11} />{s.retryEmails} ({failedEmails})
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {d.events.map(e => {
                  const isEmail = e.kind === 'email'
                  const emailColor = e.emailStatus === 'failed' ? '#f87171' : e.emailStatus === 'sent' ? '#26BD97' : '#6b7280'
                  return (
                    <div key={e.id} className="text-xs border-l-2 pl-3" style={{ borderColor: isEmail ? emailColor : '#4A3FB0' }}>
                      <div className="text-[#e8eaf0]">
                        {isEmail
                          ? <><span style={{ color: emailColor }} className="font-bold">{e.emailStatus === 'failed' ? s.emailFailed : e.emailStatus === 'sent' ? s.emailSent : s.emailSkipped}</span> · {e.data?.subject} <span className="text-[#6b7280]">→ {e.emailTo || '—'}{e.emailStatus === 'skipped' && e.data?.reason ? ` (${e.data.reason})` : ''}</span></>
                          : <><b>{s.event[e.kind] || e.kind}</b> · <span className="text-[#9ca3af]">{e.actorName}</span></>}
                      </div>
                      {e.kind === 'edited' && e.data?.summary && <div className="text-[#9ca3af] mt-0.5">{e.data.summary}</div>}
                      {e.kind === 'linked_deleted' && e.data?.reference && <div className="text-[#9ca3af] mt-0.5">{e.data.reference}{e.data.unit ? ` · ${e.data.unit}` : ''}</div>}
                      {e.message && <div className="text-[#9ca3af] whitespace-pre-wrap mt-0.5">“{e.message}”</div>}
                      <div className="text-[10px] text-[#6b7280] mt-0.5">{fmtStamp(e.createdAt)}</div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
