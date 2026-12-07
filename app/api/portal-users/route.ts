export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import {
  existingClientIds, firstIssue, isUniqueViolation, pickPrimary,
  PORTAL_USER_ADMIN_SELECT, portalUserCreateSchema, setPortalUserClients, setTemporaryPassword,
} from '@/lib/portal/admin'

// Client Portal users. Managed from the client's profile and Clients → Portal.
// Staff session, admin only.

// ?clientId=… limits the list to the people with access to that property.
export async function GET(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const clientId = new URL(request.url).searchParams.get('clientId')
    if (clientId) {
      const users = await prisma.portalUser.findMany({
        where: { clients: { some: { clientId } } },
        select: PORTAL_USER_ADMIN_SELECT,
        orderBy: { name: 'asc' },
      })
      return NextResponse.json({ users })
    }

    const [users, properties] = await Promise.all([
      prisma.portalUser.findMany({ select: PORTAL_USER_ADMIN_SELECT, orderBy: { name: 'asc' } }),
      prisma.client.findMany({
        where: { status: 'active' },
        select: { id: true, name: true, type: true, propertyCode: true, portalPhotoAccess: true, management: { select: { name: true } } },
        orderBy: { name: 'asc' },
      }),
    ])
    return NextResponse.json({ users, properties })
  } catch (error) {
    console.error('[GET /api/portal-users]', error)
    return NextResponse.json({ error: 'Could not load portal users.' }, { status: 500 })
  }
}

// Gives someone portal access. If that work email already has an account
// (one person managing several properties), the properties are added to it
// and its password is left alone.
export async function POST(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const parsed = portalUserCreateSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
    const data = parsed.data

    const clientIds = await existingClientIds(data.clientIds)
    if (clientIds.length === 0) return NextResponse.json({ error: 'Assign at least one property' }, { status: 400 })

    const existing = await prisma.portalUser.findUnique({
      where: { email: data.email },
      select: { id: true, status: true, clients: { select: { clientId: true, isPrimary: true } } },
    })
    if (existing) {
      if (existing.status === 'disabled') {
        return NextResponse.json({ error: 'That email belongs to a disabled portal user. Re-enable them in Clients → Portal first.' }, { status: 409 })
      }
      const merged = Array.from(new Set([...existing.clients.map(c => c.clientId), ...clientIds]))
      const primary = existing.clients.find(c => c.isPrimary)?.clientId ?? pickPrimary(merged, data.primaryClientId)
      await setPortalUserClients(existing.id, merged, primary)
      logAudit(authUser, 'update', 'portal_user', existing.id, { action: 'properties_added', clientIds })
      const user = await prisma.portalUser.findUnique({ where: { id: existing.id }, select: PORTAL_USER_ADMIN_SELECT })
      return NextResponse.json({ user, linkedExisting: true })
    }

    const primary = pickPrimary(clientIds, data.primaryClientId)
    let created
    try {
      created = await prisma.portalUser.create({
        data: {
          name: data.name,
          role: data.role,
          email: data.email,
          phone: data.phone,
          status: 'active',
          mustChangePassword: true,
          createdById: authUser.id,
        },
        select: { id: true },
      })
    } catch (err) {
      if (isUniqueViolation(err)) {
        return NextResponse.json({ error: 'A portal user with that email already exists.' }, { status: 409 })
      }
      throw err
    }
    await setPortalUserClients(created.id, clientIds, primary)
    const temporaryPassword = await setTemporaryPassword(created.id, data.temporaryPassword)

    logAudit(authUser, 'create', 'portal_user', created.id, {
      name: data.name, email: data.email, clientIds, primaryClientId: primary,
    })

    const user = await prisma.portalUser.findUnique({ where: { id: created.id }, select: PORTAL_USER_ADMIN_SELECT })
    return NextResponse.json({ user, temporaryPassword })
  } catch (error) {
    console.error('[POST /api/portal-users]', error)
    return NextResponse.json({ error: 'Could not create the portal user.' }, { status: 500 })
  }
}
