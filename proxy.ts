import { NextResponse } from 'next/server'
import type { NextFetchEvent, NextRequest } from 'next/server'
import { withAuth, type NextRequestWithAuth } from 'next-auth/middleware'
import { isPortalHost, isStaffPage, routeOnPortalHost } from '@/lib/portal/host'

// Next 16 renamed middleware.ts → proxy.ts. Two jobs:
//
// 1. Staff pages (any host but the portal): same next-auth guard middleware.ts
//    had — no session → redirect to /login?callbackUrl=…
// 2. The Client Portal subdomain (portal.*): only portal pages and
//    /api/portal/* exist there; see lib/portal/host.ts for the rules.
//
// Portal sessions are never checked here — every portal page and route
// verifies its own session server-side (lib/portal/auth.ts).

const staffAuth = withAuth({
  pages: {
    signIn: '/login',
  },
})

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const { pathname, search } = request.nextUrl

  if (isPortalHost(request.headers.get('host'))) {
    const decision = routeOnPortalHost(pathname)
    switch (decision.kind) {
      case 'pass':
        return NextResponse.next()
      case 'notFound':
        return NextResponse.json({ error: 'Not found' }, { status: 404 })
      case 'redirect':
        return NextResponse.redirect(new URL(decision.pathname + search, request.url))
      case 'rewrite':
        return NextResponse.rewrite(new URL(decision.pathname + search, request.url))
    }
  }

  if (isStaffPage(pathname)) {
    return (await staffAuth(request as NextRequestWithAuth, event)) ?? NextResponse.next()
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    // Staff pages — unchanged from the old middleware.ts.
    '/dashboard/:path*',
    '/calendar/:path*',
    '/map/:path*',
    '/services/:path*',
    '/clients/:path*',
    '/staff/:path*',
    '/finances/:path*',
    '/analytics/:path*',
    '/export/:path*',
    '/settings/:path*',
    // Every path on the portal subdomain (static chunks excluded). Must stay a
    // literal: matchers are read at build time. Mirrors isPortalHost().
    {
      source: '/((?!_next/static|_next/image).*)',
      has: [{ type: 'header', key: 'host', value: 'portal\..*' }],
    },
  ],
}
