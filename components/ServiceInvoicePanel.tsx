'use client'

import { useEffect, useState } from 'react'
import { Receipt, FileText, Check, Loader2, Mail, MessageSquare, Share2 } from 'lucide-react'
import { computeInvoiceAmounts } from '@/lib/invoice-amounts'

// Invoice one Private Customer service straight from its detail view, without
// going through Finances → Generate Invoices (which still works as before).
// The invoice goes through POST /api/invoices, so the server rules are the
// same: only completed services, never the same service twice.

const PAYMENT_METHODS: { v: string; label: string }[] = [
  { v: 'cash', label: 'Cash' },
  { v: 'zelle', label: 'Zelle' },
  { v: 'venmo', label: 'Venmo' },
  { v: 'paypal', label: 'PayPal' },
  { v: 'cashapp', label: 'Cash App' },
  { v: 'check', label: 'Check' },
  { v: 'ach', label: 'ACH' },
  { v: 'card', label: 'Card' },
  { v: 'credit_card', label: 'Credit Card' },
  { v: 'eft', label: 'EFT' },
]

const PAYMENT_TERMS = [
  { label: 'Due on Receipt', days: 0 },
  { label: 'Net 7', days: 7 },
  { label: 'Net 15', days: 15 },
  { label: 'Net 30', days: 30 },
]

const isCardMethod = (m?: string | null) => m === 'card' || m === 'credit_card'

const STATUS_COLORS: Record<string, string> = {
  draft: '#9ca3af',
  sent: '#4f8ef7',
  paid: '#38d9a9',
  partial: '#f59e0b',
  overdue: '#f87171',
}

interface InvoiceInfo {
  invoice: { id: string; invoiceNumber: string; status: string } | null
  isPrivateCustomer: boolean
  client: {
    id: string
    name: string
    email: string | null
    phone: string | null
    paymentTermsDays: number | null
    defaultTaxRate: number | null
    defaultPaymentMethod: string | null
  } | null
  nextInvoiceNumber: string
  cardFeeRate: number
}

interface ServiceLike {
  id: string
  status?: string
  type?: string
  serviceDate?: string
  basePrice?: number | string | null
  additionalFee?: number | string | null
  total?: number | string | null
}

interface Props {
  service: ServiceLike
  onOpenInvoice: (invoice: unknown) => void
}

function todayNY() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
}

