import { describe, expect, it } from 'vitest'
import { isPortalHost, isStaffPage, portalBase, routeOnPortalHost } from '@/lib/portal/host'

describe('isPortalHost', () => {
  it.each([
    ['portal.joyfulcleaningservicesnc.com', true],
    ['PORTAL.joyfulcleaningservicesnc.com', true],
    ['portal.localhost:3000', true],
    ['joyfulcleaningservicesnc.com', false],
    ['joyful-crm.vercel.app', false],
    ['joyful-crm-git-feature-client-portal-joyful-s-projects.vercel.app', false],
    ['myportal.example.com', false],
    ['localhost:3000', false],
    [null, false],
  ])('%s → %s', (host, expected) => {
    expect(isPortalHost(host)).toBe(expected)
  })

  it('gives clean links on the subdomain and /portal elsewhere', () => {
    expect(portalBase('portal.joyfulcleaningservicesnc.com')).toBe('')
    expect(portalBase('joyful-crm.vercel.app')).toBe('/portal')
  })
})

describe('routeOnPortalHost', () => {
  it('serves the portal root and pages from /portal/*', () => {
    expect(routeOnPortalHost('/')).toEqual({ kind: 'rewrite', pathname: '/portal' })
    expect(routeOnPortalHost('/login')).toEqual({ kind: 'rewrite', pathname: '/portal/login' })
    expect(routeOnPortalHost('/properties/abc')).toEqual({ kind: 'rewrite', pathname: '/portal/properties/abc' })
  })

  it('sends every staff page to the portal namespace (→ portal 404)', () => {
    for (const p of ['/dashboard', '/calendar', '/clients', '/settings/assistants', '/ai-requests', '/finances']) {
      expect(routeOnPortalHost(p)).toEqual({ kind: 'rewrite', pathname: '/portal' + p })
    }
  })

  it('only exposes /api/portal/* — every other API is 404', () => {
    expect(routeOnPortalHost('/api/portal/me')).toEqual({ kind: 'pass' })
    expect(routeOnPortalHost('/api/portal')).toEqual({ kind: 'pass' })
    for (const p of ['/api/services', '/api/clients/1', '/api/auth/session', '/api/portal-users', '/api/portal-access/x', '/api/portalx']) {
      expect(routeOnPortalHost(p)).toEqual({ kind: 'notFound' })
    }
  })

  it('redirects typed /portal URLs to the clean ones', () => {
    expect(routeOnPortalHost('/portal')).toEqual({ kind: 'redirect', pathname: '/' })
    expect(routeOnPortalHost('/portal/home')).toEqual({ kind: 'redirect', pathname: '/home' })
  })

  it('lets Next assets and public files through', () => {
    expect(routeOnPortalHost('/_next/static/chunks/a.js')).toEqual({ kind: 'pass' })
    expect(routeOnPortalHost('/Joyful_logo_transparent.png')).toEqual({ kind: 'pass' })
    expect(routeOnPortalHost('/Joyful.ttf')).toEqual({ kind: 'pass' })
  })
})

describe('isStaffPage (same list the old middleware.ts protected)', () => {
  it('matches the protected sections and their sub-paths only', () => {
    expect(isStaffPage('/dashboard')).toBe(true)
    expect(isStaffPage('/settings/assistants')).toBe(true)
    expect(isStaffPage('/dashboardx')).toBe(false)
    expect(isStaffPage('/login')).toBe(false)
    expect(isStaffPage('/portal/home')).toBe(false)
    expect(isStaffPage('/e/abc')).toBe(false)
  })
})
