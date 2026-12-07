export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { getPortalRequest } from '@/lib/portal/requests'

// One request — only on one of the user's properties (403 otherwise).
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    const { id } = await context.params
    const result = await getPortalRequest(guard.user, id)
    if (result.status === 404) return NextResponse.json({ error: 'Request not found.' }, { status: 404 })
    if (result.status === 403) return NextResponse.json({ error: 'You do not have access to this request.' }, { status: 403 })
    return NextResponse.json(result.request)
  } catch (error) {
    console.error('[GET /api/portal/requests/:id]', error)
    return NextResponse.json({ error: 'Could not load the request.' }, { status: 500 })
  }
}
