import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addClient, addSession, createFakeDb, fakePrisma, req } from './fake-db'

const db = vi.hoisted(() => ({ current: null as any }))
vi.mock('@/lib/prisma', () => ({
  get prisma() { return db.current },
}))

import { createFakeDb as _c } from './fake-db'
import { GET as getProperty } from '@/app/api/portal/properties/[id]/route'
import { GET as getMe } from '@/app/api/portal/me/route'
import { GET as getLists } from '@/app/api/portal/lists/route'

let data: ReturnType<typeof _c>
const params = (id: string) => ({ params: Promise.resolve({ id }) })
const url = (id: string) => `http://localhost:3000/api/portal/properties/${id}`

beforeEach(() => {
  data = createFakeDb()
  db.current = fakePrisma(data)
  addClient(data, 'prop-A', 'The One at Fayetteville')
  addClient(data, 'prop-B', 'West End at Fayetteville')
})

describe('GET /api/portal/properties/:id', () => {
  it('401 without a portal session', async () => {
    const res = await getProperty(req(url('prop-A')), params('prop-A'))
    expect(res.status).toBe(401)
  })

  it('200 for a property assigned to the user — portal fields only', async () => {
    const token = addSession(data)
    const res = await getProperty(req(url('prop-A'), { cookie: `jp_session=${token}` }), params('prop-A'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ id: 'prop-A', name: 'The One at Fayetteville', isPrimary: true, photoAccess: false })
    const raw = JSON.stringify(body)
    expect(raw).not.toContain('INTERNAL NOTE')
    expect(raw).not.toContain('office@property.com')
    expect(body).not.toHaveProperty('priceRef')
  })

  it('403 for any other existing property', async () => {
    const token = addSession(data)
    const res = await getProperty(req(url('prop-B'), { cookie: `jp_session=${token}` }), params('prop-B'))
    expect(res.status).toBe(403)
    expect(JSON.stringify(await res.json())).not.toContain('West End')
  })

  it('403 (same answer) for an id that does not exist', async () => {
    const token = addSession(data)
    const res = await getProperty(req(url('nope'), { cookie: `jp_session=${token}` }), params('nope'))
    expect(res.status).toBe(403)
  })

  it.each([
    ['revoked session', { revoked: true }],
    ['expired session', { expired: true }],
    ['disabled user', { status: 'disabled' }],
  ])('401 for a %s', async (_label, opts) => {
    const token = addSession(data, opts)
    const res = await getProperty(req(url('prop-A'), { cookie: `jp_session=${token}` }), params('prop-A'))
    expect(res.status).toBe(401)
  })

  it('401 for a forged cookie value', async () => {
    const res = await getProperty(req(url('prop-A'), { cookie: `jp_session=${'A'.repeat(43)}` }), params('prop-A'))
    expect(res.status).toBe(401)
  })
})

describe('GET /api/portal/me', () => {
  it('lists only the assigned properties', async () => {
    const token = addSession(data, { clients: [{ clientId: 'prop-B', isPrimary: true }] })
    const res = await getMe(req('http://localhost:3000/api/portal/me', { cookie: `jp_session=${token}` }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.properties.map((p: any) => p.id)).toEqual(['prop-B'])
    expect(body.user).toEqual({ id: 'pu-1', name: 'Carlos Rivera', email: 'carlos@example.com', role: 'Maintenance Supervisor', phone: null, mustChangePassword: false, notifyEmail: true })
  })

  it('401 without a session', async () => {
    expect((await getMe(req('http://localhost:3000/api/portal/me'))).status).toBe(401)
  })
})

describe('GET /api/portal/lists', () => {
  it('uses the CRM lists, without fee-only service types', async () => {
    const token = addSession(data)
    const body = await (await getLists(req('http://localhost:3000/api/portal/lists', { cookie: `jp_session=${token}` }))).json()
    expect(body.roomSizes).toEqual(['1BR', '2BR', '3BR', 'Office/Amenities', 'Other'])
    expect(body.serviceTypes).not.toContain('Cancellation Fee')
    expect(body.serviceTypes).not.toContain('Inspection Fee')
    expect(body.serviceTypes).toContain('Move In/Out')
    expect(body.serviceTypes).toHaveLength(14)
  })
})

describe('temporary password from Joyful', () => {
  it('blocks portal data until the user picks their own password', async () => {
    const token = addSession(data, { mustChangePassword: true })
    const cookie = `jp_session=${token}`
    const prop = await getProperty(req(url('prop-A'), { cookie }), params('prop-A'))
    expect(prop.status).toBe(403)
    expect((await prop.json()).code).toBe('password_change_required')
    const lists = await getLists(req('http://localhost:3000/api/portal/lists', { cookie }))
    expect(lists.status).toBe(403)
  })

  it('still lets them read their profile (to show the change-password screen)', async () => {
    const token = addSession(data, { mustChangePassword: true })
    const me = await getMe(req('http://localhost:3000/api/portal/me', { cookie: `jp_session=${token}` }))
    expect(me.status).toBe(200)
    expect((await me.json()).user.mustChangePassword).toBe(true)
  })
})
