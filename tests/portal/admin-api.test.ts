import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ authUser: null as any, prisma: null as any }))
vi.mock('@/lib/mobile-auth', () => ({ getAuthUser: async () => state.authUser }))
vi.mock('@/lib/prisma', () => ({ get prisma() { return state.prisma } }))
vi.mock('@/lib/audit', () => ({ logAudit: async () => {} }))

import { GET, POST } from '@/app/api/portal-users/route'
import { PATCH as patchUser } from '@/app/api/portal-users/[id]/route'
import { POST as resendInvite } from '@/app/api/portal-users/[id]/invite/route'
import { PATCH as patchAccess } from '@/app/api/portal-access/[clientId]/route'

const json = (url: string, method: string, body: unknown) =>
  new Request(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) })

beforeEach(() => {
  state.prisma = {
    portalUser: { findMany: async () => [], findUnique: async () => null, create: vi.fn(), update: vi.fn() },
    client: { findMany: async () => [], findUnique: async () => null, update: vi.fn() },
  }
})

describe('portal admin routes are admin-only', () => {
  const calls = () => [
    GET(new Request('http://localhost:3000/api/portal-users')),
    POST(json('http://localhost:3000/api/portal-users', 'POST', {})),
    patchUser(json('http://localhost:3000/api/portal-users/x', 'PATCH', {}), params({ id: 'x' })),
    resendInvite(new Request('http://localhost:3000/api/portal-users/x/invite', { method: 'POST' }), params({ id: 'x' })),
    patchAccess(json('http://localhost:3000/api/portal-access/c', 'PATCH', { photoAccess: true }), params({ clientId: 'c' })),
  ]

  it('401 without a staff session', async () => {
    state.authUser = null
    for (const res of await Promise.all(calls())) expect(res.status).toBe(401)
  })

  it('403 for staff who are not admins', async () => {
    state.authUser = { id: 'u1', role: 'user', name: 'Cleaner' }
    for (const res of await Promise.all(calls())) expect(res.status).toBe(403)
  })

  it('admins get through', async () => {
    state.authUser = { id: 'a1', role: 'admin', name: 'Julio' }
    const res = await GET(new Request('http://localhost:3000/api/portal-users'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ users: [], properties: [] })
  })
})

describe('POST /api/portal-users validation', () => {
  beforeEach(() => { state.authUser = { id: 'a1', role: 'admin', name: 'Julio' } })

  it('requires at least one property', async () => {
    const res = await POST(json('http://localhost:3000/api/portal-users', 'POST', { name: 'Carlos', email: 'c@example.com', clientIds: [] }))
    expect(res.status).toBe(400)
    expect(state.prisma.portalUser.create).not.toHaveBeenCalled()
  })

  it('requires a valid email', async () => {
    const res = await POST(json('http://localhost:3000/api/portal-users', 'POST', { name: 'Carlos', email: 'not-an-email', clientIds: ['c1'] }))
    expect(res.status).toBe(400)
  })

  it('drops property ids that do not exist', async () => {
    const res = await POST(json('http://localhost:3000/api/portal-users', 'POST', { name: 'Carlos', email: 'c@example.com', clientIds: ['ghost'] }))
    expect(res.status).toBe(400)
    expect(state.prisma.portalUser.create).not.toHaveBeenCalled()
  })
})
