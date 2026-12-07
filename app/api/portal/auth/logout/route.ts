export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { clearedPortalCookie, PORTAL_COOKIE, readCookie, revokePortalSession } from '@/lib/portal/session'

export async function POST(request: Request) {
  try {
    await revokePortalSession(readCookie(request.headers.get('cookie'), PORTAL_COOKIE))
  } catch (error) {
    console.error('[POST /api/portal/auth/logout]', error)
  }
  const res = NextResponse.json({ ok: true })
  res.cookies.set(clearedPortalCookie())
  return res
}
