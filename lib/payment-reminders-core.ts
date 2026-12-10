// Payment reminders: the schedule and the email, with no database access so
// they can be tested on their own. lib/payment-reminders.ts does the rest.
//
// A client with reminders on is emailed about each unpaid invoice on the
// chosen days relative to its due date — 0 is the due date itself, 7 is a
// week after — and, when a repeat is set, every `repeat` days after the last
// of those until the invoice is paid. The tone stays friendly throughout:
// Joyful raises it by hand when it has to.

export const BUSINESS_TIMEZONE = 'America/New_York'

// What the client's profile offers. Kept short on purpose.
export const REMINDER_DAY_OPTIONS = [0, 7, 14, 30] as const
export const REPEAT_OPTIONS = [7, 14, 30] as const
export const DEFAULT_REMINDER_DAYS = [0, 7, 14]

// A failed send is retried on the following runs, up to this many attempts.
export const MAX_ATTEMPTS = 3
// An automatic reminder is skipped when someone sent one by hand this recently.
export const MANUAL_GRACE_DAYS = 3

// Today's date on the business calendar, as YYYY-MM-DD.
export function todayYmd(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE })
}

// @db.Date columns hold UTC midnight of their calendar day.
export function ymdToDate(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`)
}
export function dateToYmd(d: Date): string {
  return d.toISOString().slice(0, 10)
}
export function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86_400_000)
}
export function addDays(ymd: string, days: number): string {
  return dateToYmd(new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000))
}

// Only the offered days, each once, in order.
export function normalizeDays(days: unknown): number[] {
  if (!Array.isArray(days)) return []
  const allowed = new Set<number>(REMINDER_DAY_OPTIONS)
  return [...new Set(days.map(Number).filter(d => allowed.has(d)))].sort((a, b) => a - b)
}
export function normalizeRepeat(repeat: unknown): number | null {
  const n = Number(repeat)
  return repeat != null && (REPEAT_OPTIONS as readonly number[]).includes(n) ? n : null
}

// The latest reminder that has come due for an invoice `daysLate` days past
// its due date (0 on the due date, negative before it), or null when none
// has. Only the latest matters: a client turned on with an invoice already
// 20 days late gets one email now, not one for each day it missed.
export function dueMilestone(daysLate: number, days: number[], repeat: number | null): number | null {
  if (daysLate < 0) return null
  const sorted = normalizeDays(days)
  let best: number | null = null
  for (const d of sorted) if (d <= daysLate) best = d
  if (repeat) {
    const base = sorted.length ? sorted[sorted.length - 1] : 0
    const k = Math.floor((daysLate - base) / repeat)
    if (k >= 1) best = base + k * repeat
  }
  return best
}

// The first reminder still to come after `daysLate`, or null when the
// schedule has run out.
export function nextMilestone(daysLate: number, days: number[], repeat: number | null): number | null {
  const sorted = normalizeDays(days)
  const later = sorted.find(d => d > daysLate)
  if (later != null) return later
  if (!repeat) return null
  // With no days chosen, the repeat counts from the due date.
  const base = sorted.length ? sorted[sorted.length - 1] : 0
  const k = daysLate < base ? 1 : Math.floor((daysLate - base) / repeat) + 1
  return base + k * repeat
}

// ─── The email ────────────────────────────────────────────────────────────────

export type ReminderInvoice = {
  invoiceNumber: string
  periodFrom: string | null // YYYY-MM-DD
  periodTo: string | null
  dueDate: string           // YYYY-MM-DD
  daysLate: number
  balance: number
  paymentLinkStripe?: string | null
  paymentLinkSquare?: string | null
  paymentLinkVisible?: boolean
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
function longDate(ymd: string | null) {
  if (!ymd) return '—'
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}
function shortDate(ymd: string | null) {
  if (!ymd) return '—'
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}
function payLinks(inv: ReminderInvoice) {
  if (inv.paymentLinkVisible === false) return { stripe: null, square: null }
  return { stripe: inv.paymentLinkStripe || null, square: inv.paymentLinkSquare || null }
}

export function reminderEmail(clientName: string, invoices: ReminderInvoice[]): { subject: string; html: string } {
  const one = invoices.length === 1
  const allDueToday = invoices.every(i => i.daysLate === 0)
  const nonePastDue = invoices.every(i => i.daysLate <= 0)

  const subject = one
    ? `Friendly reminder: Invoice ${invoices[0].invoiceNumber}${allDueToday ? ' is due today' : ''} — Joyful Cleaning Services`
    : `Friendly reminder: ${invoices.length} open invoices — Joyful Cleaning Services`

  const intro = allDueToday
    ? (one ? 'This is a friendly reminder that the invoice below is due today.' : 'This is a friendly reminder that the invoices below are due today.')
    : nonePastDue
      ? 'This is a friendly reminder about the open invoices below.'
      : (one
        ? 'This is a friendly reminder that the invoice below is now past its due date and still shows an open balance.'
        : 'This is a friendly reminder that the invoices below still show an open balance.')

  const total = invoices.reduce((a, i) => a + i.balance, 0)
  const rows = invoices.map(inv => {
    const { stripe, square } = payLinks(inv)
    const links = one ? '' : [
      stripe ? `<a href="${esc(stripe)}" style="color:#635bff;text-decoration:none;font-weight:600">Pay with Stripe</a>` : '',
      square ? `<a href="${esc(square)}" style="color:#3e9c5f;text-decoration:none;font-weight:600">Pay with Square</a>` : '',
    ].filter(Boolean).join(' &nbsp;·&nbsp; ')
    const period = inv.periodFrom && inv.periodTo ? `${shortDate(inv.periodFrom)} — ${shortDate(inv.periodTo)}` : '—'
    return `
          <tr style="border-bottom:1px solid #f3f4f6;">
            <td style="padding:8px 0;vertical-align:top;">
              <div style="font-weight:600;color:#4f8ef7;font-family:monospace">${esc(inv.invoiceNumber)}</div>
              <div style="font-size:11px;color:#6b7280;margin-top:2px">${period}</div>
              ${links ? `<div style="font-size:11px;margin-top:4px">${links}</div>` : ''}
            </td>
            <td style="padding:8px 0;vertical-align:top;text-align:right;color:#374151;white-space:nowrap">${inv.daysLate === 0 ? '<strong>Today</strong>' : shortDate(inv.dueDate)}</td>
            <td style="padding:8px 0 8px 16px;vertical-align:top;text-align:right;font-weight:700;color:#111827;font-family:monospace;white-space:nowrap">${money(inv.balance)}</td>
          </tr>`
  }).join('')

  const single = one ? payLinks(invoices[0]) : { stripe: null, square: null }
  const payButtons = one && (single.stripe || single.square) ? `
      <div style="text-align:center;margin-bottom:24px;">
        <div style="font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px;">Pay Online</div>
        ${single.stripe ? `<a href="${esc(single.stripe)}" style="display:inline-block;margin:4px;padding:10px 24px;background:#635bff;color:#fff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600">Pay with Stripe</a>` : ''}
        ${single.square ? `<a href="${esc(single.square)}" style="display:inline-block;margin:4px;padding:10px 24px;background:#3e9c5f;color:#fff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600">Pay with Square</a>` : ''}
      </div>` : ''

  const dueLine = one && invoices[0].daysLate > 0
    ? `<p style="font-size:13px;color:#374151;line-height:1.7;margin-bottom:16px;">It was due on <strong>${longDate(invoices[0].dueDate)}</strong>.</p>`
    : ''

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
</head>
<body style="margin:0;padding:0;background:#f0f2f7;font-family:Arial,sans-serif;">
  <div style="max-width:600px;margin:32px auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08);">
    <div style="background:#4b3fa0;padding:28px 32px;text-align:center;">
      <div style="font-size:24px;font-weight:700;color:#ffffff;">Joyful Cleaning Services</div>
    </div>
    <div style="padding:32px;">
      <p style="font-size:15px;font-weight:600;color:#111827;margin-bottom:16px;">Dear ${esc(clientName)},</p>
      <p style="font-size:13px;color:#374151;line-height:1.7;margin-bottom:16px;">
        We hope you're doing well. ${intro}
      </p>
      ${dueLine}
      <p style="font-size:13px;color:#374151;line-height:1.7;margin-bottom:24px;">
        If you've already sent your payment, thank you — please disregard this message.
      </p>
      <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:16px 20px;margin-bottom:24px;">
        <div style="font-size:10px;font-weight:700;color:#9ca3af;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">${one ? 'Invoice' : 'Open Invoices'}</div>
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <tr>
            <td style="padding:4px 0;font-size:10px;color:#9ca3af;text-transform:uppercase;letter-spacing:1px">Invoice</td>
            <td style="padding:4px 0;font-size:10px;color:#9ca3af;text-transform:uppercase;letter-spacing:1px;text-align:right">Due</td>
            <td style="padding:4px 0 4px 16px;font-size:10px;color:#9ca3af;text-transform:uppercase;letter-spacing:1px;text-align:right">Balance</td>
          </tr>
          ${rows}
          ${one ? '' : `<tr>
            <td colspan="2" style="padding:10px 0 0;font-size:14px;font-weight:700;color:#111827">Total</td>
            <td style="padding:10px 0 0 16px;text-align:right;font-size:14px;font-weight:700;color:#059669;font-family:monospace">${money(total)}</td>
          </tr>`}
        </table>
      </div>
      ${payButtons}
      <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:16px 20px;margin-bottom:24px;">
        <div style="font-size:11px;font-weight:700;color:#9ca3af;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px;">Payment Methods</div>
        <div style="font-size:12px;color:#4b5563;line-height:2;">
          💳 <strong>Debit / Credit Card</strong> — 3% service fee applies<br/>
          ⚡ <strong>Zelle:</strong> @joyfulcleaningservices<br/>
          💚 <strong>Cashapp:</strong> $Nathashasalcedo<br/>
          💜 <strong>Venmo:</strong> @joyfulcleaningservices<br/>
          🔵 <strong>PayPal:</strong> @joyfulcleaningnc<br/>
          💵 <strong>Cash or Check</strong> accepted
        </div>
      </div>
      <p style="font-size:13px;color:#374151;line-height:1.7;margin-bottom:8px;">
        ${one ? 'A copy of the invoice is attached' : 'Copies of the invoices are attached'} as a PDF for your convenience.
        If you have any questions, just reply to this email — we're happy to help.
      </p>
      <p style="font-size:13px;color:#374151;line-height:1.7;">
        Thank you for choosing Joyful Cleaning Services!
      </p>
      <p style="font-size:13px;color:#374151;margin-top:20px;">
        Warm regards,<br/>
        <strong>Joyful Cleaning Services Team</strong><br/>
        <span style="color:#6b7280">(919) 322-9092 · joyfulcleaningservicescorp@gmail.com</span>
      </p>
    </div>
    <div style="background:#f9fafb;padding:16px 32px;border-top:1px solid #e5e7eb;text-align:center;">
      <div style="font-size:11px;color:#9ca3af;">
        Joyful Cleaning Services · 320 Laketree Blvd, Spring Lake NC 28390<br/>
        joyfulcleaningservicesnc.com · joyfulcleaningservicescorp@gmail.com
      </div>
    </div>
  </div>
</body>
</html>`

  return { subject, html }
}
