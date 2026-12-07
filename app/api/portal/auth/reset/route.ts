export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { hashPassword, hashToken, isTokenShaped, passwordProblem } from '@/lib/portal/credentials'
import { clientIp, createPortalSession, revokeAllPortalSessions } from '@/lib/portal/session'
import { badRequest, readJson, tooManyAttempts, withinPortalLimits } from '@/lib/portal/http'

const EXPIRED = 'This reset link has expired or was already used. Request a new one from the sign-in page.'

export async function POST(request: Request) {
  try {
    if (!withinPortalLimits(request, 'reset', null, 0, 20)) return tooManyAttempts()
    const body = await readJson(request)
    const token = body?.token
    const password = body?.password
    if (!isTokenShaped(token)) return NextResponse.json({ error: EXPIRED }, { status: 400 })
    const problem = passwordProblem(password)
    if (problem) return badRequest(problem)

    const user = await prisma.portalUser.findUnique({
      where: { resetTokenHash: hashToken(token) },
      select: { id: true, status: true, resetExpiresAt: true },
    })
    if (!user || user.status !== 'active' || !user.resetExpiresAt || user.resetExpiresAt.getTime() <= Date.now()) {
      return NextResponse.json({ error: EXPIRED }, { status: 400 })
    }

    await prisma.portalUser.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(password as string),
        mustChangePassword: false,
        resetTokenHash: null,
        resetExpiresAt: null,
        lastLoginAt: new Date(),
      },
    })
    // A reset signs out every other device.
    await revokeAllPortalSessions(user.id)

    const cookie = await createPortalSession(user.id, {
      remember: false,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent'),
    })
    const res = NextResponse.json({ ok: true })
    res.cookies.set(cookie)
    return res
  } catch (error) {
    console.error('[POST /api/portal/auth/reset]', error)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
