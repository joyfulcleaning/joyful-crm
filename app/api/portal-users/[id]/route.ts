export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { revokeAllPortalSessions } from '@/lib/portal/session'
import {
  existingClientIds, firstIssue, isUniqueViolation, pickPrimary,
  PORTAL_USER_ADMIN_SELECT, portalUserUpdateSchema, setPortalUserClients,
} from '@/lib/portal/admin'

// Edit a portal user: profile, properties, or disable / re-enable.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { id } = await context.params
    const existing = await prisma.portalUser.findUnique({
      where: { id },
      select: { id: true, status: true, passwordHash: true, email: true, clients: { select: { clientId: true, isPrimary: true } } },
    })
    if (!existing) return NextResponse.json({ error: 'Portal user not found' }, { status: 404 })

    const parsed = portalUserUpdateSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
    const data = parsed.data

    const update: Record<string, unknown> = {}
    if (data.name !== undefined) update.name = data.name
    if (data.role !== undefined) update.role = data.role
    if (data.phone !== undefined) update.phone = data.phone
    if (data.email !== undefined) update.email = data.email

    let disabling = false
    if (data.status === 'disabled' && existing.status !== 'disabled') {
      disabling = true
      Object.assign(update, { status: 'disabled', inviteTokenHash: null, inviteExpiresAt: null, resetTokenHash: null, resetExpiresAt: null })
    } else if (data.status === 'active' && existing.status === 'disabled') {
      // Someone who never set a password goes back to "invited".
      update.status = existing.passwordHash ? 'active' : 'invited'
    }

    try {
      if (Object.keys(update).length) await prisma.portalUser.update({ where: { id }, data: update })
    } catch (err) {
      if (isUniqueViolation(err)) {
        return NextResponse.json({ error: 'A portal user with that email already exists.' }, { status: 409 })
      }
      throw err
    }

    let clientChange: { clientIds: string[]; primaryClientId: string } | null = null
    if (data.clientIds !== undefined || data.primaryClientId !== undefined) {
      const wanted = data.clientIds ?? existing.clients.map(c => c.clientId)
      const clientIds = await existingClientIds(wanted)
      if (clientIds.length === 0) return NextResponse.json({ error: 'Assign at least one property' }, { status: 400 })
      const currentPrimary = existing.clients.find(c => c.isPrimary)?.clientId
      const primary = pickPrimary(clientIds, data.primaryClientId ?? currentPrimary)
      await setPortalUserClients(id, clientIds, primary)
      clientChange = { clientIds, primaryClientId: primary }
    }

    // Disabling takes effect immediately on every device.
    if (disabling) await revokeAllPortalSessions(id)

    logAudit(authUser, 'update', 'portal_user', id, {
      ...Object.fromEntries(Object.entries(update).filter(([k]) => !k.endsWith('Hash') && !k.endsWith('ExpiresAt'))),
      ...(clientChange ?? {}),
      previousEmail: data.email !== undefined && data.email !== existing.email ? existing.email : undefined,
    })

    const user = await prisma.portalUser.findUnique({ where: { id }, select: PORTAL_USER_ADMIN_SELECT })
    return NextResponse.json({ user })
  } catch (error) {
    console.error('[PATCH /api/portal-users/:id]', error)
    return NextResponse.json({ error: 'Could not update the portal user.' }, { status: 500 })
  }
}
