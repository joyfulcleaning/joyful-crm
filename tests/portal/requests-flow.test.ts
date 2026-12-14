import { beforeEach, describe, expect, it, vi } from 'vitest'

// In-memory stand-in for the Prisma calls the request flow makes. $transaction
// runs one callback at a time, like Postgres row locks on the claimed request.

const state = vi.hoisted(() => ({ db: null as any, emails: [] as { to: string; subject: string }[] }))
vi.mock('@/lib/prisma', () => ({ get prisma() { return state.db } }))
vi.mock('@/lib/email', () => ({ sendPlainEmail: async (to: string, subject: string) => { state.emails.push({ to, subject }) } }))
vi.mock('@/lib/notify-admin', () => ({ notifyEvent: async () => {} }))
vi.mock('@/lib/push', () => ({ sendPushToRoles: async () => {}, REQUEST_SOUND: 'x', REQUEST_THREAD: 'y', pendingRequestCount: async () => 0 }))

import { createPortalRequests, getPortalRequest } from '@/lib/portal/requests'
import { approveRequest, proposeDate } from '@/lib/portal/approval'
import { acceptDate, replyToRequest, requestChange } from '@/lib/portal/request-actions'
import { PortalActionError } from '@/lib/portal/errors'
import { addDaysYmd, todayYmd } from '@/lib/portal/dates'
import type { PortalPrincipal } from '@/lib/portal/session'

type Row = Record<string, any>

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([k, v]) => {
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v) return v.in.includes(row[k])
      if ('not' in v) return row[k] !== v.not
      return true
    }
    return row[k] === v
  })
}

function makeDb() {
  const t = {
    clients: new Map<string, Row>(),
    requests: [] as Row[],
    services: [] as Row[],
    changes: [] as Row[],
    events: [] as Row[],
    serviceStaff: [] as Row[],
    notes: [] as Row[],
    audit: [] as Row[],
  }
  let n = 1000
  let svcN = 7000
  let lock: Promise<unknown> = Promise.resolve()
  const withClient = (r: Row) => ({
    ...r,
    client: t.clients.get(r.clientId),
    portalUser: { notifyEmail: true },
    service: t.services.find(s => s.id === r.serviceId) ?? null,
    changeRequests: t.changes.filter(c => c.requestId === r.id && c.status === 'pending'),
    events: t.events.filter(e => e.requestId === r.id && !e.internal).reverse(),
    _count: { photos: 0 },
  })
  const db: any = {
    _t: t,
    publishedSchedule: { findMany: async () => [] },
    client: { findUnique: async ({ where }: any) => t.clients.get(where.id) ?? null },
    portalRequest: {
      findMany: async ({ where }: any = {}) => {
        let rows = t.requests
        if (where?.idempotencyKey?.in) rows = rows.filter(r => where.idempotencyKey.in.includes(r.idempotencyKey))
        if (where?.groupId) rows = rows.filter(r => r.groupId === where.groupId && (!where.id || r.id !== where.id.not))
        if (where?.clientId?.in) rows = rows.filter(r => where.clientId.in.includes(r.clientId))
        else if (typeof where?.clientId === 'string') rows = rows.filter(r => r.clientId === where.clientId)
        return rows.map(withClient)
      },
      findUnique: async ({ where }: any) => {
        const r = t.requests.find(x => x.id === where.id)
        return r ? withClient(r) : null
      },
      create: async ({ data }: any) => {
        if (t.requests.some(r => r.idempotencyKey === data.idempotencyKey)) {
          throw Object.assign(new Error('unique'), { code: 'P2002' })
        }
        const row = { id: 'req-' + (++n), number: n, status: 'received', serviceId: null, createdAt: new Date(), ...data }
        t.requests.push(row)
        return row
      },
      updateMany: async ({ where, data }: any) => {
        const hits = t.requests.filter(r => matches(r, where))
        hits.forEach(r => Object.assign(r, data))
        return { count: hits.length }
      },
      update: async ({ where, data }: any) => Object.assign(t.requests.find(r => r.id === where.id)!, data),
      count: async () => 0,
    },
    service: {
      create: async ({ data }: any) => {
        const s = { id: 'svc-' + (++svcN), serviceNumber: svcN, ...data }
        t.services.push(s)
        return s
      },
      findUnique: async ({ where }: any) => {
        const s = t.services.find(x => x.id === where.id)
        if (!s) return null
        const req = t.requests.find(r => r.serviceId === s.id)
        return { ...s, client: t.clients.get(s.clientId), portalRequest: req ? { id: req.id, number: req.number } : null }
      },
    },
    serviceStaff: { createMany: async ({ data }: any) => { t.serviceStaff.push(...data); return { count: data.length } } },
    serviceNote: { create: async ({ data }: any) => { t.notes.push(data); return data } },
    portalEvent: { create: async ({ data }: any) => { t.events.push({ id: 'ev' + t.events.length, createdAt: new Date(), ...data }); return data } },
    portalChangeRequest: {
      count: async ({ where }: any) => t.changes.filter(c => matches(c, where)).length,
      create: async ({ data }: any) => {
        if (t.changes.some(c => c.serviceId === data.serviceId && c.status === 'pending')) {
          throw Object.assign(new Error('unique'), { code: 'P2002' })
        }
        const c = { id: 'chg-' + t.changes.length, status: 'pending', ...data }
        t.changes.push(c)
        return c
      },
    },
    user: {
      findFirst: async () => ({ id: 'staff-joyful', name: 'JOYFUL CLEANING' }),
      findUnique: async ({ where }: any) => ({ id: where.id, name: 'Julio (admin)' }),
    },
    setting: { findUnique: async () => null },
    auditLog: { create: async ({ data }: any) => { t.audit.push(data); return data } },
    $transaction: async (fn: (tx: any) => Promise<unknown>) => {
      const run = lock.then(() => fn(db))
      lock = run.catch(() => {})
      return run
    },
  }
  return db
}

