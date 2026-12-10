import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { sendPlainEmail } from '@/lib/email'
import { generateInvoicePDF } from '@/lib/invoice-pdf'
import { loadInvoicePdfData } from '@/lib/invoice-pdf-data'
import {
  MANUAL_GRACE_DAYS, MAX_ATTEMPTS, addDays, dateToYmd, daysBetween, dueMilestone, nextMilestone,
  reminderEmail, todayYmd, ymdToDate, type ReminderInvoice,
} from '@/lib/payment-reminders-core'

// Payment reminder emails to clients about their unpaid invoices. The
// schedule and the email itself live in lib/payment-reminders-core.ts; this
// file reads the invoices, claims each reminder in invoice_reminders before
// sending it (so no re-run ever sends it twice) and sends one email per
// address per run — properties that share their manager's email go together —
// with every invoice due a reminder listed and its PDF attached. The office
// gets a blind copy at the business email.

// The global switch in Settings → Invoicing. On unless turned off.
export const REMINDERS_SETTING = 'inv.reminders.active'

export async function remindersActive(): Promise<boolean> {
  const row = await prisma.setting.findUnique({ where: { key: REMINDERS_SETTING } })
  return row?.value !== 'false'
}

async function officeBcc(): Promise<string | undefined> {
  const row = await prisma.setting.findUnique({ where: { key: 'biz.email' } })
  const v = row?.value?.trim()
  return v && v.includes('@') ? v : undefined
}

// Invoices a client can be reminded about: sent to them, not paid, money owed.
const OPEN_WHERE = {
  status: { in: ['sent', 'overdue'] as ('sent' | 'overdue')[] },
  dueDate: { not: null },
  balanceDue: { gt: 0 },
} satisfies Prisma.InvoiceWhereInput

const INVOICE_SELECT = {
  id: true, invoiceNumber: true, clientId: true, status: true, dueDate: true, periodFrom: true, periodTo: true,
  total: true, balanceDue: true, paymentLinkStripe: true, paymentLinkSquare: true, paymentLinkVisible: true,
  paymentRemindersOff: true,
} satisfies Prisma.InvoiceSelect
type OpenInvoice = Prisma.InvoiceGetPayload<{ select: typeof INVOICE_SELECT }>

function toReminderInvoice(inv: OpenInvoice, today: string, property?: string): ReminderInvoice {
  const due = dateToYmd(inv.dueDate!)
  return {
    invoiceNumber: inv.invoiceNumber,
    property,
    periodFrom: inv.periodFrom ? dateToYmd(inv.periodFrom) : null,
    periodTo: inv.periodTo ? dateToYmd(inv.periodTo) : null,
    dueDate: due,
    daysLate: daysBetween(due, today),
    balance: Number(inv.balanceDue),
    paymentLinkStripe: inv.paymentLinkStripe,
    paymentLinkSquare: inv.paymentLinkSquare,
    paymentLinkVisible: inv.paymentLinkVisible,
  }
}

// Builds and sends one reminder email to `to` about `items`, which may span
// several properties that share that address.
async function deliver(to: string, items: { inv: OpenInvoice; property: string }[], today: string) {
  const attachments: { filename: string; content: Buffer; contentType: string }[] = []
  for (const { inv } of items) {
    const loaded = await loadInvoicePdfData(inv.id)
    if (!loaded) throw new Error(`Invoice ${inv.invoiceNumber} not found`)
    attachments.push({ filename: `Invoice-${inv.invoiceNumber}.pdf`, content: await generateInvoicePDF(loaded.data), contentType: 'application/pdf' })
  }
  const properties = [...new Set(items.map(i => i.property))]
  const several = properties.length > 1
  const { subject, html } = reminderEmail(
    several ? null : properties[0],
    items.map(i => toReminderInvoice(i.inv, today, several ? i.property : undefined)),
  )
  await sendPlainEmail(to, subject, html, { attachments, bcc: await officeBcc() })
}

// Properties often share their manager's address: one email goes to each
// address, whatever the case, spacing or order of the addresses in it.
export function recipientKey(email: string): string {
  return email.split(/[,;]/).map(a => a.trim().toLowerCase()).filter(Boolean).sort().join(',')
}

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 500)

