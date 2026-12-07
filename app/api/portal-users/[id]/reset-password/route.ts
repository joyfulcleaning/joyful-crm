export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { firstIssue, portalPasswordResetSchema, setTemporaryPassword } from '@/lib/portal/admin'

// Joyful resets a portal user's password to a temporary one (typed by the
// admin, or generated). The user is signed out everywhere and must choose a
// new password on their next sign-in. Nothing is emailed.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { id } = await context.params
    const parsed = portalPasswordResetSchema.safeParse((await request.json().catch(() => null)) ?? {})
    if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })

    const existing = await prisma.portalUser.findUnique({ where: { id }, select: { status: true } })
    if (!existing) return NextResponse.json({ error: 'Portal user not found' }, { status: 404 })
    if (existing.status === 'disabled') return NextResponse.json({ error: 'Re-enable this user first.' }, { status: 400 })

    const temporaryPassword = await setTemporaryPassword(id, parsed.data.temporaryPassword)
    logAudit(authUser, 'update', 'portal_user', id, { action: 'password_reset' })
    return NextResponse.json({ temporaryPassword })
  } catch (error) {
    console.error('[POST /api/portal-users/:id/reset-password]', error)
    return NextResponse.json({ error: 'Could not reset the password.' }, { status: 500 })
  }
}