// Make Prisma's error class recognise the fake's unique violations.
vi.mock('@prisma/client', async () => {
  class PrismaClientKnownRequestError extends Error { code = '' }
  Object.defineProperty(PrismaClientKnownRequestError, Symbol.hasInstance, { value: (e: any) => !!e && typeof e.code === 'string' })
  return { Prisma: { PrismaClientKnownRequestError } }
})

const user = (clients: string[] = ['prop-A']): PortalPrincipal => ({
  sessionId: 's1', id: 'pu-1', name: 'Carlos Rivera', email: 'carlos@example.com', role: 'Maintenance Supervisor', phone: '(910) 555-0188',
  mustChangePassword: false, clients: clients.map((c, i) => ({ clientId: c, isPrimary: i === 0 })),
})
const admin = { id: 'admin-1', name: 'Julio', role: 'admin' as const }
const LINK = 'https://portal.example.com'
const inDays = (n: number) => addDaysYmd(todayYmd(), n)

function form(units: string[], submissionId = crypto.randomUUID()) {
  return {
    submissionId,
    propertyId: 'prop-A',
    units: units.map(u => ({ unit: u, roomSize: '2BR', serviceType: 'Standard Clean', requestedDate: inDays(5), notes: '' })),
    accessType: 'Keys at leasing office',
    accessDetail: '',
    instructions: 'Heavy grease in oven',
  }
}

beforeEach(() => {
  state.db = makeDb()
  state.emails = []
  state.db._t.clients.set('prop-A', {
    id: 'prop-A', name: 'Julio Rodríguez', address: '123 Street', defaultPaymentMethod: null,
    management: { priceConditions: { std2BR: { active: true, value: '115' } } },
  })
  state.db._t.clients.set('prop-B', { id: 'prop-B', name: 'Other property', address: '9 Elm', defaultPaymentMethod: null, management: null })
})

