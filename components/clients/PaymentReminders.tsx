'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, BellRing, ExternalLink, Mail } from 'lucide-react'
import { useI18n } from '@/lib/i18n'
import { fetchJsonOrThrow } from '@/lib/fetchJson'
import { REPEAT_OPTIONS } from '@/lib/payment-reminders-core'

// The client's payment reminder emails, in the Invoices tab of the profile:
// on/off, the repeat after the one on the due date, each unpaid invoice with
// its next reminder (and a pause for that invoice alone), and what was sent.
// Each change saves at once. A change that makes the next run email the
// client about invoices already due asks first.

const CARD = 'bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden'
const CARD_HEAD = 'px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-3'
const TH = 'text-left text-[10px] font-bold uppercase tracking-wider px-3 py-2 text-[var(--muted)] whitespace-nowrap'
const TD = 'px-3 py-2 text-xs whitespace-nowrap'

type Scheduled = { id: string; invoiceNumber: string; dueDate: string; daysLate: number; balance: number; paused: boolean; dueNow: number | null; nextMilestone: number | null; nextDate: string | null }
type HistoryRow = { id: string; invoiceId: string; invoiceNumber: string; kind: string; status: string; milestone: number | null; toEmail: string | null; error: string | null; createdAt: string; sentAt: string | null; sentBy: string | null }
type Overview = {
  clientId: string; email: string | null; enabled: boolean; repeat: number | null
  globalActive: boolean; bcc: string | null; invoices: Scheduled[]; history: HistoryRow[]
}

