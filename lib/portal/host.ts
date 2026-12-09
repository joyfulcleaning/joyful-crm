// ─── Client Portal host routing ────────────────────────────────────────────────
// Pure functions (no Prisma, no Next imports) so proxy.ts can use them and the
// tests can exercise every rule without a server.
//
// The portal lives in app/portal/* and is reachable two ways:
//   • On its own subdomain (portal.joyfulcleaningservicesnc.com, or
//     portal.localhost:3000 in dev): URLs are clean — /login, /home — and the
//     proxy rewrites them into /portal/*. Nothing else in the app is reachable
//     on that host: staff pages land on the portal's 404, staff APIs get 404.
//   • On any other host (the CRM domain, Vercel Preview URLs, localhost): the
//     portal is simply at /portal/*, and the staff routes behave exactly as
//     before.

export const PORTAL_PREFIX = '/portal'
export const PORTAL_API_PREFIX = '/api/portal'
// Name of the portal session cookie (lib/portal/session.ts uses this one).
export const PORTAL_COOKIE = 'jp_session'

// Any host whose first label is "portal" is the portal. Kept as a fixed rule
// (not an env var) because proxy.ts's matcher has to be a build-time constant
// and both must agree.
export function isPortalHost(host: string | null | undefined): boolean {
  if (!host) return false
  return /^portal\./i.test(host.trim())
}

// Base path for portal links on a given host: '' on the portal subdomain,
// '/portal' everywhere else.
export function portalBase(host: string | null | undefined): string {
  return isPortalHost(host) ? '' : PORTAL_PREFIX
}

export type PortalHostDecision =
  | { kind: 'pass' }
  | { kind: 'rewrite'; pathname: string }
  | { kind: 'redirect'; pathname: string }
  | { kind: 'notFound' }

function startsWithSegment(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + '/')
}

// On the CRM's own domain in production, portal pages move to the portal
// subdomain, so clients never see (or pass around) the CRM's address. Only
// pages: /api/portal stays where it is. Previews keep /portal so changes can
// be tried there. Returns the absolute URL to redirect to, or null.
export function crmHostPortalRedirect(
  pathname: string,
  search: string,
  opts: { publicUrl: string | undefined; production: boolean },
): string | null {
  const base = opts.publicUrl?.trim().replace(/\/+$/, '')
  if (!opts.production || !base) return null
  if (!startsWithSegment(pathname, PORTAL_PREFIX)) return null
  return base + (pathname.slice(PORTAL_PREFIX.length) || '/') + search
}

// Last path segment has a file extension, e.g. /Joyful.ttf or /icon-192.png.
function looksLikeStaticFile(pathname: string): boolean {
  const last = pathname.slice(pathname.lastIndexOf('/') + 1)
  return /\.[a-z0-9]{2,5}$/i.test(last)
}

// What the proxy does with a request that arrived on the portal host.
export function routeOnPortalHost(pathname: string): PortalHostDecision {
  // Next's own assets (chunks, images, RSC payloads are on page paths).
  if (pathname.startsWith('/_next/')) return { kind: 'pass' }

  // Only the portal API exists on this host.
  if (startsWithSegment(pathname, PORTAL_API_PREFIX)) return { kind: 'pass' }
  if (startsWithSegment(pathname, '/api')) return { kind: 'notFound' }

  // Someone typed the internal prefix: send them to the clean URL.
  if (startsWithSegment(pathname, PORTAL_PREFIX)) {
    const rest = pathname.slice(PORTAL_PREFIX.length)
    return { kind: 'redirect', pathname: rest || '/' }
  }

  // Public files (fonts, logo, icons) are shared with the CRM.
  if (looksLikeStaticFile(pathname)) return { kind: 'pass' }

  // Everything else is a portal page. Staff paths such as /dashboard become
  // /portal/dashboard, which doesn't exist → the portal's own 404.
  return { kind: 'rewrite', pathname: pathname === '/' ? PORTAL_PREFIX : PORTAL_PREFIX + pathname }
}

// Staff pages the proxy protects with next-auth on every non-portal host —
// the list middleware.ts protected before the move to proxy.ts, plus
// /ai-requests (its page shell used to load signed out; its APIs were already
// protected). Keep in step with the matcher in proxy.ts.
export const STAFF_PAGE_PREFIXES = [
  '/dashboard',
  '/calendar',
  '/map',
  '/services',
  '/clients',
  '/staff',
  '/finances',
  '/analytics',
  '/export',
  '/settings',
  '/ai-requests',
] as const

export function isStaffPage(pathname: string): boolean {
  return STAFF_PAGE_PREFIXES.some(p => startsWithSegment(pathname, p))
}
