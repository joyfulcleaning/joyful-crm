export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requirePortalUser } from '@/lib/portal/auth'
import { hashPassword, passwordProblem, verifyPassword } from '@/lib/portal/credentials'
import { revokeAllPortalSessions } from '@/lib/portal/session'
import { badRequest, readJson, tooManyAttempts, withinPortalLimits } from '@/lib/portal/http'

export async function POST(request: Request) {
  try {
    const guard = await requirePortalUser(request, { allowPendingPasswordChange: true })
    if (guard.response) return guard.response
    const { user } = guard

    if (!withinPortalLimits(request, 'change-password', user.email, 10, 30)) return tooManyAttempts()
    const body = await readJson(request)
    const current = typeof body?.currentPassword === 'string' ? body.currentPassword : ''
    const next = body?.newPassword
    const problem = passwordProblem(next)
    if (problem) return badRequest(problem)
    if (next === current) return badRequest('Choose a password different from the current one.')

    const row = await prisma.portalUser.findUnique({ where: { id: user.id }, select: { passwordHash: true } })
    if (!(await verifyPassword(current, row?.passwordHash))) {
      return badRequest('Your current password is incorrect.')
    }

    await prisma.portalUser.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(next as string), mustChangePassword: false, resetTokenHash: null, resetExpiresAt: null },
    })
    // Keep this device signed in; sign out every other one.
    await revokeAllPortalSessions(user.id, user.sessionId)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('[POST /api/portal/auth/change-password]', error)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
