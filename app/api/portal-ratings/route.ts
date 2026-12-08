export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/mobile-auth'
import { listRatingsForAdmin } from '@/lib/portal/ratings'

// Ratings clients left on completed services, newest first. Admin only.
export async function GET(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    return NextResponse.json(await listRatingsForAdmin())
  } catch (error) {
    console.error('[GET /api/portal-ratings]', error)
    return NextResponse.json({ error: 'Failed to load ratings' }, { status: 500 })
  }
}
