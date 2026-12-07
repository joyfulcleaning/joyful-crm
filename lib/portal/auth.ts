import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { PORTAL_COOKIE, PortalPrincipal, readCookie, resolvePortalSession } from './session'

// ─── Client Portal authorisation ───────────────────────────────────────────────
// Every portal route handler starts with requirePortalUser(request); every
// portal page with getPortalUserFromCookies(). Which properties a user may see
// comes only from PortalUserClient (loaded with the session) — never from
// anything the browser sends.

export async function getPortalUser(request: Request): Promise<PortalPrincipal | null> {
  return resolvePortalSession(readCookie(request.headers.get('cookie'), PORTAL_COOKIE))
}

// Server Components (pages and layouts) don't get a Request object.
export async function getPortalUserFromCookies(): Promise<PortalPrincipal | null> {
  const store = await cookies()
  return resolvePortalSession(store.get(PORTAL_COOKIE)?.value)
}

export type PortalGuard =
  | { user: PortalPrincipal; response?: undefined }
  | { user?: undefined; response: NextResponse }

export async function requirePortalUser(request: Request): Promise<PortalGuard> {
  const user = await getPortalUser(request)
  if (!user) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  return { user }
}

export function portalClientIds(user: PortalPrincipal): string[] {
  return user.clients.map(c => c.clientId)
}

export function canAccessClient(user: PortalPrincipal, clientId: string | null | undefined): boolean {
  return !!clientId && user.clients.some(c => c.clientId === clientId)
}

// The property a new request defaults to: the one marked primary, else the
// first assigned.
export function primaryClientId(user: PortalPrincipal): string | null {
  return (user.clients.find(c => c.isPrimary) ?? user.clients[0])?.clientId ?? null
}

export function forbidden(): NextResponse {
  return NextResponse.json({ error: 'You do not have access to this property.' }, { status: 403 })
}
