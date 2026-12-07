export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { canAccessClient, forbidden, requirePortalUser } from '@/lib/portal/auth'
import { loadPortalProperty } from '@/lib/portal/properties'

// One property — only if it is assigned to the signed-in user. Any other id,
// existing or not, gets the same 403.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    const { id } = await context.params
    if (!canAccessClient(guard.user, id)) return forbidden()

    const property = await loadPortalProperty(guard.user, id)
    if (!property) return forbidden()
    return NextResponse.json(property)
  } catch (error) {
    console.error('[GET /api/portal/properties/:id]', error)
    return NextResponse.json({ error: 'Could not load the property.' }, { status: 500 })
  }
}
