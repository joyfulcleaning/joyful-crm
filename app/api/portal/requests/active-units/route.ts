export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { canAccessClient, forbidden, requirePortalUser } from '@/lib/portal/auth'
import { activeUnits } from '@/lib/portal/requests'

// Units of a property that already have an active request — the form warns
// (doesn't block) when the client types one of them again.
export async function GET(request: Request) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    const propertyId = new URL(request.url).searchParams.get('property') || ''
    if (!canAccessClient(guard.user, propertyId)) return forbidden()
    return NextResponse.json(await activeUnits(propertyId))
  } catch (error) {
    console.error('[GET /api/portal/requests/active-units]', error)
    return NextResponse.json({ error: 'Could not check active requests.' }, { status: 500 })
  }
}
