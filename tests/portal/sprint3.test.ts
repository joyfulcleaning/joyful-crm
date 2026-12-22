import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: null as any, emails: [] as { to: string; subject: string; html: string }[], pushes: [] as string[], user: null as any }))
vi.mock('@/lib/prisma', () => ({ get prisma() { return state.db } }))
vi.mock('@/lib/email', () => ({ sendPlainEmail: async (to: string, subject: string, html: string) => { state.emails.push({ to, subject, html }) } }))
vi.mock('@/lib/push', () => ({ sendPushToRoles: async (_k: string, title: string) => { state.pushes.push(title) }, REQUEST_SOUND: 'x', REQUEST_THREAD: 'y', pendingRequestCount: async () => 0 }))
vi.mock('@/lib/cron-auth', () => ({ rejectUnauthorizedCron: () => null }))
vi.mock('@/lib/invoice-pdf', () => ({ generateInvoicePDF: async () => Buffer.from('%PDF-fake') }))
vi.mock('@/lib/portal/auth', async orig => ({
  ...(await orig<typeof import('@/lib/portal/auth')>()),
  requirePortalUser: async () => ({ user: state.user }),
}))
vi.mock('@prisma/client', async () => {
  class PrismaClientKnownRequestError extends Error { code = '' }
  Object.defineProperty(PrismaClientKnownRequestError, Symbol.hasInstance, { value: (e: any) => !!e && typeof e.code === 'string' })
  return { Prisma: { PrismaClientKnownRequestError } }
})

import { getPortalService, listPortalServices, loadServicePhotos } from '@/lib/portal/services'
import { canSeeInvoice, invoiceState, loadOverdueInvoices, loadPortalInvoices } from '@/lib/portal/invoices'
import { rateService } from '@/lib/portal/ratings'
import { requestServiceChange } from '@/lib/portal/request-actions'
import { addDaysYmd, todayYmd, ymdToDate } from '@/lib/portal/dates'
import { GET as pdfRoute } from '@/app/api/portal/invoices/[id]/pdf/route'
import { GET as remindersCron } from '@/app/api/cron/portal-reminders/route'
import { emailPortalCompleted } from '@/lib/portal/completed-email'
import type { PortalPrincipal } from '@/lib/portal/session'

type Row = Record<string, any>
const today = todayYmd()
const day = (n: number) => ymdToDate(addDaysYmd(today, n))
const unique = () => Object.assign(new Error('unique'), { code: 'P2002' })