const STATUS_COLORS: Record<string, string> = { sent: '#38d9a9', failed: '#f87171', sending: '#f59e0b', skipped: '#6b7280' }
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
function fmtYmd(ymd: string | null) {
  if (!ymd) return '—'
  const [y, m, d] = ymd.slice(0, 10).split('-')
  return `${m}-${d}-${y}`
}
function fmtStamp(iso: string) {
  const d = new Date(iso)
  return `${fmtYmd(d.toLocaleDateString('en-CA'))} ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
}

export default function PaymentReminders({ clientId, onOpenInvoice }: { clientId: string; onOpenInvoice?: (id: string) => void }) {
  const { t } = useI18n()
  const R = t.paymentReminders
  const [data, setData] = useState<Overview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await fetchJsonOrThrow(`/api/clients/${clientId}/payment-reminders`))
      setError(null)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : R.loadError)
    }
  }, [clientId, R.loadError])

  useEffect(() => { queueMicrotask(load) }, [load])

  // How many invoices the next run would email about under a repeat.
  async function dueNowUnder(repeat: number | null) {
    const res: { invoices: Scheduled[] } = await fetchJsonOrThrow(`/api/clients/${clientId}/payment-reminders?repeat=${repeat ?? ''}`)
    return res.invoices.filter(i => i.dueNow != null).length
  }

  async function save(change: { enabled?: boolean; repeat?: number | null }) {
    if (!data) return
    const enabled = change.enabled ?? data.enabled
    const repeat = change.repeat !== undefined ? change.repeat : data.repeat
    setBusy(true); setError(null)
    try {
      // Ask before a change that makes the next run email the client.
      if (enabled && data.email) {
        const before = data.enabled ? data.invoices.filter(i => i.dueNow != null).length : 0
        const after = await dueNowUnder(repeat)
        if (after > before && !confirm(R.confirmOn(after, data.email))) return
      }
      setData(await fetchJsonOrThrow(`/api/clients/${clientId}/payment-reminders`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(change),
      }))
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : R.saveError)
    } finally {
      setBusy(false)
    }
  }

  if (!data) {
    return (
      <div className={CARD}>
        <div className={CARD_HEAD}><span className="text-sm font-bold text-[var(--text)]">{R.title}</span></div>
        <div className="p-4">
          {error ? <div className="text-xs text-[#f87171]">{error}</div> : <div className="animate-pulse bg-[var(--surface2)] rounded-md h-4 w-2/3" />}
        </div>
      </div>
    )
  }

  // Stops or resumes the reminders of one invoice. Resuming one that is
  // already due asks first: the next run would email about it.
  async function setPaused(inv: Scheduled, paused: boolean) {
    if (!data) return
    if (!paused && data.enabled && data.email && inv.daysLate >= 0 && !confirm(R.confirmResume(inv.invoiceNumber, data.email))) return
    setBusy(true); setError(null)
    try {
      await fetchJsonOrThrow(`/api/invoices/${inv.id}/reminders`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused }),
      })
      await load()
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : R.saveError)
    } finally {
      setBusy(false)
    }
  }

  const on = data.enabled

  return (
    <div className={CARD}>
      <div className={CARD_HEAD}>
        <div className="flex items-center gap-2 min-w-0">
          <BellRing size={14} className="text-[var(--accent)] shrink-0" />
          <span className="text-sm font-bold text-[var(--text)]">{R.title}</span>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label={R.toggle} title={R.toggle} disabled={busy}
          onClick={() => save({ enabled: !on })}
          className={`relative w-10 h-6 rounded-full transition-colors shrink-0 disabled:opacity-60 ${on ? 'bg-[var(--accent)]' : 'bg-[var(--border2)]'}`}>
          <span className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${on ? 'translate-x-4' : ''}`} />
        </button>
      </div>

      <div className="p-4 space-y-4">
        <p className="text-[11px] text-[var(--muted)]">{R.hint}</p>

        {!data.email && <Note color="#f59e0b">{R.noEmail}</Note>}
        {on && !data.globalActive && <Note color="#f59e0b">{R.paused}</Note>}
        {error && <Note color="#f87171">{error}</Note>}

        <div className={`grid gap-4 sm:grid-cols-[1fr_auto] items-end ${on ? '' : 'opacity-60'}`}>
          <div>
            <div className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider mb-1.5">{R.first}</div>
            <div className="text-xs text-[var(--text)]">{R.firstOnDue}</div>
            <div className="text-[11px] text-[var(--muted)] mt-0.5">{R.firstOnDueHint}</div>
          </div>
          <div>
            <div className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider mb-1.5">{R.repeat}</div>
            <select value={data.repeat ?? ''} disabled={busy} onChange={e => save({ repeat: e.target.value ? Number(e.target.value) : null })}
              className="px-3 py-1.5 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]">
              <option value="">{R.repeatNone}</option>
              {REPEAT_OPTIONS.map(n => <option key={n} value={n}>{R.repeatEvery(n)}</option>)}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
          <span className="flex items-center gap-1.5 min-w-0">
            <Mail size={12} className="shrink-0" />
            <span className="truncate">{data.email ? R.sendsTo(data.email) : R.noEmail}{data.email && data.bcc ? ` · ${R.bccTo(data.bcc)}` : ''}</span>
          </span>
          <a href={`/api/clients/${clientId}/payment-reminders?preview=1`} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline">
            <ExternalLink size={11} />{R.preview}
          </a>
        </div>
      </div>

      <div className="border-t border-[var(--border)]">
        <div className="px-4 pt-3 pb-1 text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider">{R.openTitle}</div>
        {data.invoices.length === 0 ? <div className="px-4 pb-4 text-xs text-[var(--muted)]">{R.noOpen}</div> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className={TH}>{R.cols.invoice}</th>
                  <th className={TH}>{R.cols.due}</th>
                  <th className={`${TH} text-right`}>{R.cols.balance}</th>
                  <th className={TH}>{R.cols.reminder}</th>
                </tr>
              </thead>
              <tbody>
                {data.invoices.map(i => (
                  <tr key={i.id} onClick={onOpenInvoice ? () => onOpenInvoice(i.id) : undefined}
                    className={`border-b border-[var(--border)] last:border-0 ${onOpenInvoice ? 'hover:bg-[var(--surface2)] cursor-pointer' : ''}`}>
                    <td className={`${TD} text-[var(--accent)] font-semibold`}>{i.invoiceNumber}</td>
                    <td className={TD}>
                      <span className="text-[var(--text)]">{fmtYmd(i.dueDate)}</span>{' '}
                      <span className={i.daysLate > 0 ? 'text-[#f87171]' : 'text-[var(--muted)]'}>· {R.daysLate(i.daysLate)}</span>
                    </td>
                    <td className={`${TD} text-right font-semibold text-[var(--text)]`}>{money(i.balance)}</td>
                    <td className={TD}>
                      <div className="flex items-center justify-between gap-3">
                        {!on ? <span className="text-[var(--muted)]">{R.off}</span>
                          : i.paused ? <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[rgba(107,114,128,0.18)] text-[#9ca3af]">{R.pausedInvoice}</span>
                          : i.dueNow != null ? <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[rgba(245,158,11,0.15)] text-[#f59e0b]">{R.dueNow}</span>
                          : i.nextDate ? <span className="text-[var(--text)]">{R.nextOn(fmtYmd(i.nextDate))} <span className="text-[var(--muted)]">· {R.milestone(i.nextMilestone)}</span></span>
                          : <span className="text-[var(--muted)]">{R.noneLeft}</span>}
                        {on && (
                          <button type="button" disabled={busy} onClick={e => { e.stopPropagation(); setPaused(i, !i.paused) }}
                            className="text-[11px] font-semibold text-[var(--accent)] hover:underline disabled:opacity-50">
                            {i.paused ? R.resume : R.pause}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="border-t border-[var(--border)]">
        <div className="px-4 pt-3 pb-1 text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider">{R.historyTitle}</div>
        <ReminderHistory rows={data.history} showInvoice />
      </div>
    </div>
  )
}

function Note({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-xs rounded-lg px-3 py-2 border" style={{ color, borderColor: `${color}40`, backgroundColor: `${color}12` }}>
      <AlertTriangle size={13} className="shrink-0 mt-px" /><span>{children}</span>
    </div>
  )
}

// What was sent: shared with the invoice's own reminders section.
export function ReminderHistory({ rows, showInvoice = false }: { rows: HistoryRow[]; showInvoice?: boolean }) {
  const { t } = useI18n()
  const R = t.paymentReminders
  if (rows.length === 0) return <div className="px-4 pb-4 text-xs text-[var(--muted)]">{R.historyEmpty}</div>
  return (
    <div className="divide-y divide-[var(--border)]">
      {rows.map(r => {
        const color = STATUS_COLORS[r.status] ?? '#6b7280'
        return (
          <div key={r.id} className="px-4 py-2 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs text-[var(--text)]">
                {showInvoice && <span className="font-semibold text-[var(--accent)]">{r.invoiceNumber} · </span>}
                {R.milestone(r.kind === 'manual' ? null : r.milestone)}{r.sentBy ? ` · ${r.sentBy}` : ''}
              </div>
              <div className="text-[10px] text-[var(--muted)] truncate">
                {fmtStamp(r.sentAt ?? r.createdAt)}{r.toEmail ? ` · ${r.toEmail}` : ''}
              </div>
              {r.status === 'failed' && r.error && <div className="text-[10px] text-[#f87171] mt-0.5 break-words">{r.error}</div>}
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap shrink-0" style={{ backgroundColor: `${color}1f`, color }}>
              {R.status[r.status] ?? r.status}
            </span>
          </div>
        )
      })}
    </div>
  )
}

// ─── In the invoice ─────────────────────────────────────────────────────────
type InvoiceOverview = {
  invoiceId: string; canSend: boolean; email: string | null; clientEnabled: boolean; paused: boolean; globalActive: boolean
  schedule: Scheduled | null; history: HistoryRow[]
}

// The invoice's reminders: whether automatic ones are on, when the next goes
// out, "Send reminder now", and what was sent. Admins only — for anyone else
// the API answers 403 and this shows nothing.
export function InvoiceReminders({ invoiceId }: { invoiceId: string }) {
  const { t } = useI18n()
  const R = t.paymentReminders
  const [data, setData] = useState<InvoiceOverview | null>(null)
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    let alive = true
    fetch(`/api/invoices/${invoiceId}/reminders`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive) setData(d) })
      .catch(() => {})
    return () => { alive = false }
  }, [invoiceId])

  async function sendNow() {
    if (!data?.email || !confirm(R.confirmSend(data.email))) return
    setSending(true); setMessage(null)
    try {
      const next = await fetchJsonOrThrow(`/api/invoices/${invoiceId}/reminders`, { method: 'POST' })
      setData(next)
      setMessage({ ok: true, text: R.sentOk(data.email) })
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error && err.message ? err.message : R.saveError })
    } finally {
      setSending(false)
    }
  }

  async function setPaused(paused: boolean) {
    if (!data) return
    const s = data.schedule
    if (!paused && data.email && s && s.daysLate >= 0 && !confirm(R.confirmResume(s.invoiceNumber, data.email))) return
    setSending(true); setMessage(null)
    try {
      setData(await fetchJsonOrThrow(`/api/invoices/${invoiceId}/reminders`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused }),
      }))
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error && err.message ? err.message : R.saveError })
    } finally {
      setSending(false)
    }
  }

  if (!data) return null
  const s = data.schedule
  const next = !data.clientEnabled || !s || data.paused ? null
    : s.dueNow != null ? R.dueNow
    : s.nextDate ? `${R.nextOn(fmtYmd(s.nextDate))} · ${R.milestone(s.nextMilestone)}`
    : R.noneLeft

  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-2">
        <label className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider">{R.title}</label>
        {data.canSend && (
          <button type="button" onClick={sendNow} disabled={sending}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--accent)] text-xs font-semibold text-[var(--accent)] hover:bg-[rgba(74,63,176,0.12)] transition-all disabled:opacity-50">
            <Mail size={12} />{sending ? R.sending : R.sendNow}
          </button>
        )}
      </div>
      <div className="bg-[#1e2330] rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 text-[11px] text-[var(--muted)] space-y-1">
          <div className="flex items-center justify-between gap-3">
            <span>{!data.clientEnabled ? R.autoOff : data.paused ? R.autoPausedInvoice : R.autoOn}{next ? ` ${next}.` : ''}</span>
            {data.clientEnabled && (
              <button type="button" disabled={sending} onClick={() => setPaused(!data.paused)}
                className="shrink-0 text-[11px] font-semibold text-[var(--accent)] hover:underline disabled:opacity-50">
                {data.paused ? R.resume : R.pause}
              </button>
            )}
          </div>
          {data.clientEnabled && !data.globalActive && <div className="text-[#f59e0b]">{R.paused}</div>}
          {!data.canSend && <div>{R.cannotSend}</div>}
          {message && <div className={message.ok ? 'text-[#38d9a9]' : 'text-[#f87171]'}>{message.text}</div>}
        </div>
        {data.history.length > 0 && <div className="border-t border-[#2a2f3d] pt-1"><ReminderHistory rows={data.history} /></div>}
      </div>
    </div>
  )
}
