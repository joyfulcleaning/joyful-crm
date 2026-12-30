import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: null as any, emails: [] as any[], pushes: [] as any[] }))
vi.mock('@/lib/prisma', () => ({ get prisma() { return state.db } }))
vi.mock('@/lib/email', () => ({ sendPlainEmail: async (to: string, subject: string, html: string) => { state.emails.push({ to, subject, html }) } }))
vi.mock('@/lib/push', () => ({ sendPushToRoles: async (key: string, title: string, body: string, data: any) => { state.pushes.push({ key, title, body, data }) }, REQUEST_SOUND: 'x', REQUEST_THREAD: 'y', pendingRequestCount: async () => 0 }))

import { addClientNote, loadServiceMessages, replyToClientNote } from '@/lib/portal/client-notes'
import { loadNotifications } from '@/lib/portal/notifications'
import { addDaysYmd, todayYmd, ymdToDate } from '@/lib/portal/dates'

const day = (n: number) => ymdToDate(addDaysYmd(todayYmd(), n))
const user = (id = 'pu-1', clientId = 'prop-A') => ({ sessionId: 's', id, name: 'Carlos Rivera', email: 'c@x.com', role: null, phone: null, mustChangePassword: false, clients: [{ clientId, isPrimary: true }] }) as any
const admin = { id: 'adm', name: 'Liz', role: 'admin' } as any
let svc: any, events: any[], crew: any[], portalUsers: any[]

beforeEach(() => {
  state.emails = []; state.pushes = []; events = []; crew = []
  svc = { id: 's1', serviceNumber: 7001, clientId: 'prop-A', status: 'pending', invoicedAt: null, serviceDate: day(2), type: 'Standard Clean', unit: '7B', client: { name: 'The One' }, portalRequest: null }
  portalUsers = [{ id: 'pu-1', name: 'Carlos Rivera', email: 'c@x.com', notifyEmail: true }]
  state.db = {
    service: { findUnique: async ({ where }: any) => (where.id === 's1' ? svc : null), findMany: async () => [] },
    serviceNote: { create: async ({ data }: any) => crew.push(data) },
    portalEvent: {
      create: async ({ data }: any) => { const e = { id: 'e' + events.length, createdAt: new Date(), ...data }; events.push(e); return e },
      findMany: async ({ where }: any) => events.filter(e => {
        if (!where.kind.in.includes(e.kind)) return false
        if (where.data) return e.data[where.data.path[0]] === where.data.equals
        return where.actor === e.actor && where.OR.some((o: any) => o.data && o.kind === e.kind && e.requestId === null && e.data[o.data.path[0]] === o.data.equals)
      }),
    },
    portalUser: { findMany: async ({ where }: any) => portalUsers.filter(u => where.id.in.includes(u.id)), findUnique: async () => ({ notificationsSeenAt: null }) },
    publishedSchedule: { findMany: async () => [] },
    setting: { findUnique: async ({ where }: any) => (where.key === 'biz.email' ? { value: 'office@joyful.test' } : null) },
    $transaction: async (fn: any) => fn(state.db),
  }
})

describe('client notes on a confirmed service', () => {
  it('reaches the admins by push and email, and the crew notes', async () => {
    await addClientNote(user(), 's1', { message: ' Before noon please ' })
    expect(state.pushes).toHaveLength(1)
    expect(state.pushes[0]).toMatchObject({ key: 'aiRequest', body: 'Carlos Rivera: Before noon please', data: { type: 'serviceNote', serviceId: 's1' } })
    expect(state.emails.map(e => e.to)).toEqual(['office@joyful.test'])
    expect(state.emails[0].html).toContain('/services?service=s1')
    expect(crew).toEqual([{ serviceId: 's1', authorId: null, body: 'Client note — Carlos Rivera: Before noon please' }])
    expect(await loadServiceMessages('s1')).toMatchObject([{ from: 'client', text: 'Before noon please' }])
  })

  it('refuses other properties, empty notes, and services that are done, cancelled or past', async () => {
    await expect(addClientNote(user('pu-2', 'prop-B'), 's1', { message: 'x' })).rejects.toMatchObject({ status: 403 })
    await expect(addClientNote(user(), 's1', { message: '  ' })).rejects.toMatchObject({ status: 400 })
    for (const change of [{ status: 'completed' }, { status: 'cancelled' }, { status: 'in_progress' }, { serviceDate: day(-1) }]) {
      const before = svc
      svc = { ...svc, ...change }
      await expect(addClientNote(user(), 's1', { message: 'x' })).rejects.toMatchObject({ status: 409 })
      svc = before
    }
    expect(events).toEqual([])
    expect(state.pushes).toEqual([])
  })

  it("the admin's reply reaches the client by email and bell, not the crew", async () => {
    await addClientNote(user(), 's1', { message: 'Before noon' })
    state.emails = []
    await replyToClientNote('s1', { message: 'Yes, <10 AM' }, admin, 'https://portal.test')
    expect(state.emails).toHaveLength(1)
    expect(state.emails[0].to).toBe('c@x.com')
    expect(state.emails[0].html).toContain('Yes, &lt;10 AM')
    expect(state.emails[0].html).toContain('https://portal.test/services/s1')
    expect(crew).toHaveLength(1)
    expect(await loadNotifications(user())).toMatchObject([{ kind: 'reply', title: 'Joyful replied to your note', path: '/services/s1', unread: true }])
    expect(await loadNotifications(user('pu-2', 'prop-B'))).toEqual([])
  })

  it('respects the email preference and needs a client note first', async () => {
    await expect(replyToClientNote('s1', { message: 'Hi' }, admin, '')).rejects.toMatchObject({ status: 409 })
    portalUsers[0].notifyEmail = false
    await addClientNote(user(), 's1', { message: 'Before noon' })
    state.emails = []
    await replyToClientNote('s1', { message: 'Ok' }, admin, '')
    expect(state.emails).toEqual([])
    expect(events.at(-1)).toMatchObject({ kind: 'email', emailStatus: 'skipped' })
  })
})
