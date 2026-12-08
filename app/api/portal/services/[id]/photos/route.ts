export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { loadServicePhotos } from '@/lib/portal/services'

// Before/after photos of a completed service of the user's property — only
// when Joyful turned photo access on for it. Otherwise an empty list.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    const { id } = await context.params
    const result = await loadServicePhotos(guard.user, id)
    if (result.status === 404) return NextResponse.json({ error: 'Service not found.' }, { status: 404 })
    if (result.status === 403) return NextResponse.json({ error: 'You do not have access to this service.' }, { status: 403 })
    return NextResponse.json({ allowed: result.allowed, photos: result.photos })
  } catch (error) {
    console.error('[GET /api/portal/services/:id/photos]', error)
    return NextResponse.json({ error: 'Could not load the photos.' }, { status: 500 })
  }
}
