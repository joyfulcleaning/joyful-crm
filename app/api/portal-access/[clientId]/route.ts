export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'

// Client Portal settings of one property: completion photos and the
// day-before reminder emails and the "service completed" emails to its
// portal users. Admin only.

async function admin(request: Request) {
  const authUser = await getAuthUser(request)
  if (!authUser) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (authUser.role !== 'admin') return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { authUser }
}

const SELECT = { id: true, name: true, portalPhotoAccess: true, portalReminders: true, portalCompletedEmails: true } as const

export async function GET(request: Request, context: { params: Promise<{ clientId: string }> }) {
  try {
    const a = await admin(request)
    if (a.response) return a.response
    const { clientId } = await context.params
    const client = await prisma.client.findUnique({ where: { id: clientId }, select: SELECT })
    if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 })
    return NextResponse.json(client)
  } catch (error) {
    console.error('[GET /api/portal-access/:clientId]', error)
    return NextResponse.json({ error: 'Could not load portal settings.' }, { status: 500 })
  }
}

// { photoAccess?: boolean, reminders?: boolean, completedEmails?: boolean }
export async function PATCH(request: Request, context: { params: Promise<{ clientId: string }> }) {
  try {
    const a = await admin(request)
    if (a.response) return a.response
    const { clientId } = await context.params
    const body = await request.json().catch(() => null)
    const data: { portalPhotoAccess?: boolean; portalReminders?: boolean; portalCompletedEmails?: boolean } = {}
    if (typeof body?.photoAccess === 'boolean') data.portalPhotoAccess = body.photoAccess
    if (typeof body?.reminders === 'boolean') data.portalReminders = body.reminders
    if (typeof body?.completedEmails === 'boolean') data.portalCompletedEmails = body.completedEmails
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'photoAccess, reminders or completedEmails must be true or false' }, { status: 400 })
    }

    const exists = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } })
    if (!exists) return NextResponse.json({ error: 'Client not found' }, { status: 404 })

    const client = await prisma.client.update({ where: { id: clientId }, data, select: SELECT })
    logAudit(a.authUser, 'update', 'client', client.id, { name: client.name, ...data })
    return NextResponse.json(client)
  } catch (error) {
    console.error('[PATCH /api/portal-access/:clientId]', error)
    return NextResponse.json({ error: 'Could not update portal settings.' }, { status: 500 })
  }
}
