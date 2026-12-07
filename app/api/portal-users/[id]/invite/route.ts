export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { issuePortalInvite, PORTAL_USER_ADMIN_SELECT } from '@/lib/portal/admin'

// Send (or re-send) the invitation of a user who hasn't set a password yet.
// Active users who forgot their password use "Forgot password?" instead.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { id } = await context.params
    const existing = await prisma.portalUser.findUnique({ where: { id }, select: { status: true } })
    if (!existing) return NextResponse.json({ error: 'Portal user not found' }, { status: 404 })
    if (existing.status !== 'invited') {
      return NextResponse.json(
        { error: existing.status === 'disabled' ? 'Re-enable this user first.' : 'This user already set a password. They can use “Forgot password?” on the sign-in page.' },
        { status: 400 },
      )
    }

    const invite = await issuePortalInvite(request, id)
    logAudit(authUser, 'update', 'portal_user', id, { action: 'invite_sent', emailSent: invite.emailSent })

    const user = await prisma.portalUser.findUnique({ where: { id }, select: PORTAL_USER_ADMIN_SELECT })
    return NextResponse.json({ user, ...invite })
  } catch (error) {
    console.error('[POST /api/portal-users/:id/invite]', error)
    return NextResponse.json({ error: 'Could not send the invitation.' }, { status: 500 })
  }
}
