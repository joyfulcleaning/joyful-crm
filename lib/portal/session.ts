import { prisma } from '@/lib/prisma'
import { hashToken, isTokenShaped, newToken } from './credentials'
import { PORTAL_COOKIE } from './host'

// ─── Client Portal sessions ────────────────────────────────────────────────────
// Deliberately nothing in common with the staff login: a different cookie name,
// an opaque random token instead of a next-auth JWT, and a server-side row
// that is checked (and can be revoked) on every request. `getAuthUser()` — the
// guard on every staff API — never reads this cookie, so a portal session can
// not reach staff routes.

export { PORTAL_COOKIE } from './host'

const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000 // "Remember me": 30 days
const SHORT_MS = 12 * 60 * 60 * 1000 // otherwise a browser-session cookie, 12 h max server-side
const TOUCH_EVERY_MS = 5 * 60 * 1000

export type PortalPrincipal = {
  sessionId: string
  id: string
  name: string
  email: string
  role: string | null
  phone: string | null
  // Joyful set or reset the password: until the user picks their own, the
  // portal only lets them change it (see requirePortalUser).
  mustChangePassword: boolean
  clients: { clientId: string; isPrimary: boolean }[]
}

export type CookieSpec = {
  name: string
  value: string
  httpOnly: boolean
  secure: boolean
  sameSite: 'lax'
  path: string
  maxAge?: number
}

const secure = process.env.NODE_ENV === 'production'

export async function createPortalSession(
  portalUserId: string,
  opts: { remember: boolean; ip?: string | null; userAgent?: string | null },
): Promise<CookieSpec> {
  const token = newToken()
  const ttl = opts.remember ? REMEMBER_MS : SHORT_MS
  await prisma.portalSession.create({
    data: {
      portalUserId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + ttl),
      ipAddress: opts.ip?.slice(0, 100) ?? null,
      userAgent: opts.userAgent?.slice(0, 300) ?? null,
    },
  })
  return {
    name: PORTAL_COOKIE,
    value: token,
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    ...(opts.remember ? { maxAge: Math.floor(ttl / 1000) } : {}),
  }
}

export function clearedPortalCookie(): CookieSpec {
  return { name: PORTAL_COOKIE, value: '', httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: 0 }
}

export async function resolvePortalSession(token: string | null | undefined): Promise<PortalPrincipal | null> {
  if (!isTokenShaped(token)) return null

  const session = await prisma.portalSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      portalUser: {
        select: {
          id: true, name: true, email: true, role: true, phone: true, status: true, mustChangePassword: true,
          clients: { select: { clientId: true, isPrimary: true } },
        },
      },
    },
  })
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) return null

  const user = session.portalUser
  if (!user || user.status !== 'active') return null

  if (!session.lastSeenAt || Date.now() - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    prisma.portalSession
      .update({ where: { id: session.id }, data: { lastSeenAt: new Date() } })
      .catch(() => {})
  }

  return {
    sessionId: session.id,
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone,
    mustChangePassword: user.mustChangePassword,
    clients: user.clients,
  }
}

export async function revokePortalSession(token: string | null | undefined): Promise<void> {
  if (!isTokenShaped(token)) return
  await prisma.portalSession.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  })
}

// Used when a user is disabled or their password changes.
export async function revokeAllPortalSessions(portalUserId: string, exceptSessionId?: string): Promise<void> {
  await prisma.portalSession.updateMany({
    where: { portalUserId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    data: { revokedAt: new Date() },
  })
}

export function readCookie(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim())
      } catch {
        return null
      }
    }
  }
  return null
}

export function clientIp(request: Request): string | null {
  const fwd = request.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim() || null
  return request.headers.get('x-real-ip')
}
