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
    const res = await proxy(request(PORTAL, '/home'), event)
    expect(res.headers.get('x-middleware-rewrite')).toBe(`https://${PORTAL}/portal/home`)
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
  it.each(['/dashboard', '/calendar', '/map', '/services', '/clients', '/staff', '/finances', '/analytics', '/export', '/settings', '/settings/assistants', '/ai-requests'])(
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

describe('portal pages on the CRM domain', () => {
  const env = { ...process.env }
  const withEnv = async (vars: Record<string, string | undefined>, fn: () => Promise<void>) => {
    for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    try { await fn() } finally { for (const k of Object.keys(vars)) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k] } }
  }

  it('production: /portal/* moves to the subdomain (permanent), query kept', async () => {
    await withEnv({ VERCEL_ENV: 'production', PORTAL_PUBLIC_URL: 'https://portal.joyfulcleaningservicesnc.com/' }, async () => {
      for (const [path, to] of [
        ['/portal', 'https://portal.joyfulcleaningservicesnc.com/'],
        ['/portal/login', 'https://portal.joyfulcleaningservicesnc.com/login'],
        ['/portal/reset/abc?x=1', 'https://portal.joyfulcleaningservicesnc.com/reset/abc?x=1'],
      ]) {
        const res = await proxy(request(CRM, path), event)
        expect(res.status).toBe(308)
        expect(res.headers.get('location')).toBe(to)
      }
    })
  })

  it('production: staff pages and the portal API on the CRM domain are untouched', async () => {
    await withEnv({ VERCEL_ENV: 'production', PORTAL_PUBLIC_URL: 'https://portal.joyfulcleaningservicesnc.com' }, async () => {
      const staff = await proxy(request(CRM, '/dashboard'), event)
      expect(new URL(staff.headers.get('location')!).pathname).toBe('/login')
      const api = await proxy(request(CRM, '/api/portal/me'), event)
      expect(api.headers.get('x-middleware-next')).toBe('1')
      const portalish = await proxy(request(CRM, '/portalx'), event)
      expect(portalish.headers.get('x-middleware-next')).toBe('1')
    })
  })

  it('previews (and production without PORTAL_PUBLIC_URL) keep /portal', async () => {
    await withEnv({ VERCEL_ENV: 'preview', PORTAL_PUBLIC_URL: 'https://portal.joyfulcleaningservicesnc.com' }, async () => {
      const res = await proxy(request('joyful-crm-git-feature.vercel.app', '/portal/login'), event)
      expect(res.headers.get('x-middleware-next')).toBe('1')
    })
    await withEnv({ VERCEL_ENV: 'production', PORTAL_PUBLIC_URL: undefined }, async () => {
      const res = await proxy(request(CRM, '/portal/login'), event)
      expect(res.headers.get('x-middleware-next')).toBe('1')
    })
  })

  it('on the subdomain itself, /portal/* still goes to the clean URL', async () => {
    await withEnv({ VERCEL_ENV: 'production', PORTAL_PUBLIC_URL: 'https://portal.joyfulcleaningservicesnc.com' }, async () => {
      const res = await proxy(request(PORTAL, '/portal/home'), event)
      expect(new URL(res.headers.get('location')!).pathname).toBe('/home')
    })
  })
})

describe('portal root on the subdomain', () => {
  it('no portal cookie → straight to /login (no database call)', async () => {
    const res = await proxy(request(PORTAL, '/'), event)
    expect(res.status).toBe(307)
    expect(new URL(res.headers.get('location')!).pathname).toBe('/login')
  })
  it('with a portal cookie → the root page decides (Home or sign-in)', async () => {
    const res = await proxy(request(PORTAL, '/', `jp_session=${'A'.repeat(43)}`), event)
    expect(res.headers.get('x-middleware-rewrite')).toBe(`https://${PORTAL}/portal`)
  })
})