// Claims the automatic reminder for one invoice/due date/milestone. Returns
// the row id to send under, or null when it was already sent (or is being
// sent) — a failed one is taken again until it has used up its attempts.
async function claim(inv: OpenInvoice, milestone: number, toEmail: string, status: 'sending' | 'skipped' = 'sending'): Promise<string | null> {
  const key = { invoiceId: inv.id, dueDate: inv.dueDate!, milestone }
  try {
    const row = await prisma.invoiceReminder.create({
      data: { ...key, clientId: inv.clientId, kind: 'auto', status, toEmail, ...(status === 'skipped' ? { error: 'Reminder sent by hand recently' } : {}) },
      select: { id: true },
    })
    return row.id
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') throw err
  }
  if (status === 'skipped') return null
  const retried = await prisma.invoiceReminder.updateMany({
    where: { ...key, status: 'failed', attempts: { lt: MAX_ATTEMPTS } },
    data: { status: 'sending', attempts: { increment: 1 }, error: null, toEmail },
  })
  if (retried.count === 0) return null
  const row = await prisma.invoiceReminder.findFirst({ where: key, select: { id: true } })
  return row?.id ?? null
}

export type RunResult = {
  paused?: boolean
  dryRun: boolean
  today: string
  emails: number
  invoices: number
  failed: number
  skippedNoEmail: number
  plan: { to: string; clients: string[]; invoices: { number: string; client: string; daysLate: number; milestone: number }[] }[]
}

// The daily run (cron). With dryRun nothing is claimed or sent: it returns
// what would go out.
export async function runPaymentReminders({ dryRun = false, now = new Date() }: { dryRun?: boolean; now?: Date } = {}): Promise<RunResult> {
  const today = todayYmd(now)
  const result: RunResult = { dryRun, today, emails: 0, invoices: 0, failed: 0, skippedNoEmail: 0, plan: [] }
  if (!(await remindersActive())) return { ...result, paused: true }

  const clients = await prisma.client.findMany({
    where: { paymentReminders: true },
    select: { id: true, name: true, email: true, paymentReminderRepeat: true },
  })
  const graceSince = new Date(now.getTime() - MANUAL_GRACE_DAYS * 86_400_000)

  // Every invoice with a reminder that has come due and isn't sent yet,
  // gathered by the address it goes to.
  type Due = { inv: OpenInvoice; milestone: number; property: string }
  const byRecipient = new Map<string, { to: string; items: Due[] }>()
  for (const client of clients) {
    const open = await prisma.invoice.findMany({
      where: { ...OPEN_WHERE, clientId: client.id, paymentRemindersOff: false, dueDate: { not: null, lte: ymdToDate(today) } },
      select: INVOICE_SELECT,
      orderBy: { dueDate: 'asc' },
    })
    const due: Due[] = []
    for (const inv of open) {
      const m = dueMilestone(daysBetween(dateToYmd(inv.dueDate!), today), client.paymentReminderRepeat)
      if (m == null) continue
      const done = await prisma.invoiceReminder.findFirst({
        where: { invoiceId: inv.id, dueDate: inv.dueDate!, milestone: m, OR: [{ status: { in: ['sent', 'sending', 'skipped'] } }, { attempts: { gte: MAX_ATTEMPTS } }] },
        select: { id: true },
      })
      if (!done) due.push({ inv, milestone: m, property: client.name })
    }
    if (due.length === 0) continue

    const to = client.email?.trim()
    if (!to || !recipientKey(to)) { result.skippedNoEmail += due.length; continue }
    const key = recipientKey(to)
    const group = byRecipient.get(key) ?? { to, items: [] }
    group.items.push(...due)
    byRecipient.set(key, group)
  }

  for (const { to, items } of byRecipient.values()) {
    if (dryRun) {
      result.plan.push({
        to,
        clients: [...new Set(items.map(i => i.property))],
        invoices: items.map(d => ({ number: d.inv.invoiceNumber, client: d.property, daysLate: daysBetween(dateToYmd(d.inv.dueDate!), today), milestone: d.milestone })),
      })
      result.emails++
      result.invoices += items.length
      continue
    }

    // Claim each one; a reminder sent by hand in the last few days stands in
    // for the automatic one.
    const claimed: { inv: OpenInvoice; property: string; rowId: string }[] = []
    for (const { inv, milestone, property } of items) {
      const manual = await prisma.invoiceReminder.findFirst({
        where: { invoiceId: inv.id, kind: 'manual', status: 'sent', sentAt: { gte: graceSince } },
        select: { id: true },
      })
      if (manual) { await claim(inv, milestone, to, 'skipped'); continue }
      const rowId = await claim(inv, milestone, to)
      if (rowId) claimed.push({ inv, property, rowId })
    }
    if (claimed.length === 0) continue

    const ids = claimed.map(c => c.rowId)
    try {
      await deliver(to, claimed, today)
      await prisma.invoiceReminder.updateMany({ where: { id: { in: ids } }, data: { status: 'sent', sentAt: new Date(), batchId: randomUUID() } })
      result.emails++
      result.invoices += claimed.length
    } catch (err) {
      console.error(`[payment-reminders] ${to}:`, err)
      await prisma.invoiceReminder.updateMany({ where: { id: { in: ids } }, data: { status: 'failed', error: errText(err) } })
      result.failed += claimed.length
    }
  }
  return result
}

