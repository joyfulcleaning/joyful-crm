import { beforeEach, describe, expect, it, vi } from 'vitest'

// ─── An in-memory stand-in for the tables the reminders touch ────────────────
const state = vi.hoisted(() => ({
  db: null as any,
  emails: [] as { to: string; subject: string; html: string; bcc?: string; files: string[] }[],
  failNextSend: false,
}))
vi.mock('@/lib/prisma', () => ({ get prisma() { return state.db } }))
vi.mock('@/lib/email', () => ({
  sendPlainEmail: async (to: string, subject: string, html: string, extras: any = {}) => {
    if (state.failNextSend) { state.failNextSend = false; throw new Error('SMTP down') }
    state.emails.push({ to, subject, html, bcc: extras.bcc, files: (extras.attachments ?? []).map((a: any) => a.filename) })
  },
}))
vi.mock('@/lib/invoice-pdf', () => ({ generateInvoicePDF: async () => Buffer.from('%PDF-fake') }))
vi.mock('@/lib/invoice-pdf-data', () => ({
  loadInvoicePdfData: async (id: string) => {
    const inv = state.db._t.invoices.find((i: any) => i.id === id)
    return inv ? { clientId: inv.clientId, status: inv.status, invoiceNumber: inv.invoiceNumber, data: {} } : null
  },
}))
vi.mock('@prisma/client', async () => {
  class PrismaClientKnownRequestError extends Error { code = '' }
  Object.defineProperty(PrismaClientKnownRequestError, Symbol.hasInstance, { value: (e: any) => !!e && typeof e.code === 'string' })
  return { Prisma: { PrismaClientKnownRequestError } }
})

import {
  addDays, dueMilestone, nextMilestone, normalizeRepeat, reminderEmail, todayYmd, ymdToDate,
} from '@/lib/payment-reminders-core'
import { clientReminderOverview, runPaymentReminders, sendManualReminder, setInvoicePaused } from '@/lib/payment-reminders'

type Row = Record<string, any>
const today = todayYmd()
const day = (n: number) => ymdToDate(addDays(today, n))
let seq = 0

// Just enough of Prisma's where-clauses for lib/payment-reminders.ts.
function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([k, cond]) => {
    if (k === 'OR') return (cond as Row[]).some(c => matches(row, c))
    const v = row[k]
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
      return Object.entries(cond).every(([op, x]: [string, any]) => {
        const cmp = (a: any) => (a instanceof Date ? a.getTime() : typeof a === 'object' && a !== null ? Number(a) : a)
        if (op === 'in') return x.includes(v)
        if (op === 'not') return x === null ? v != null : v !== x
        if (op === 'equals') return v === x
        if (op === 'gt') return v != null && cmp(v) > cmp(x)
        if (op === 'gte') return v != null && cmp(v) >= cmp(x)
        if (op === 'lt') return v != null && cmp(v) < cmp(x)
        if (op === 'lte') return v != null && cmp(v) <= cmp(x)
        throw new Error(`op ${op}`)
      })
    }
    if (v instanceof Date && cond instanceof Date) return v.getTime() === cond.getTime()
    return v === cond
  })
}
function applyData(row: Row, data: Row) {
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && 'increment' in v) row[k] = (row[k] ?? 0) + (v as any).increment
    else row[k] = v
  }
}