function addDays(ymd: string, days: number) {
  const d = new Date(ymd + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().split('T')[0]
}

function mdY(raw?: string) {
  if (!raw) return ''
  const [y, m, d] = raw.split('T')[0].split('-')
  return `${m}-${d}-${y}`
}

const labelCls = 'text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1'
const inputCls = 'w-full px-3 py-2 bg-[var(--surface)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent)]'

export default function ServiceInvoicePanel({ service, onOpenInvoice }: Props) {
  const [info, setInfo] = useState<InvoiceInfo | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')

  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [issuedAt, setIssuedAt] = useState(todayNY())
  const [termsDays, setTermsDays] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [taxRate, setTaxRate] = useState('')
  const [cardFeeOn, setCardFeeOn] = useState(false)
  const [cardFeeRate, setCardFeeRate] = useState('3')
  const [tip, setTip] = useState('')
  const [notes, setNotes] = useState('')
  const [payLinkProvider, setPayLinkProvider] = useState<'none' | 'stripe' | 'square'>('none')

  // Sending: email goes out from the server; text and share hand a message
  // with a no-login PDF link to Messages / the share sheet.
  const [sendBusy, setSendBusy] = useState<'email' | 'sms' | 'share' | null>(null)
  const [emailConfirm, setEmailConfirm] = useState(false)
  const [note, setNote] = useState('')

  const [reloadKey, setReloadKey] = useState(0)
  const serviceId = service?.id
  const serviceStatus = service?.status

  // Reloads when the status changes too, so marking it completed enables the button.
  useEffect(() => {
    if (!serviceId) return
    let cancelled = false
    fetch(`/api/services/${serviceId}/invoice`)
      .then(r => (r.ok ? r.json() : null))
      .then((d: InvoiceInfo | null) => { if (!cancelled) setInfo(d) })
      .catch(() => { if (!cancelled) setInfo(null) })
    return () => { cancelled = true }
  }, [serviceId, serviceStatus, reloadKey])

  function openForm() {
    if (!info) return
    const c = info.client
    const today = todayNY()
    const days = c?.paymentTermsDays
    setInvoiceNumber(info.nextInvoiceNumber)
    setIssuedAt(today)
    setTermsDays(days != null ? String(days) : '')
    setDueDate(days != null ? addDays(today, days) : '')
    setPaymentMethod(c?.defaultPaymentMethod || '')
    setTaxRate(c?.defaultTaxRate != null ? String(c.defaultTaxRate) : '')
    setCardFeeOn(isCardMethod(c?.defaultPaymentMethod))
    setCardFeeRate(String(info.cardFeeRate))
    setTip('')
    setNotes('')
    setPayLinkProvider('none')
    setError('')
    setNote('')
    setFormOpen(true)
  }

  function changeTerms(v: string) {
    setTermsDays(v)
    if (v !== '') setDueDate(addDays(issuedAt || todayNY(), Number(v)))
  }

  function changeIssued(v: string) {
    setIssuedAt(v)
    if (termsDays !== '' && v) setDueDate(addDays(v, Number(termsDays)))
  }

  function changeMethod(v: string) {
    setPaymentMethod(v)
    setCardFeeOn(isCardMethod(v))
  }

  async function openInvoice(id: string) {
    setOpening(true)
    try {
      const res = await fetch(`/api/invoices/${id}`)
      if (!res.ok) throw new Error()
      onOpenInvoice(await res.json())
    } catch {
      setError('Could not open the invoice.')
    } finally {
      setOpening(false)
    }
  }

  const base = Number(service?.basePrice || 0)
  const fee = Number(service?.additionalFee || 0)
  const amounts = computeInvoiceAmounts({
    subtotal: base,
    additionalFees: fee,
    taxRate: parseFloat(taxRate) || 0,
    cardFeeRate: cardFeeOn ? (parseFloat(cardFeeRate) || 0) : 0,
    tipAmount: parseFloat(tip) || 0,
  })

  async function create() {
    if (!info?.client) return
    const number = invoiceNumber.trim()
    if (!number) { setError('Enter an invoice number.'); return }
    setBusy(true)
    setError('')
    const serviceDate = String(service.serviceDate || '').split('T')[0]
    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceNumber: number,
          invoiceMode: number === info.nextInvoiceNumber ? 'auto' : 'manual',
          clientId: info.client.id,
          issuedAt: issuedAt || todayNY(),
          periodFrom: serviceDate,
          periodTo: serviceDate,
          subtotal: base,
          additionalFees: fee,
          taxRate: parseFloat(taxRate) || 0,
          cardFeeRate: cardFeeOn ? (parseFloat(cardFeeRate) || 0) : 0,
          tipAmount: parseFloat(tip) || 0,
          paymentMethod: paymentMethod || null,
          status: 'draft',
          dueDate: dueDate || null,
          notes,
          items: [{
            description: `${service.type} - ${info.client.name} (${mdY(serviceDate)})`,
            quantity: 1,
            unitPrice: Number(service.total),
            total: Number(service.total),
            serviceId: service.id,
          }],
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Failed to create the invoice.')
      }
      const created = await res.json()
      let msg = `Invoice ${created.invoiceNumber} created — send it below.`
      if (payLinkProvider !== 'none') {
        // A failed link isn't a failed invoice: it stays created either way.
        const linkRes = await fetch(`/api/invoices/${created.id}/payment-link`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: payLinkProvider }),
        }).catch(() => null)
        if (!linkRes?.ok) {
          const err = await linkRes?.json().catch(() => ({}))
          msg = `Invoice ${created.invoiceNumber} created, but the payment link failed${err?.error ? `: ${err.error}` : ''}. You can add it from View invoice.`
        }
      }
      setFormOpen(false)
      setNote(msg)
      setReloadKey(k => k + 1)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Failed to create the invoice.')
    } finally {
      setBusy(false)
    }
  }

  async function sendEmail(invoiceId: string, to: string) {
    setSendBusy('email')
    setError('')
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toEmail: to }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Failed to send the email.')
      }
      setEmailConfirm(false)
      setNote(`Emailed to ${to} ✓`)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Failed to send the email.')
    } finally {
      setSendBusy(null)
    }
  }

  async function prepareMessage(invoiceId: string, channel: 'sms' | 'share') {
    const res = await fetch(`/api/invoices/${invoiceId}/share`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Could not prepare the message.')
    return data as { message: string; link: string; phone: string | null }
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); return true } catch { return false }
  }

  async function sendText(invoiceId: string) {
    setSendBusy('sms')
    setError('')
    try {
      const { message, phone } = await prepareMessage(invoiceId, 'sms')
      const copied = await copy(message)
      // Opens Messages on a phone or a Mac; on a PC it may do nothing, which
      // is why the message is also on the clipboard.
      window.location.href = `sms:${(phone || '').replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(message)}`
      setNote(`Opening Messages for ${phone}${copied ? ' — the message is also copied, paste it if Messages does not open.' : '.'}`)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not prepare the text.')
    } finally {
      setSendBusy(null)
    }
  }

  async function shareInvoice(invoiceId: string, invoiceNumber: string) {
    setSendBusy('share')
    setError('')
    try {
      const { message } = await prepareMessage(invoiceId, 'share')
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: `Invoice ${invoiceNumber}`, text: message })
          return
        } catch (err) {
          // Closing the share sheet is not a failure.
          if (err instanceof DOMException && err.name === 'AbortError') return
        }
      }
      setNote((await copy(message))
        ? 'Message with the invoice link copied — paste it in WhatsApp, Messenger or anywhere else.'
        : message)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not share the invoice.')
    } finally {
      setSendBusy(null)
    }
  }

  if (!info || !info.isPrivateCustomer) return null

  const inv = info.invoice
  const completed = service?.status === 'completed'
  const statusColor = inv ? STATUS_COLORS[inv.status] || '#9ca3af' : ''

  return (
    <div className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-lg space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Receipt size={14} className="text-[var(--accent)]" />
          <div>
            <div className="text-xs font-semibold text-[var(--text)]">Invoice</div>
            <div className="text-[10px] text-[var(--muted)] mt-0.5">
              {inv
                ? <>Invoiced in <span className="font-semibold text-[var(--text)]">{inv.invoiceNumber}</span> · <span style={{ color: statusColor }} className="font-semibold capitalize">{inv.status}</span></>
                : completed
                  ? 'Private customer — invoice this service right here'
                  : 'Mark the service as Completed to invoice it'}
            </div>
          </div>
        </div>
        {!inv && !formOpen && (
          <button
            type="button"
            onClick={openForm}
            disabled={!completed}
            title={completed ? 'Create the invoice for this service' : 'Only completed services can be invoiced'}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:opacity-90 text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Receipt size={12} /> Create invoice
          </button>
        )}
      </div>

      {inv && (() => {
        const email = info.client?.email || ''
        const phone = info.client?.phone || ''
        const btn = 'flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--accent)] hover:border-[var(--accent)] transition-all disabled:opacity-40 disabled:cursor-not-allowed'
        return (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button type="button" onClick={() => openInvoice(inv.id)} disabled={opening} className={btn}>
                {opening ? <Loader2 size={12} className="animate-spin" /> : <FileText size={12} />} View invoice
              </button>
              <button
                type="button"
                onClick={() => { setEmailConfirm(v => !v); setError('') }}
                disabled={!email || sendBusy !== null}
                title={email ? `Email it to ${email}` : 'No email on file — add one in the client profile'}
                className={btn}
              >
                {sendBusy === 'email' ? <Loader2 size={12} className="animate-spin" /> : <Mail size={12} />} Email
              </button>
              <button
                type="button"
                onClick={() => sendText(inv.id)}
                disabled={!phone || sendBusy !== null}
                title={phone ? `Text it to ${phone}` : 'No phone on file — add one in the client profile'}
                className={btn}
              >
                {sendBusy === 'sms' ? <Loader2 size={12} className="animate-spin" /> : <MessageSquare size={12} />} Text
              </button>
              <button
                type="button"
                onClick={() => shareInvoice(inv.id, inv.invoiceNumber)}
                disabled={sendBusy !== null}
                title="Share the invoice link another way"
                className={btn}
              >
                {sendBusy === 'share' ? <Loader2 size={12} className="animate-spin" /> : <Share2 size={12} />} Share
              </button>
            </div>

            {emailConfirm && email && (
              <div className="flex items-center justify-between gap-2 p-2 bg-[var(--surface)] border border-[var(--border)] rounded-lg">
                <span className="text-[11px] text-[var(--text)]">Send {inv.invoiceNumber} (PDF attached) to <span className="font-semibold">{email}</span>?</span>
                <div className="flex gap-2 shrink-0">
                  <button type="button" onClick={() => setEmailConfirm(false)} className="px-2.5 py-1 rounded-md border border-[var(--border)] text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--text)]">Cancel</button>
                  <button type="button" onClick={() => sendEmail(inv.id, email)} disabled={sendBusy !== null} className="px-2.5 py-1 rounded-md bg-[var(--accent)] text-white text-[11px] font-semibold disabled:opacity-50">Send</button>
                </div>
              </div>
            )}
          </>
        )
      })()}

      {note && !formOpen && <div className="text-[10px] text-[#38d9a9] break-words">{note}</div>}
      {error && !formOpen && <div className="text-[10px] text-[#f87171]">{error}</div>}

      {formOpen && !inv && (
        <div className="space-y-3 pt-1 border-t border-[var(--border)]">
          <div className="grid grid-cols-2 gap-3 pt-3">
            <div>
              <label className={labelCls}>Invoice #</label>
              <input value={invoiceNumber} onChange={e => setInvoiceNumber(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Issue date</label>
              <input type="date" value={issuedAt} onChange={e => changeIssued(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Payment terms</label>
              <select value={termsDays} onChange={e => changeTerms(e.target.value)} className={inputCls}>
                <option value="">—</option>
                {PAYMENT_TERMS.map(t => <option key={t.days} value={String(t.days)}>{t.label}</option>)}
                {termsDays !== '' && !PAYMENT_TERMS.some(t => String(t.days) === termsDays) && (
                  <option value={termsDays}>Net {termsDays}</option>
                )}
              </select>
            </div>
            <div>
              <label className={labelCls}>Due date</label>
              <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Payment method</label>
              <select value={paymentMethod} onChange={e => changeMethod(e.target.value)} className={inputCls}>
                <option value="">—</option>
                {PAYMENT_METHODS.map(m => <option key={m.v} value={m.v}>{m.label}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Tax %</label>
              <input type="number" step="0.01" min="0" value={taxRate} placeholder="0" onChange={e => setTaxRate(e.target.value)} className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-2 mb-1 cursor-pointer select-none">
                <input type="checkbox" checked={cardFeeOn} onChange={e => setCardFeeOn(e.target.checked)} className="accent-[#f59e0b]" />
                <span className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider">Card fee %</span>
              </label>
              <input type="number" step="0.01" min="0" value={cardFeeRate} disabled={!cardFeeOn} onChange={e => setCardFeeRate(e.target.value)} className={inputCls + ' disabled:opacity-40'} />
            </div>
            <div>
              <label className={labelCls}>Tip</label>
              <input type="number" step="0.01" min="0" value={tip} placeholder="0.00" onChange={e => setTip(e.target.value)} className={inputCls} />
            </div>
          </div>

          <div>
            <label className={labelCls}>Payment link (optional)</label>
            <div className="flex gap-2">
              {([
                { key: 'none' as const, label: 'None', color: 'var(--muted)' },
                { key: 'stripe' as const, label: 'Stripe', color: '#635bff' },
                { key: 'square' as const, label: 'Square', color: '#3e9c5f' },
              ]).map(o => {
                const active = payLinkProvider === o.key
                return (
                  <button
                    key={o.key}
                    type="button"
                    onClick={() => setPayLinkProvider(o.key)}
                    className="flex-1 py-1.5 rounded-lg text-xs font-semibold border transition-all"
                    style={{ borderColor: active ? o.color : 'var(--border)', color: active ? o.color : 'var(--muted)' }}
                  >
                    {o.label}
                  </button>
                )
              })}
            </div>
            {payLinkProvider !== 'none' && (
              <p className="text-[10px] text-[var(--muted)] mt-1">Created with the invoice, so the text and share messages include it.</p>
            )}
          </div>

          <div>
            <label className={labelCls}>Notes</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} className={inputCls + ' resize-none'} />
          </div>

          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3 space-y-1 text-xs text-[var(--muted)]">
            <div className="flex justify-between"><span>{service.type}</span><span>${(amounts.subtotal + amounts.additionalFees).toFixed(2)}</span></div>
            {amounts.taxAmount > 0 && <div className="flex justify-between"><span>Tax ({amounts.taxRate}%)</span><span>${amounts.taxAmount.toFixed(2)}</span></div>}
            {amounts.cardFeeAmount > 0 && <div className="flex justify-between"><span>Card fee ({amounts.cardFeeRate}%)</span><span className="text-[#f59e0b]">+${amounts.cardFeeAmount.toFixed(2)}</span></div>}
            {amounts.tipAmount > 0 && <div className="flex justify-between"><span>Tip</span><span className="text-[#a78bfa]">+${amounts.tipAmount.toFixed(2)}</span></div>}
            <div className="flex justify-between text-sm font-bold text-[var(--text)] border-t border-[var(--border)] pt-1.5 mt-1.5">
              <span>Total</span><span className="text-[#38d9a9]">${amounts.total.toFixed(2)}</span>
            </div>
          </div>

          {error && <div className="text-[10px] text-[#f87171]">{error}</div>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => { setFormOpen(false); setError('') }}
              className="px-3 py-2 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)] transition-all"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={create}
              disabled={busy}
              className="flex items-center gap-1.5 px-4 py-2 bg-[#38d9a9] hover:bg-[#2bc090] text-[#0d0f14] text-xs font-bold rounded-lg transition-all disabled:opacity-50"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              {busy ? 'Creating…' : 'Create invoice'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
