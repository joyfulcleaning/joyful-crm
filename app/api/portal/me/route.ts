export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { loadPortalProperties } from '@/lib/portal/properties'
import { prisma } from '@/lib/prisma'
import { readJson } from '@/lib/portal/http'

// The signed-in portal user's profile and the properties assigned to them.
export async function GET(request: Request) {
  try {
    const guard = await requirePortalUser(request, { allowPendingPasswordChange: true })
    if (guard.response) return guard.response
    const { user } = guard
    const prefs = await prisma.portalUser.findUnique({ where: { id: user.id }, select: { notifyEmail: true } })
    return NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone, mustChangePassword: user.mustChangePassword, notifyEmail: prefs?.notifyEmail ?? true },
      properties: await loadPortalProperties(user),
    })
  } catch (error) {
    console.error('[GET /api/portal/me]', error)
    return NextResponse.json({ error: 'Could not load your account.' }, { status: 500 })
  }
}

// PATCH { notifyEmail: boolean } — the user's own email preference. Name,
// email and phone are set by Joyful and can't be changed here.
export async function PATCH(request: Request) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    const body = await readJson(request)
    if (typeof body?.notifyEmail !== 'boolean') return NextResponse.json({ error: 'notifyEmail must be true or false' }, { status: 400 })
    const updated = await prisma.portalUser.update({ where: { id: guard.user.id }, data: { notifyEmail: body.notifyEmail }, select: { notifyEmail: true } })
    return NextResponse.json(updated)
  } catch (error) {
    console.error('[PATCH /api/portal/me]', error)
    return NextResponse.json({ error: 'Could not save your preference.' }, { status: 500 })
  }
}