// "Send reminder now" on one invoice, whatever the client's schedule says.
export async function sendManualReminder(invoiceId: string, sentById: string): Promise<{ ok: true; to: string } | { ok: false; status: number; error: string }> {
  const inv = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: { ...INVOICE_SELECT, client: { select: { name: true, email: true } } },
  })
  if (!inv) return { ok: false, status: 404, error: 'Invoice not found' }
  if (!['sent', 'overdue'].includes(inv.status) || !inv.dueDate || Number(inv.balanceDue) <= 0) {
    return { ok: false, status: 400, error: 'Only sent or overdue invoices with a balance due can be reminded.' }
  }
  const to = inv.client.email?.trim()
  if (!to) return { ok: false, status: 400, error: 'This client has no email.' }

  const row = await prisma.invoiceReminder.create({
    data: { invoiceId: inv.id, clientId: inv.clientId, dueDate: inv.dueDate, milestone: null, kind: 'manual', status: 'sending', toEmail: to, sentById },
    select: { id: true },
  })
  try {
    await deliver(to, [{ inv, property: inv.client.name }], todayYmd())
    await prisma.invoiceReminder.update({ where: { id: row.id }, data: { status: 'sent', sentAt: new Date(), batchId: randomUUID() } })
    return { ok: true, to }
  } catch (err) {
    console.error('[payment-reminders] manual:', err)
    await prisma.invoiceReminder.update({ where: { id: row.id }, data: { status: 'failed', error: errText(err) } })
    return { ok: false, status: 502, error: 'The reminder could not be sent. Please try again.' }
  }
}

// ─── What the profile and the invoice show ──────────────────────────────────

export type ReminderHistoryRow = {
  id: string; invoiceId: string; invoiceNumber: string; kind: string; status: string; milestone: number | null
  toEmail: string | null; error: string | null; createdAt: string; sentAt: string | null; sentBy: string | null
}

async function history(where: Prisma.InvoiceReminderWhereInput, take = 30): Promise<ReminderHistoryRow[]> {
  const rows = await prisma.invoiceReminder.findMany({
    where, orderBy: { createdAt: 'desc' }, take,
    include: { invoice: { select: { invoiceNumber: true } } },
  })
  const staffIds = [...new Set(rows.map(r => r.sentById).filter((x): x is string => !!x))]
  const staff = staffIds.length ? await prisma.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } }) : []
  const nameOf = new Map(staff.map(u => [u.id, u.name]))
  return rows.map(r => ({
    id: r.id, invoiceId: r.invoiceId, invoiceNumber: r.invoice.invoiceNumber, kind: r.kind, status: r.status, milestone: r.milestone,
    toEmail: r.toEmail, error: r.error, createdAt: r.createdAt.toISOString(), sentAt: r.sentAt?.toISOString() ?? null,
    sentBy: r.sentById ? nameOf.get(r.sentById) ?? null : null,
  }))
}

export type ScheduledInvoice = {
  id: string; invoiceNumber: string; dueDate: string; daysLate: number; balance: number
  // Reminders stopped for this invoice only.
  paused: boolean
  // The reminder the next run would send for it now (catch-up included).
  dueNow: number | null
  // Otherwise the next one, and the date it falls on.
  nextMilestone: number | null; nextDate: string | null
}