function makeDb() {
  const t = { settings: [] as Row[], clients: [] as Row[], invoices: [] as Row[], reminders: [] as Row[], users: [] as Row[] }
  return {
    _t: t,
    setting: { findUnique: async ({ where }: any) => t.settings.find(s => s.key === where.key) ?? null },
    client: {
      findMany: async ({ where }: any) => t.clients.filter(c => matches(c, where)),
      findUnique: async ({ where }: any) => t.clients.find(c => c.id === where.id) ?? null,
    },
    invoice: {
      findMany: async ({ where }: any) => {
        const { dueDate, ...rest } = where
        return t.invoices.filter(i => matches(i, rest) && matches(i, { dueDate }))
          .sort((a, b) => a.dueDate - b.dueDate)
      },
      findUnique: async ({ where }: any) => {
        const inv = t.invoices.find(i => i.id === where.id)
        if (!inv) return null
        const c = t.clients.find(x => x.id === inv.clientId)
        return { ...inv, client: c }
      },
      update: async ({ where, data }: any) => { const i = t.invoices.find(x => x.id === where.id)!; applyData(i, data); return i },
    },
    invoiceReminder: {
      create: async ({ data }: any) => {
        const dup = t.reminders.find(r => data.milestone != null && r.invoiceId === data.invoiceId && r.dueDate.getTime() === data.dueDate.getTime() && r.milestone === data.milestone)
        if (dup) throw Object.assign(new Error('unique'), { code: 'P2002' })
        const row = { id: `r${++seq}`, attempts: 1, createdAt: new Date(), sentAt: null, error: null, batchId: null, sentById: null, ...data }
        t.reminders.push(row)
        return row
      },
      findFirst: async ({ where }: any) => t.reminders.find(r => matches(r, where)) ?? null,
      updateMany: async ({ where, data }: any) => {
        const rows = t.reminders.filter(r => matches(r, where))
        rows.forEach(r => applyData(r, data))
        return { count: rows.length }
      },
      update: async ({ where, data }: any) => { const r = t.reminders.find(x => x.id === where.id)!; applyData(r, data); return r },
      findMany: async ({ where, take }: any) => t.reminders.filter(r => matches(r, where)).reverse().slice(0, take)
        .map(r => ({ ...r, invoice: { invoiceNumber: t.invoices.find(i => i.id === r.invoiceId)?.invoiceNumber } })),
    },
    user: { findMany: async () => t.users },
  }
}

function addClient(over: Row = {}) {
  const c = { id: `c${++seq}`, name: 'Acme Apartments', email: 'billing@acme.test', paymentReminders: true, paymentReminderRepeat: 7, ...over }
  state.db._t.clients.push(c)
  return c
}
function addInvoice(clientId: string, dueInDays: number, over: Row = {}) {
  const n = ++seq
  const inv = {
    id: `i${n}`, invoiceNumber: `INV-${n}`, clientId, status: dueInDays < 0 ? 'overdue' : 'sent', dueDate: day(dueInDays),
    periodFrom: day(dueInDays - 30), periodTo: day(dueInDays - 15), total: 200, balanceDue: 200,
    paymentLinkStripe: 'https://pay.stripe.test/x', paymentLinkSquare: null, paymentLinkVisible: true, paymentRemindersOff: false, ...over,
  }
  state.db._t.invoices.push(inv)
  return inv
}

beforeEach(() => {
  state.db = makeDb()
  state.emails = []
  state.failNextSend = false
  state.db._t.settings.push({ key: 'biz.email', value: 'office@joyful.test' })
})

// ─── The schedule ────────────────────────────────────────────────────────────
describe('schedule', () => {
  it('sends the first on the due date, then every N days', () => {
    expect(dueMilestone(-1, 7)).toBeNull()
    expect(dueMilestone(0, 7)).toBe(0)
    expect(dueMilestone(6, 7)).toBe(0)
    expect(dueMilestone(7, 7)).toBe(7)
    expect(dueMilestone(20, 7)).toBe(14)
    expect(dueMilestone(16, 5)).toBe(15)
    expect(dueMilestone(40, null)).toBe(0)
  })
  it('knows the next one', () => {
    expect(nextMilestone(-5, 7)).toBe(0)
    expect(nextMilestone(0, 3)).toBe(3)
    expect(nextMilestone(8, 7)).toBe(14)
    expect(nextMilestone(0, null)).toBeNull()
  })
  it('only keeps the offered repeats', () => {
    for (const n of [3, 5, 7, 10, 15]) expect(normalizeRepeat(n)).toBe(n)
    expect(normalizeRepeat(14)).toBeNull()
    expect(normalizeRepeat('')).toBeNull()
    expect(normalizeRepeat(null)).toBeNull()
  })
})

