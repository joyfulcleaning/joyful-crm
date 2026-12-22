export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/mobile-auth'
import { loadClosedDays } from '@/lib/closed-days-server'

// Read-only closed-days config, so the service forms (web and, later, the
// phone) can warn before booking on a day Joyful doesn't work. Editing goes
// through Settings (/api/settings).
export async function GET(request: Request) {
  const user = await getAuthUser(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await loadClosedDays())
  } catch (error) {
    console.error('GET /api/closed-days:', error)
    return NextResponse.json({ error: 'Failed to load closed days' }, { status: 500 })
  }
}
