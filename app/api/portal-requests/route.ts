export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/mobile-auth'
import { listForAdmin } from '@/lib/portal/admin-requests'

// Client Portal requests for the CRM's Requests → Portal tab. Admin only.
export async function GET(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    return NextResponse.json(await listForAdmin())
  } catch (error) {
    console.error('[GET /api/portal-requests]', error)
    return NextResponse.json({ error: 'Failed to load portal requests' }, { status: 500 })
  }
}
