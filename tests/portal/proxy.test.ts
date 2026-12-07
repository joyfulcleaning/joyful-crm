import { describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { encode } from 'next-auth/jwt'
import { proxy } from '@/proxy'

const PORTAL = 'portal.joyfulcleaningservicesnc.com'
const CRM = 'joyful-crm.vercel.app'
const event = {} as any

function request(host: string, path: string, cookie?: string) {
  const headers: Record<string, string> = { host }
  if (cookie) headers.cookie = cookie
  return new NextRequest(`https://${host}${path}`, { headers })
}

async function staffCookie() {
  const token = await encode({ token: { id: 'staff-1', role: 'admin', name: 'Admin' }, secret: process.env.NEXTAUTH_SECRET! })
  return `__Secure-next-auth.session-token=${token}; next-auth.session-token=${token}`
}

describe('proxy on the portal subdomain', () => {
  it('rewrites pages into /portal', async () => {
    const res = await proxy(request(PORTAL, '/'), event)
    expect(res.headers.get('x-middleware-rewrite')).toBe(`https://${PORTAL}/portal`)
  })

  it('staff pages land on the portal 404, even with a staff session', async () => {
    const res = await proxy(request(PORTAL, '/dashboard', await staffCookie()), event)
    expect(res.headers.get('x-middleware-rewrite')).toBe(`https://${PORTAL}/portal/dashboard`)
  })

  it('staff APIs are 404', async () => {
    const res = await proxy(request(PORTAL, '/api/services', await staffCookie()), event)
    expect(res.status).toBe(404)
  })

  it('portal APIs pass through', async () => {
    const res = await proxy(request(PORTAL, '/api/portal/me'), event)
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })
})

describe('proxy on the CRM / Preview hosts — staff pages behave as before', () => {
  it.each(['/dashboard', '/calendar', '/map', '/services', '/clients', '/staff', '/finances', '/analytics', '/export', '/settings', '/settings/assistants'])(
    '%s without a session → /login?callbackUrl=…',
    async (path) => {
      const res = await proxy(request(CRM, path), event)
      expect(res.status).toBe(307)
      const location = new URL(res.headers.get('location')!)
      expect(location.pathname).toBe('/login')
      expect(location.searchParams.get('callbackUrl')).toBe(path)
    },
  )

  it('a portal session does not open staff pages', async () => {
    const res = await proxy(request(CRM, '/dashboard', `jp_session=${'A'.repeat(43)}`), event)
    expect(res.status).toBe(307)
    expect(new URL(res.headers.get('location')!).pathname).toBe('/login')
  })

  it('a staff session opens staff pages', async () => {
    const res = await proxy(request(CRM, '/dashboard', await staffCookie()), event)
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })

  it('the portal is reachable at /portal on Preview/CRM hosts', async () => {
    const res = await proxy(request(CRM, '/portal/login'), event)
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })
})