describe('creating requests', () => {
  it('one request per unit, exact unit text, shared group, nothing on the calendar', async () => {
    const res = await createPortalRequests(user(), form(['1090-106', 'Bldg C · 2204']))
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.requests.map(r => r.unit)).toEqual(['1090-106', 'Bldg C · 2204'])
    expect(new Set(res.requests.map(r => r.groupId)).size).toBe(1)
    expect(res.requests.every(r => r.status === 'received')).toBe(true)
    expect(state.db._t.services).toHaveLength(0)
    expect(state.db._t.events.filter((e: Row) => e.kind === 'submitted')).toHaveLength(2)
  })

  it('a retried submission returns the same requests instead of new ones', async () => {
    const f = form(['1090-106'])
    const a = await createPortalRequests(user(), f)
    const b = await createPortalRequests(user(), f)
    expect(b.ok && b.replayed).toBe(true)
    expect(a.ok && b.ok && b.requests[0].id === a.requests[0].id).toBe(true)
    expect(state.db._t.requests).toHaveLength(1)
  })

  it('refuses a property the user is not assigned to', async () => {
    const res = await createPortalRequests(user(['prop-A']), { ...form(['1']), propertyId: 'prop-B' })
    expect(res).toMatchObject({ ok: false, status: 403 })
    expect(state.db._t.requests).toHaveLength(0)
  })

  it('refuses past dates', async () => {
    const f = form(['1'])
    f.units[0].requestedDate = addDaysYmd(todayYmd(), -1)
    expect(await createPortalRequests(user(), f)).toMatchObject({ ok: false, status: 400 })
  })

  it('prices automatically when the Management covers it, manual otherwise', async () => {
    const f = form(['1', '2'])
    f.units[1].serviceType = 'Move In/Out'
    const res = await createPortalRequests(user(), f)
    expect(res.ok && res.requests.map(r => r.priceMode)).toEqual(['auto', 'manual'])
  })
})

