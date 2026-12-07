export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'

// Turns Client Portal photo access on or off for one property. Admin only.
export async function PATCH(request: Request, context: { params: Promise<{ clientId: string }> }) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { clientId } = await context.params
    const body = await request.json().catch(() => null)
    if (typeof body?.photoAccess !== 'boolean') {
      return NextResponse.json({ error: 'photoAccess must be true or false' }, { status: 400 })
    }

    const exists = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } })
    if (!exists) return NextResponse.json({ error: 'Client not found' }, { status: 404 })

    const client = await prisma.client.update({
      where: { id: clientId },
      data: { portalPhotoAccess: body.photoAccess },
      select: { id: true, name: true, portalPhotoAccess: true },
    })
    logAudit(authUser, 'update', 'client', client.id, { name: client.name, portalPhotoAccess: client.portalPhotoAccess })
    return NextResponse.json(client)
  } catch (error) {
    console.error('[PATCH /api/portal-access/:clientId]', error)
    return NextResponse.json({ error: 'Could not update photo access.' }, { status: 500 })
  }
}
