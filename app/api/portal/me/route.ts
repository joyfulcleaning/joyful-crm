export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { loadPortalProperties } from '@/lib/portal/properties'

// The signed-in portal user's profile and the properties assigned to them.
export async function GET(request: Request) {
  try {
    const guard = await requirePortalUser(request, { allowPendingPasswordChange: true })
    if (guard.response) return guard.response
    const { user } = guard
    return NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone, mustChangePassword: user.mustChangePassword },
      properties: await loadPortalProperties(user),
    })
  } catch (error) {
    console.error('[GET /api/portal/me]', error)
    return NextResponse.json({ error: 'Could not load your account.' }, { status: 500 })
  }
}
