export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { canAccessClient, forbidden, requirePortalUser } from '@/lib/portal/auth'
import { isYmd } from '@/lib/portal/dates'
import { listPortalServices } from '@/lib/portal/services'

// Every service of the user's properties (90 days back + ahead). No prices,
// crew or internal notes. ?from=YYYY-MM-DD&to=YYYY-MM-DD&property=<id>
export async function GET(request: Request) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    const sp = new URL(request.url).searchParams
    const propertyId = sp.get('property') || undefined
    if (propertyId && !canAccessClient(guard.user, propertyId)) return forbidden()
    const from = sp.get('from'); const to = sp.get('to')
    return NextResponse.json(await listPortalServices(guard.user, {
      propertyId, from: isYmd(from) ? from : undefined, to: isYmd(to) ? to : undefined,
    }))
  } catch (error) {
    console.error('[GET /api/portal/services]', error)
    return NextResponse.json({ error: 'Could not load your services.' }, { status: 500 })
  }
}
