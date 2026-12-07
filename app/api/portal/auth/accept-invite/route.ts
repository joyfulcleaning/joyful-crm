export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { hashPassword, hashToken, isTokenShaped, passwordProblem } from '@/lib/portal/credentials'
import { clientIp, createPortalSession } from '@/lib/portal/session'
import { badRequest, readJson, tooManyAttempts, withinPortalLimits } from '@/lib/portal/http'

const EXPIRED = 'This invitation link has expired or was already used. Ask Joyful to send you a new one.'

// Sets the password of an invited portal user and signs them in.
export async function POST(request: Request) {
  try {
    if (!withinPortalLimits(request, 'invite', null, 0, 20)) return tooManyAttempts()
    const body = await readJson(request)
    const token = body?.token
    const password = body?.password
    if (!isTokenShaped(token)) return NextResponse.json({ error: EXPIRED }, { status: 400 })
    const problem = passwordProblem(password)
    if (problem) return badRequest(problem)

    const user = await prisma.portalUser.findUnique({
      where: { inviteTokenHash: hashToken(token) },
      select: { id: true, status: true, inviteExpiresAt: true },
    })
    if (!user || user.status === 'disabled' || !user.inviteExpiresAt || user.inviteExpiresAt.getTime() <= Date.now()) {
      return NextResponse.json({ error: EXPIRED }, { status: 400 })
    }

    await prisma.portalUser.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(password as string),
        status: 'active',
        inviteTokenHash: null,
        inviteExpiresAt: null,
        resetTokenHash: null,
        resetExpiresAt: null,
        lastLoginAt: new Date(),
      },
    })

    const cookie = await createPortalSession(user.id, {
      remember: false,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent'),
    })
    const res = NextResponse.json({ ok: true })
    res.cookies.set(cookie)
    return res
  } catch (error) {
    console.error('[POST /api/portal/auth/accept-invite]', error)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
