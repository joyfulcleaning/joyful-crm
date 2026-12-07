import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addSession, createFakeDb, fakePrisma, req } from './fake-db'

const db = vi.hoisted(() => ({ current: null as any }))
vi.mock('@/lib/prisma', () => ({
  get prisma() { return db.current },
}))
// No staff web session in any of these requests.
vi.mock('next-auth', async (orig) => ({ ...(await orig<any>()), getServerSession: async () => null }))

import { getAuthUser, signMobileToken } from '@/lib/mobile-auth'
import { getPortalUser } from '@/lib/portal/auth'
import { GET as staffManagement } from '@/app/api/management/route'
import { GET as staffPortalUsers } from '@/app/api/portal-users/route'

let data: ReturnType<typeof createFakeDb>
beforeEach(() => {
  data = createFakeDb()
  db.current = fakePrisma(data)
})

describe('a portal session never reaches staff auth', () => {
  it('getAuthUser ignores the portal cookie', async () => {
    const token = addSession(data)
    expect(await getAuthUser(req('http://localhost:3000/api/services', { cookie: `jp_session=${token}` }))).toBeNull()
  })

  it('getAuthUser rejects the portal token as a Bearer or ?token=', async () => {
    const token = addSession(data)
    expect(await getAuthUser(req('http://localhost:3000/api/services', { authorization: `Bearer ${token}` }))).toBeNull()
    expect(await getAuthUser(req(`http://localhost:3000/api/invoices/1/pdf?token=${token}`))).toBeNull()
  })

  it('staff APIs answer 401 to a portal session', async () => {
    const token = addSession(data)
    const cookie = `jp_session=${token}`
    expect((await staffManagement(req('http://localhost:3000/api/management', { cookie }))).status).toBe(401)
    expect((await staffPortalUsers(req('http://localhost:3000/api/portal-users', { cookie }))).status).toBe(401)
  })
})

describe('a staff credential never reaches the portal', () => {
  it('a staff mobile token is not a portal session', async () => {
    const staff = signMobileToken({ id: 'staff-1', role: 'admin', name: 'Admin' })
    expect(await getPortalUser(req('http://localhost:3000/api/portal/me', { authorization: `Bearer ${staff}` }))).toBeNull()
    expect(await getPortalUser(req('http://localhost:3000/api/portal/me', { cookie: `jp_session=${staff}` }))).toBeNull()
    expect(await getPortalUser(req('http://localhost:3000/api/portal/me', { cookie: `next-auth.session-token=${staff}` }))).toBeNull()
  })
})