const OPEN_EVERY_DAY = [
  ...['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map(d => ({ key: `hours.${d}.open`, value: 'true' })),
  { key: 'closed.holidays', value: '' },
]

function makeDb() {
  const t = {
    clients: new Map<string, Row>([
      ['prop-A', { id: 'prop-A', name: 'Nathasha Salcedo', portalPhotoAccess: true, portalReminders: true }],
      ['prop-B', { id: 'prop-B', name: 'Other property', portalPhotoAccess: true, portalReminders: true }],
    ]),
    services: [] as Row[],
    photos: [] as Row[],
    ratings: [] as Row[],
    invoices: [] as Row[],
    changes: [] as Row[],
    events: [] as Row[],
    reminders: [] as Row[],
    portalUsers: [] as Row[],
    // Days whose staff calendar Joyful published (CRM → Publish schedule).
    published: [] as Date[],
  }
  const shape = (s: Row) => ({
    ...s,
    client: t.clients.get(s.clientId),
    portalRequest: null,
    portalChangeRequests: t.changes.filter(c => c.serviceId === s.id && c.status === 'pending'),
    portalRating: t.ratings.find(r => r.serviceId === s.id) ?? null,
    _count: { photos: t.photos.filter(p => p.serviceId === s.id && ['before', 'after'].includes(p.type)).length },
  })
  const db: any = {
    _t: t,
    service: {
      findMany: async ({ where }: any) => t.services
        .filter(s => !where.clientId?.in || where.clientId.in.includes(s.clientId))
        .filter(s => !where.type?.notIn || !where.type.notIn.includes(s.type))
        .filter(s => !where.serviceDate?.gte || s.serviceDate >= where.serviceDate.gte)
        .filter(s => !(where.serviceDate instanceof Date) || s.serviceDate.getTime() === where.serviceDate.getTime())
        .filter(s => !where.status?.notIn || !where.status.notIn.includes(s.status))
        .filter(s => !where.client?.portalReminders || t.clients.get(s.clientId)?.portalReminders)
        .map(shape),
      findUnique: async ({ where }: any) => { const s = t.services.find(x => x.id === where.id); return s ? shape(s) : null },
    },
    servicePhoto: {
      findMany: async ({ where }: any) => t.photos.filter(p => p.serviceId === where.serviceId && where.type.in.includes(p.type)),
    },
    portalRating: {
      create: async ({ data }: any) => { if (t.ratings.some(r => r.serviceId === data.serviceId)) throw unique(); t.ratings.push(data); return data },
    },
    portalChangeRequest: {
      count: async ({ where }: any) => t.changes.filter(c => c.serviceId === where.serviceId && c.status === where.status).length,
      create: async ({ data }: any) => { const c = { id: 'chg' + t.changes.length, status: 'pending', ...data }; t.changes.push(c); return c },
    },
    portalEvent: { create: async ({ data }: any) => { t.events.push(data); return data } },
    invoice: {
      findMany: async ({ where }: any) => t.invoices
        .filter(i => where.clientId.in.includes(i.clientId))
        .filter(i => !where.status?.in || where.status.in.includes(i.status))
        .filter(i => !where.OR || where.OR.some((c: any) => c.status === i.status && (!c.dueDate || (i.dueDate && i.dueDate < c.dueDate.lt))))
        .map(i => ({ ...i, client: { name: t.clients.get(i.clientId)!.name }, _count: { items: 3 } })),
    },
    portalUserClient: {
      findMany: async ({ where }: any) => t.portalUsers
        .filter(u => u.clientId === where.clientId && u.status === 'active' && (where.portalUser?.notifyEmail === undefined || u.notifyEmail))
        .map(u => ({ portalUser: { name: u.name, email: u.email, notifyEmail: u.notifyEmail } })),
    },
    portalReminder: {
      create: async ({ data }: any) => {
        if (t.reminders.some(r => r.serviceId === data.serviceId && r.serviceDate.getTime() === data.serviceDate.getTime())) throw unique()
        t.reminders.push(data); return data
      },
    },
    publishedSchedule: {
      findMany: async ({ where }: any) => t.published.filter(d => !where?.date?.gt || d > where.date.gt).map(date => ({ date })),
    },
    // Business Hours: every day open and no holidays, so relative dates never land on a closed day.
    setting: {
      findUnique: async ({ where }: any) => (where.key === 'biz.email' ? { value: 'office@joyful.test' } : null),
      findMany: async () => OPEN_EVERY_DAY,
    },
    $transaction: async (fn: (tx: any) => Promise<unknown>) => fn(db),
  }
  return db
}

const user = (clients = ['prop-A']): PortalPrincipal => ({
  sessionId: 's', id: 'pu-1', name: 'Nathasha Test', email: 'n@example.com', role: 'Property Manager', phone: null,
  mustChangePassword: false, clients: clients.map((c, i) => ({ clientId: c, isPrimary: i === 0 })),
})

function svc(id: string, o: Row = {}) {
  return {
    id, serviceNumber: 7000 + Number(id.replace(/\D/g, '') || 0), clientId: 'prop-A', serviceDate: day(3), serviceTime: '09:00',
    type: 'Standard Clean', unit: '7B', roomSize: '2BR', status: 'pending', invoicedAt: null, completedAt: null,
    // Never to reach the portal:
    basePrice: 115, total: 115, internalNotes: 'INTERNAL NOTE', staffNotes: 'CREW NOTE', numericKey: '4321',
    ...o,
  }
}

beforeEach(() => {
  state.db = makeDb()
  state.emails = []
  state.pushes = []
  state.user = user()
})

describe('all services of the property', () => {
  it('lists CRM-scheduled services of the user’s properties only, without prices, crew or notes', async () => {
    const t = state.db._t
    t.services.push(svc('s1'), svc('s2', { clientId: 'prop-B' }), svc('s3', { type: 'Cancellation Fee' }), svc('s4', { serviceDate: day(-120) }))
    const list = await listPortalServices(user())
    expect(list.map(s => s.id)).toEqual(['s1'])
    expect(list[0]).toMatchObject({ reference: '#7001', request: null, status: 'scheduled', time: '', timePending: true })
    const raw = JSON.stringify(list)
    for (const secret of ['INTERNAL NOTE', 'CREW NOTE', '4321', '115', 'basePrice', 'total']) expect(raw).not.toContain(secret)
  })

  it('hides the time of a later day until Joyful publishes that day’s calendar', async () => {
    const t = state.db._t
    t.services.push(svc('s0', { serviceDate: day(0), serviceTime: '08:00' }), svc('s1', { serviceDate: day(1) }), svc('s2', { serviceDate: day(2) }), svc('sp', { serviceDate: day(-2), status: 'completed' }))
    const before = Object.fromEntries((await listPortalServices(user())).map(s => [s.id, [s.time, s.timePending]]))
    expect(before).toEqual({ sp: ['9:00 AM', false], s0: ['8:00 AM', false], s1: ['', true], s2: ['', true] })
    expect(JSON.stringify(await getPortalService(user(), 's1'))).not.toContain('9:00')

    t.published.push(day(1))
    const after = Object.fromEntries((await listPortalServices(user())).map(s => [s.id, [s.time, s.timePending]]))
    expect(after).toMatchObject({ s1: ['9:00 AM', false], s2: ['', true] })
  })

  it('another property’s service is 403', async () => {
    state.db._t.services.push(svc('s2', { clientId: 'prop-B' }))
    expect((await getPortalService(user(), 's2')).status).toBe(403)
  })

  it('clients can ask to change a CRM-scheduled service (no portal request behind it)', async () => {
    state.db._t.services.push(svc('s1'))
    await requestServiceChange(user(), 's1', { kind: 'reschedule', newDate: addDaysYmd(today, 6), reason: 'Move-out delayed' })
    expect(state.db._t.changes[0]).toMatchObject({ serviceId: 's1', requestId: null, kind: 'reschedule', status: 'pending' })
    expect(state.db._t.services[0].status).toBe('pending')
    await expect(requestServiceChange(user(['prop-B']), 's1', { kind: 'cancel', reason: 'x' })).rejects.toMatchObject({ status: 403 })
  })
})

describe('service photos', () => {
  beforeEach(() => {
    state.db._t.photos.push(
      { id: 'p1', serviceId: 's1', type: 'after', url: 'https://x.supabase.co/storage/v1/object/public/service-photos/s1/after/1.jpg' },
      { id: 'p2', serviceId: 's1', type: 'before', url: 'https://x.supabase.co/storage/v1/object/public/service-photos/s1/before/2.jpg' },
      { id: 'p3', serviceId: 's1', type: 'video_after', url: 'https://x.supabase.co/storage/v1/object/public/service-photos/s1/video_after/3.MOV' },
      { id: 'p4', serviceId: 's1', type: 'after', url: 'https://x.supabase.co/storage/v1/object/public/service-photos/s1/after/4.mov' },
    )
  })

  it('never for a service that is not completed', async () => {
    state.db._t.services.push(svc('s1', { status: 'in_progress' }))
    expect(await loadServicePhotos(user(), 's1')).toMatchObject({ status: 200, allowed: false, photos: [] })
  })

  it('never when Joyful has not turned photo access on', async () => {
    state.db._t.clients.get('prop-A').portalPhotoAccess = false
    state.db._t.services.push(svc('s1', { status: 'completed' }))
    expect(await loadServicePhotos(user(), 's1')).toMatchObject({ allowed: false, photos: [] })
  })

  it('never for another property', async () => {
    state.db._t.services.push(svc('s1', { status: 'completed', clientId: 'prop-B' }))
    expect((await loadServicePhotos(user(), 's1')).status).toBe(403)
  })

  it('completed + access on: before first, then after, no videos, resized links', async () => {
    state.db._t.services.push(svc('s1', { status: 'completed' }))
    const r = await loadServicePhotos(user(), 's1')
    expect(r.status === 200 && r.photos.map(p => p.id)).toEqual(['p2', 'p1']) // p3 video type, p4 a video file
    if (r.status === 200) expect(r.photos[0].thumb).toContain('/render/image/public/')
  })

  it('invoiced services count as completed', async () => {
    state.db._t.services.push(svc('s1', { status: 'completed', invoicedAt: new Date() }))
    const list = await listPortalServices(user())
    expect(list[0]).toMatchObject({ status: 'invoiced', photosAllowed: true })
  })
})

describe('invoices', () => {
  beforeEach(() => {
    const base = { clientId: 'prop-A', periodFrom: day(-30), periodTo: day(-16), issuedAt: new Date(), total: 500, balanceDue: 500 }
    state.db._t.invoices.push(
      { ...base, id: 'i-draft', invoiceNumber: 'D-1', status: 'draft', dueDate: day(10) },
      { ...base, id: 'i-sent-late', invoiceNumber: 'INV-1', status: 'sent', dueDate: day(-3), balanceDue: 320 },
      { ...base, id: 'i-overdue', invoiceNumber: 'INV-2', status: 'overdue', dueDate: day(-20), balanceDue: 180 },
      { ...base, id: 'i-open', invoiceNumber: 'INV-3', status: 'sent', dueDate: day(5) },
      { ...base, id: 'i-paid', invoiceNumber: 'INV-4', status: 'paid', dueDate: day(-40), balanceDue: 0 },
      { ...base, id: 'i-other', invoiceNumber: 'INV-9', status: 'overdue', clientId: 'prop-B', dueDate: day(-9) },
    )
  })

  it('lists only the user’s properties, never drafts, with the CRM’s overdue rule', async () => {
    const list = await loadPortalInvoices(user())
    expect(list.map(i => i.invoiceNumber).sort()).toEqual(['INV-1', 'INV-2', 'INV-3', 'INV-4'])
    expect(Object.fromEntries(list.map(i => [i.invoiceNumber, i.status]))).toEqual({ 'INV-1': 'overdue', 'INV-2': 'overdue', 'INV-3': 'open', 'INV-4': 'paid' })
    expect(list.find(i => i.invoiceNumber === 'INV-2')!.daysLate).toBe(20)
  })

  it('overdue total on Home matches the invoices list', async () => {
    const card = await loadOverdueInvoices(user())
    const list = await loadPortalInvoices(user())
    const cardTotal = card.reduce((t, v) => t + v.amount, 0)
    const listTotal = list.filter(i => i.status === 'overdue').reduce((t, v) => t + v.balanceDue, 0)
    expect(cardTotal).toBe(500)
    expect(listTotal).toBe(cardTotal)
  })

  it('invoice state', () => {
    expect(invoiceState('paid', '2026-01-01', '2026-12-07')).toBe('paid')
    expect(invoiceState('sent', '2026-12-07', '2026-12-07')).toBe('open') // due today is not late yet
    expect(invoiceState('sent', '2026-12-06', '2026-12-07')).toBe('overdue')
  })

  it('PDF only for the user’s own, non-draft invoices', async () => {
    const pdf = async (id: string) => {
      return pdfRoute(new Request('http://x/api/portal/invoices/' + id + '/pdf'), { params: Promise.resolve({ id }) })
    }
    // loadInvoicePdfData reads prisma.invoice.findUnique
    state.db.invoice.findUnique = async ({ where }: any) => {
      const i = state.db._t.invoices.find((x: Row) => x.id === where.id)
      return i ? { ...i, client: { name: 'x' }, items: [], taxRate: 0, subtotal: 0, taxAmount: 0, additionalFees: 0, cardFeeRate: 0, cardFeeAmount: 0, tipAmount: 0 } : null
    }
    expect((await pdf('i-open')).status).toBe(200)
    expect((await pdf('i-draft')).status).toBe(403)
    expect((await pdf('i-other')).status).toBe(403)
    expect((await pdf('nope')).status).toBe(403)
    expect(canSeeInvoice(user(), { clientId: 'prop-A', status: 'draft' })).toBe(false)
  })
})

describe('ratings', () => {
  it('only completed services, once, only your own; 3 stars or fewer alerts Joyful', async () => {
    state.db._t.services.push(svc('s1', { status: 'pending' }), svc('s2', { status: 'completed' }), svc('s3', { status: 'completed', clientId: 'prop-B' }))
    await expect(rateService(user(), 's1', { stars: 5 })).rejects.toMatchObject({ status: 409 })
    await expect(rateService(user(), 's3', { stars: 5 })).rejects.toMatchObject({ status: 403 })
    await expect(rateService(user(), 's2', { stars: 6 })).rejects.toMatchObject({ status: 400 })
    await rateService(user(), 's2', { stars: 2, comment: 'Oven still dirty' })
    expect(state.db._t.ratings).toHaveLength(1)
    expect(state.pushes.some(p => /2-star/.test(p))).toBe(true)
    expect(state.emails.some(e => e.to === 'office@joyful.test')).toBe(true)
    await expect(rateService(user(), 's2', { stars: 5 })).rejects.toMatchObject({ status: 409 })
  })

  it('a good rating does not alert', async () => {
    state.db._t.services.push(svc('s2', { status: 'completed' }))
    await rateService(user(), 's2', { stars: 5 })
    expect(state.pushes).toHaveLength(0)
  })
})

describe('day-before reminder', () => {
  beforeEach(() => {
    state.db._t.portalUsers.push(
      { clientId: 'prop-A', name: 'Nathasha Test', email: 'n@example.com', status: 'active', notifyEmail: true },
      { clientId: 'prop-A', name: 'Muted', email: 'muted@example.com', status: 'active', notifyEmail: false },
    )
    state.db._t.services.push(svc('s1', { serviceDate: day(1) }), svc('s2', { serviceDate: day(1), clientId: 'prop-B' }), svc('s3', { serviceDate: day(2) }))
  })

  it('emails the property’s portal users who keep email on, only where Joyful turned it on, once', async () => {
    state.db._t.clients.get('prop-B').portalReminders = false
    const req = new Request('http://x/api/cron/portal-reminders')
    const first = await (await remindersCron(req)).json()
    expect(first).toMatchObject({ services: 1, sent: 1 })
    expect(state.emails.map(e => e.to)).toEqual(['n@example.com'])
    const again = await (await remindersCron(req)).json()
    expect(again).toMatchObject({ sent: 0, skipped: 1 })
    expect(state.emails).toHaveLength(1)
  })

  it('leaves the time out until tomorrow’s calendar is published', async () => {
    const req = new Request('http://x/api/cron/portal-reminders')
    await remindersCron(req)
    expect(state.emails[0].html).not.toContain('9:00 AM')
    expect(state.emails[0].html).toContain('as soon as Joyful publishes')

    state.emails = []
    state.db._t.reminders = []
    state.db._t.published.push(day(1))
    await remindersCron(req)
    expect(state.emails[0].html).toContain('9:00 AM')
    expect(state.emails[0].html).not.toContain('as soon as Joyful publishes')
  })
})

describe('service completed email', () => {
  beforeEach(() => {
    state.db._t.portalUsers.push(
      { clientId: 'prop-A', name: 'Nathasha Test', email: 'n@example.com', status: 'active', notifyEmail: true },
      { clientId: 'prop-A', name: 'Muted', email: 'muted@example.com', status: 'active', notifyEmail: false },
      { clientId: 'prop-A', name: 'Gone', email: 'gone@example.com', status: 'disabled', notifyEmail: true },
    )
    state.db._t.services.push(svc('s1', { status: 'completed', serviceDate: day(0), completionNotes: 'Leak under the kitchen sink.' }))
  })

  it('nothing until Joyful turns it on for the property', async () => {
    expect(await emailPortalCompleted('s1')).toBe(0)
    expect(state.emails).toHaveLength(0)
  })

  it('emails the portal users (their own email) who keep email on, with Joyful’s note', async () => {
    state.db._t.clients.get('prop-A').portalCompletedEmails = true
    expect(await emailPortalCompleted('s1')).toBe(1)
    expect(state.emails.map(e => e.to)).toEqual(['n@example.com'])
    expect(state.emails[0].subject).toBe('Completed: Standard Clean, unit 7B — Nathasha Salcedo')
    expect(state.emails[0].html).toContain('Leak under the kitchen sink.')
    expect(state.emails[0].html).toContain('before and after photos')
    // The muted user is recorded as skipped, not emailed.
    expect(state.db._t.events.filter((e: Row) => e.kind === 'email').map((e: Row) => [e.emailTo, e.emailStatus]))
      .toEqual([['n@example.com', 'sent'], ['muted@example.com', 'skipped']])
  })

  it('never for a service that is not completed', async () => {
    state.db._t.clients.get('prop-A').portalCompletedEmails = true
    state.db._t.services[0].status = 'pending'
    expect(await emailPortalCompleted('s1')).toBe(0)
  })

  it('shows the note on the service in the portal', async () => {
    const [s] = await listPortalServices(user())
    expect(s.note).toBe('Leak under the kitchen sink.')
  })
})

