export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { normalizeEmail, verifyPassword } from '@/lib/portal/credentials'
import { clientIp, createPortalSession } from '@/lib/portal/session'
import { badRequest, readJson, tooManyAttempts, withinPortalLimits } from '@/lib/portal/http'

const WRONG = 'Email or password is incorrect.'

export async function POST(request: Request) {
  try {
    const body = await readJson(request)
    const email = normalizeEmail(body?.email)
    const password = typeof body?.password === 'string' ? body.password : ''
    if (!email || !password || email.length > 200 || password.length > 200) {
      return badRequest('Enter your email and password.')
    }
    if (!withinPortalLimits(request, 'login', email, 10, 30)) return tooManyAttempts()

    const user = await prisma.portalUser.findUnique({
      where: { email },
      select: { id: true, status: true, passwordHash: true, mustChangePassword: true },
    })
    // Disabled accounts fail exactly like a wrong password, so the response
    // never reveals which emails exist.
    const ok = await verifyPassword(password, user?.status === 'active' ? user.passwordHash : null)
    if (!user || !ok) return NextResponse.json({ error: WRONG }, { status: 401 })

    const cookie = await createPortalSession(user.id, {
      remember: body?.remember === true,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent'),
    })
    await prisma.portalUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })

    const res = NextResponse.json({ ok: true, mustChangePassword: user.mustChangePassword })
    res.cookies.set(cookie)
    return res
  } catch (error) {
    console.error('[POST /api/portal/auth/login]', error)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
