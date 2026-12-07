export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { actionError, tooManyAttempts, withinPortalLimits } from '@/lib/portal/http'
import { acceptDate } from '@/lib/portal/request-actions'
import { portalLinkBase } from '@/lib/portal/emails'

// The client accepts the date Joyful proposed → the service is created.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    if (!withinPortalLimits(request, 'request-action', guard.user.id, 40, 80)) return tooManyAttempts()
    const { id } = await context.params
    await acceptDate(guard.user, id, portalLinkBase(request))
    return NextResponse.json({ ok: true })
  } catch (error) {
    return actionError(error, 'POST /api/portal/requests/:id/accept-date', 'Could not accept the date.')
  }
}
