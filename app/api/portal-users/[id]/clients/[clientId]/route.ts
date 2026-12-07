export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { revokeAllPortalSessions } from '@/lib/portal/session'

// Removes one property from a portal user (from that client's profile). If it
// was their last property the account is disabled, so nobody is left signed
// in to an empty portal.
export async function DELETE(request: Request, context: { params: Promise<{ id: string; clientId: string }> }) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { id, clientId } = await context.params
    const user = await prisma.portalUser.findUnique({
      where: { id },
      select: { id: true, clients: { select: { clientId: true, isPrimary: true } } },
    })
    if (!user) return NextResponse.json({ error: 'Portal user not found' }, { status: 404 })
    const link = user.clients.find(c => c.clientId === clientId)
    if (!link) return NextResponse.json({ error: 'This person has no access to that property.' }, { status: 404 })

    await prisma.portalUserClient.delete({ where: { portalUserId_clientId: { portalUserId: id, clientId } } })
    const remaining = user.clients.filter(c => c.clientId !== clientId)

    let disabled = false
    if (remaining.length === 0) {
      await prisma.portalUser.update({ where: { id }, data: { status: 'disabled', resetTokenHash: null, resetExpiresAt: null } })
      await revokeAllPortalSessions(id)
      disabled = true
    } else if (link.isPrimary) {
      await prisma.portalUserClient.update({
        where: { portalUserId_clientId: { portalUserId: id, clientId: remaining[0].clientId } },
        data: { isPrimary: true },
      })
    }

    logAudit(authUser, 'update', 'portal_user', id, { action: 'property_removed', clientId, disabled })
    return NextResponse.json({ ok: true, disabled })
  } catch (error) {
    console.error('[DELETE /api/portal-users/:id/clients/:clientId]', error)
    return NextResponse.json({ error: 'Could not remove access.' }, { status: 500 })
  }
}