// ─── The email ───────────────────────────────────────────────────────────────
describe('email', () => {
  const inv = { invoiceNumber: 'INV-1', periodFrom: '2026-11-01', periodTo: '2026-11-15', dueDate: '2026-12-01', daysLate: 9, balance: 150 }
  it('stays friendly, says what is owed and escapes the name', () => {
    const { subject, html } = reminderEmail('Smith & <Sons>', [inv])
    expect(subject).toBe('Friendly reminder: Invoice INV-1 — Joyful Cleaning Services')
    expect(html).toContain('Smith &amp; &lt;Sons&gt;')
    expect(html).toContain('$150.00')
    expect(html).toContain('If you\'ve already sent your payment, thank you')
    expect(html).not.toMatch(/final notice|immediately|collections|late fee/i)
  })
  it('says "due today" on the due date', () => {
    expect(reminderEmail('A', [{ ...inv, daysLate: 0 }]).subject).toContain('is due today')
  })
  it('lists several invoices with a total', () => {
    const { subject, html } = reminderEmail('A', [inv, { ...inv, invoiceNumber: 'INV-2', balance: 50 }])
    expect(subject).toBe('Friendly reminder: 2 open invoices — Joyful Cleaning Services')
    expect(html).toContain('$200.00')
  })
})

// ─── The daily run ───────────────────────────────────────────────────────────
describe('daily run', () => {
  it('sends one email per client with every invoice due, PDFs attached, office in BCC', async () => {
    const c = addClient()
    addInvoice(c.id, -7)            // 7 days late → reminder 7
    addInvoice(c.id, 0)             // due today → reminder 0
    addInvoice(c.id, -3)            // 3 late → reminder 0 (not sent yet)
    addInvoice(c.id, 5)             // not due yet
    const r = await runPaymentReminders()
    expect(r.emails).toBe(1)
    expect(r.invoices).toBe(3)
    expect(state.emails).toHaveLength(1)
    expect(state.emails[0].to).toBe('billing@acme.test')
    expect(state.emails[0].bcc).toBe('office@joyful.test')
    expect(state.emails[0].files).toHaveLength(3)
    expect(state.db._t.reminders.every((x: Row) => x.status === 'sent')).toBe(true)
  })

  it('sends one email to an address shared by several properties, naming each', async () => {
    const a = addClient({ name: 'Buckhead', email: 'manager@hrp.test' })
    const b = addClient({ name: 'Wayside', email: ' Manager@HRP.test ' })
    const other = addClient({ name: 'Elsewhere', email: 'someone@else.test' })
    addInvoice(a.id, -8)
    addInvoice(b.id, -22)
    addInvoice(other.id, -8)
    const r = await runPaymentReminders()
    expect(r.emails).toBe(2)
    const shared = state.emails.find(e => e.to.trim().toLowerCase() === 'manager@hrp.test')!
    expect(shared.files).toHaveLength(2)
    expect(shared.html).toContain('Hello,')
    expect(shared.html).toContain('Buckhead')
    expect(shared.html).toContain('Wayside')
    const single = state.emails.find(e => e.to === 'someone@else.test')!
    expect(single.html).toContain('Dear Elsewhere,')
  })

  it('never sends the same reminder twice', async () => {
    const c = addClient()
    addInvoice(c.id, -7)
    await runPaymentReminders()
    const again = await runPaymentReminders()
    expect(again.emails).toBe(0)
    expect(state.emails).toHaveLength(1)
  })

  it('catches up with one email, not one per missed day', async () => {
    const c = addClient({ paymentReminderRepeat: 7 })
    addInvoice(c.id, -20)
    await runPaymentReminders()
    expect(state.emails).toHaveLength(1)
    expect(state.db._t.reminders.map((x: Row) => x.milestone)).toEqual([14])
    // Nothing more until day 21.
    expect((await runPaymentReminders()).emails).toBe(0)
  })

  it('leaves alone clients that are off, paid invoices and drafts', async () => {
    const off = addClient({ paymentReminders: false })
    addInvoice(off.id, -7)
    const on = addClient()
    addInvoice(on.id, -7, { status: 'paid', balanceDue: 0 })
    addInvoice(on.id, -7, { status: 'draft' })
    addInvoice(on.id, -7, { balanceDue: 0 })
    expect((await runPaymentReminders()).emails).toBe(0)
    expect(state.emails).toHaveLength(0)
  })

  it('skips an invoice paused on its own, and picks it up again when resumed', async () => {
    const c = addClient()
    const inv = addInvoice(c.id, -7)
    await setInvoicePaused(inv.id, true)
    expect((await runPaymentReminders()).emails).toBe(0)
    const o = await clientReminderOverview(c.id)
    expect(o!.invoices[0]).toMatchObject({ paused: true, dueNow: null, nextDate: null })
    await setInvoicePaused(inv.id, false)
    expect((await runPaymentReminders()).emails).toBe(1)
  })

  it('without a repeat, sends only the one on the due date', async () => {
    const c = addClient({ paymentReminderRepeat: null })
    addInvoice(c.id, -10)
    await runPaymentReminders()
    expect(state.db._t.reminders.map((x: Row) => x.milestone)).toEqual([0])
  })

  it('does nothing while paused in Settings', async () => {
    state.db._t.settings.push({ key: 'inv.reminders.active', value: 'false' })
    const c = addClient()
    addInvoice(c.id, -7)
    const r = await runPaymentReminders()
    expect(r.paused).toBe(true)
    expect(state.emails).toHaveLength(0)
  })

  it('skips a client with no email', async () => {
    const c = addClient({ email: null })
    addInvoice(c.id, -7)
    const r = await runPaymentReminders()
    expect(r.skippedNoEmail).toBe(1)
    expect(state.db._t.reminders).toHaveLength(0)
  })

  it('retries a failed send on the next run, up to the limit', async () => {
    const c = addClient()
    addInvoice(c.id, -7)
    state.failNextSend = true
    const first = await runPaymentReminders()
    expect(first.failed).toBe(1)
    expect(state.db._t.reminders[0].status).toBe('failed')
    const second = await runPaymentReminders()
    expect(second.emails).toBe(1)
    expect(state.db._t.reminders[0]).toMatchObject({ status: 'sent', attempts: 2 })
  })

  it('a dry run sends and records nothing', async () => {
    const c = addClient()
    addInvoice(c.id, -7)
    const r = await runPaymentReminders({ dryRun: true })
    expect(r.plan).toHaveLength(1)
    expect(r.plan[0]).toMatchObject({ to: 'billing@acme.test', clients: ['Acme Apartments'] })
    expect(r.plan[0].invoices[0]).toMatchObject({ daysLate: 7, milestone: 7 })
    expect(state.emails).toHaveLength(0)
    expect(state.db._t.reminders).toHaveLength(0)
  })

  it('a reminder sent by hand stands in for the automatic one', async () => {
    const c = addClient()
    const inv = addInvoice(c.id, -7)
    const manual = await sendManualReminder(inv.id, 'admin-1')
    expect(manual.ok).toBe(true)
    await runPaymentReminders()
    expect(state.emails).toHaveLength(1)
    expect(state.db._t.reminders.map((x: Row) => [x.kind, x.status])).toEqual([['manual', 'sent'], ['auto', 'skipped']])
  })
})

describe('by hand and overview', () => {
  it('refuses invoices that cannot be reminded', async () => {
    const c = addClient()
    const paid = addInvoice(c.id, -7, { status: 'paid', balanceDue: 0 })
    expect(await sendManualReminder(paid.id, 'a')).toMatchObject({ ok: false, status: 400 })
    const noMail = addClient({ email: '' })
    const inv = addInvoice(noMail.id, -7)
    expect(await sendManualReminder(inv.id, 'a')).toMatchObject({ ok: false, status: 400 })
  })

  it('shows what the next run would send and what comes after', async () => {
    const c = addClient()
    addInvoice(c.id, -7)
    addInvoice(c.id, 3)
    const o = await clientReminderOverview(c.id)
    expect(o!.bcc).toBe('office@joyful.test')
    const [late, notYet] = o!.invoices
    expect(late).toMatchObject({ daysLate: 7, dueNow: 7, nextMilestone: 14, nextDate: addDays(today, 7), paused: false })
    expect(notYet).toMatchObject({ daysLate: -3, dueNow: null, nextMilestone: 0, nextDate: addDays(today, 3) })
  })
})