describe('approval', () => {
  async function oneRequest(serviceType = 'Standard Clean') {
    const f = form(['1090-106'])
    f.units[0].serviceType = serviceType
    const res = await createPortalRequests(user(), f)
    if (!res.ok) throw new Error('setup')
    return res.requests[0].id
  }

  it('creates exactly one service with the request data and emails the client', async () => {
    const id = await oneRequest()
    await approveRequest(id, { date: inDays(6), time: '09:00' }, admin, LINK)
    const t = state.db._t
    expect(t.services).toHaveLength(1)
    expect(t.services[0]).toMatchObject({ clientId: 'prop-A', unit: '1090-106', type: 'Standard Clean', roomSize: '2BR', serviceTime: '09:00', basePrice: 115, total: 115, status: 'pending' })
    expect(t.requests[0]).toMatchObject({ status: 'approved', serviceId: t.services[0].id })
    expect(t.serviceStaff.map((s: Row) => s.userId)).toContain('staff-joyful')
    expect(t.notes[0].body).toMatch(/Keys at leasing office/)
    expect(state.emails.some(e => e.to === 'carlos@example.com' && /Confirmed/.test(e.subject))).toBe(true)
    expect(t.audit.some((a: Row) => a.entity === 'service' && a.action === 'create')).toBe(true)
    expect(t.events.some((e: Row) => e.kind === 'email' && e.emailStatus === 'sent')).toBe(true)
  })

  it('approving twice at the same moment still makes one service', async () => {
    const id = await oneRequest()
    const results = await Promise.allSettled([
      approveRequest(id, { date: inDays(6), time: '09:00' }, admin, LINK),
      approveRequest(id, { date: inDays(6), time: '10:00' }, { ...admin, id: 'admin-2' }, LINK),
    ])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    const failed = results.find(r => r.status === 'rejected') as PromiseRejectedResult
    expect(failed.reason).toBeInstanceOf(PortalActionError)
    expect(failed.reason.status).toBe(409)
    expect(state.db._t.services).toHaveLength(1)
  })

  it('approving an already approved request is refused', async () => {
    const id = await oneRequest()
    await approveRequest(id, { date: inDays(6), time: '09:00' }, admin, LINK)
    await expect(approveRequest(id, { date: inDays(6), time: '09:00' }, admin, LINK)).rejects.toMatchObject({ status: 409 })
    expect(state.db._t.services).toHaveLength(1)
  })

  it('manual-price services need a price', async () => {
    const id = await oneRequest('Move In/Out')
    await expect(approveRequest(id, { date: inDays(6), time: '09:00' }, admin, LINK)).rejects.toMatchObject({ status: 400 })
    expect(state.db._t.services).toHaveLength(0)
    await approveRequest(id, { date: inDays(6), time: '09:00', basePrice: '180' }, admin, LINK)
    expect(state.db._t.services[0]).toMatchObject({ basePrice: 180, total: 180 })
  })

  it('client accepting a proposed date creates the service with what Joyful proposed — once', async () => {
    const id = await oneRequest('Move In/Out')
    await proposeDate(id, { date: inDays(8), time: '13:00', basePrice: 200, note: 'Morning is full' }, admin, LINK)
    expect(state.db._t.requests[0].status).toBe('date_proposed')
    expect(state.db._t.services).toHaveLength(0)
    const both = await Promise.allSettled([acceptDate(user(), id, LINK), acceptDate(user(), id, LINK)])
    expect(both.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(state.db._t.services).toHaveLength(1)
    expect(state.db._t.services[0]).toMatchObject({ serviceTime: '13:00', basePrice: 200, createdById: 'admin-1' })
  })
})

describe('access between properties', () => {
  it('another property’s request is 403 to read and to act on', async () => {
    const res = await createPortalRequests(user(['prop-A']), form(['1']))
    if (!res.ok) throw new Error('setup')
    const id = res.requests[0].id
    const outsider = user(['prop-B'])
    expect((await getPortalRequest(outsider, id)).status).toBe(403)
    await expect(replyToRequest(outsider, id, { message: 'hi' })).rejects.toMatchObject({ status: 403 })
    await expect(acceptDate(outsider, id, LINK)).rejects.toMatchObject({ status: 403 })
    await expect(requestChange(outsider, id, { kind: 'cancel', reason: 'x' })).rejects.toMatchObject({ status: 403 })
    expect((await getPortalRequest(user(['prop-A']), id)).status).toBe(200)
  })
})

describe('change requests', () => {
  async function confirmed() {
    const res = await createPortalRequests(user(), form(['1090-106']))
    if (!res.ok) throw new Error('setup')
    const id = res.requests[0].id
    await approveRequest(id, { date: inDays(6), time: '09:00' }, admin, LINK)
    return id
  }

  it('a reschedule request leaves the service on the calendar until Joyful approves', async () => {
    const id = await confirmed()
    const before = { ...state.db._t.services[0] }
    await requestChange(user(), id, { kind: 'reschedule', newDate: inDays(9), reason: 'Resident extended move-out' })
    expect(state.db._t.changes).toHaveLength(1)
    expect(state.db._t.services[0]).toMatchObject({ status: 'pending', serviceDate: before.serviceDate })
  })

  it('only one pending change per service', async () => {
    const id = await confirmed()
    await requestChange(user(), id, { kind: 'cancel', reason: 'Lease renewed' })
    await expect(requestChange(user(), id, { kind: 'reschedule', newDate: inDays(9), reason: 'x' })).rejects.toMatchObject({ status: 409 })
  })

  it('not on services already started', async () => {
    const id = await confirmed()
    state.db._t.services[0].status = 'in_progress'
    await expect(requestChange(user(), id, { kind: 'cancel', reason: 'x' })).rejects.toMatchObject({ status: 409 })
  })
})
