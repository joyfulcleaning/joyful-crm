export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { getPortalService } from '@/lib/portal/services'

// One service — only on one of the user's properties (403 otherwise).
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    const { id } = await context.params
    const result = await getPortalService(guard.user, id)
    if (result.status === 404) return NextResponse.json({ error: 'Service not found.' }, { status: 404 })
    if (result.status === 403) return NextResponse.json({ error: 'You do not have access to this service.' }, { status: 403 })
    return NextResponse.json(result.service)
  } catch (error) {
    console.error('[GET /api/portal/services/:id]', error)
    return NextResponse.json({ error: 'Could not load the service.' }, { status: 500 })
  }
}
