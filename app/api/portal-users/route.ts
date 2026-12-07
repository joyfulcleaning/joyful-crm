export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import {
  existingClientIds, firstIssue, isUniqueViolation, issuePortalInvite, pickPrimary,
  PORTAL_USER_ADMIN_SELECT, portalUserCreateSchema, setPortalUserClients,
} from '@/lib/portal/admin'

// Client Portal users, managed from Clients → Portal. Staff session, admin only.

export async function GET(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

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
    const primary = pickPrimary(clientIds, data.primaryClientId)

    let created
    try {
      created = await prisma.portalUser.create({
        data: {
          name: data.name,
          role: data.role,
          email: data.email,
          phone: data.phone,
          status: 'invited',
          invitedById: authUser.id,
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

    const invite = data.sendInvite ? await issuePortalInvite(request, created.id) : null

    logAudit(authUser, 'create', 'portal_user', created.id, {
      name: data.name, email: data.email, clientIds, primaryClientId: primary, invited: !!invite,
    })

    const user = await prisma.portalUser.findUnique({ where: { id: created.id }, select: PORTAL_USER_ADMIN_SELECT })
    return NextResponse.json({ user, ...(invite ?? {}) })
  } catch (error) {
    console.error('[POST /api/portal-users]', error)
    return NextResponse.json({ error: 'Could not create the portal user.' }, { status: 500 })
  }
}