// What the next runs would do for this client's open invoices, under the
// given repeat (the saved one, or one being edited).
export async function scheduleFor(clientId: string, repeat: number | null, today = todayYmd()): Promise<ScheduledInvoice[]> {
  const open = await prisma.invoice.findMany({ where: { ...OPEN_WHERE, clientId }, select: INVOICE_SELECT, orderBy: { dueDate: 'asc' } })
  const out: ScheduledInvoice[] = []
  for (const inv of open) {
    const due = dateToYmd(inv.dueDate!)
    const late = daysBetween(due, today)
    let dueNow = inv.paymentRemindersOff ? null : dueMilestone(late, repeat)
    if (dueNow != null) {
      const done = await prisma.invoiceReminder.findFirst({
        where: { invoiceId: inv.id, dueDate: inv.dueDate!, milestone: dueNow, OR: [{ status: { in: ['sent', 'sending', 'skipped'] } }, { attempts: { gte: MAX_ATTEMPTS } }] },
        select: { id: true },
      })
      if (done) dueNow = null
    }
    const next = inv.paymentRemindersOff ? null : nextMilestone(late, repeat)
    out.push({
      id: inv.id, invoiceNumber: inv.invoiceNumber, dueDate: due, daysLate: late, balance: Number(inv.balanceDue),
      paused: inv.paymentRemindersOff,
      dueNow, nextMilestone: next, nextDate: next != null ? addDays(due, next) : null,
    })
  }
  return out
}

export async function clientReminderOverview(clientId: string) {
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true, name: true, email: true, paymentReminders: true, paymentReminderRepeat: true },
  })
  if (!client) return null
  const [active, bcc, invoices, sent] = await Promise.all([
    remindersActive(),
    officeBcc(),
    scheduleFor(client.id, client.paymentReminderRepeat),
    history({ clientId: client.id }),
  ])
  return {
    clientId: client.id, email: client.email, enabled: client.paymentReminders,
    repeat: client.paymentReminderRepeat,
    globalActive: active, bcc: bcc ?? null, invoices, history: sent,
  }
}

export async function invoiceReminderOverview(invoiceId: string) {
  const inv = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true, status: true, dueDate: true, balanceDue: true, clientId: true, paymentRemindersOff: true,
      client: { select: { email: true, paymentReminders: true, paymentReminderRepeat: true } },
    },
  })
  if (!inv) return null
  const [active, rows, schedule] = await Promise.all([
    remindersActive(),
    history({ invoiceId: inv.id }, 50),
    inv.client.paymentReminders ? scheduleFor(inv.clientId, inv.client.paymentReminderRepeat) : Promise.resolve([]),
  ])
  return {
    invoiceId: inv.id,
    canSend: ['sent', 'overdue'].includes(inv.status) && !!inv.dueDate && Number(inv.balanceDue) > 0 && !!inv.client.email,
    email: inv.client.email,
    clientEnabled: inv.client.paymentReminders,
    paused: inv.paymentRemindersOff,
    globalActive: active,
    schedule: schedule.find(s => s.id === inv.id) ?? null,
    history: rows,
  }
}

// Stops (or resumes) the automatic reminders for one invoice.
export async function setInvoicePaused(invoiceId: string, paused: boolean) {
  const found = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { id: true } })
  if (!found) return null
  await prisma.invoice.update({ where: { id: invoiceId }, data: { paymentRemindersOff: paused } })
  return invoiceReminderOverview(invoiceId)
}

// The email a client would get at the next run (or, with nothing due, about
// all its open invoices), for the "Preview" link.
export async function previewForClient(clientId: string): Promise<{ subject: string; html: string } | null> {
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { name: true } })
  if (!client) return null
  const today = todayYmd()
  const open = await prisma.invoice.findMany({ where: { ...OPEN_WHERE, clientId }, select: INVOICE_SELECT, orderBy: { dueDate: 'asc' } })
  const pastOrToday = open.filter(i => dateToYmd(i.dueDate!) <= today)
  const list = (pastOrToday.length ? pastOrToday : open).map(i => toReminderInvoice(i, today))
  const sample: ReminderInvoice[] = list.length ? list : [{
    invoiceNumber: 'INV-2026-0000', periodFrom: addDays(today, -30), periodTo: addDays(today, -1),
    dueDate: addDays(today, -7), daysLate: 7, balance: 250,
  }]
  return reminderEmail(client.name, sample)
}
