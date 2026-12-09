import { NextResponse } from 'next/server'
import type { NextFetchEvent, NextRequest } from 'next/server'
import { withAuth, type NextRequestWithAuth } from 'next-auth/middleware'
import { crmHostPortalRedirect, isPortalHost, isStaffPage, PORTAL_COOKIE, routeOnPortalHost } from '@/lib/portal/host'

// Next 16 renamed middleware.ts → proxy.ts. Two jobs:
//
// 1. Staff pages (any host but the portal): same next-auth guard middleware.ts
//    had — no session → redirect to /login?callbackUrl=…
// 2. The Client Portal subdomain (portal.*): only portal pages and
//    /api/portal/* exist there; see lib/portal/host.ts for the rules.
// 3. /portal pages on the CRM's domain in production → the subdomain
//    (PORTAL_PUBLIC_URL), so the CRM's address never reaches clients.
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
    // The website's "Client Portal" link lands on /. Without a portal cookie
    // there is nobody to look up: go straight to sign-in, one hop and no
    // database call. With one, the root page checks the session as before.
    if (pathname === '/' && !request.cookies.get(PORTAL_COOKIE)?.value) {
      return NextResponse.redirect(new URL('/login' + search, request.url))
    }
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

  const toSubdomain = crmHostPortalRedirect(pathname, search, {
    publicUrl: process.env.PORTAL_PUBLIC_URL,
    production: process.env.VERCEL_ENV === 'production',
  })
  if (toSubdomain) return NextResponse.redirect(toSubdomain, 308)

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
    '/ai-requests/:path*',
    // Portal pages on the CRM's domain (redirected to the subdomain in production).
    '/portal/:path*',
    // Every path on the portal subdomain (static chunks excluded). Must stay a
    // literal: matchers are read at build time. Mirrors isPortalHost().
    {
      source: '/((?!_next/static|_next/image).*)',
      has: [{ type: 'header', key: 'host', value: 'portal\..*' }],
    },
  ],
}
