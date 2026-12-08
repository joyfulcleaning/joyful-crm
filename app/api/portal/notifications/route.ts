export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { loadNotifications, markNotificationsSeen } from '@/lib/portal/notifications'

// GET — the bell's list. POST — mark everything as seen.
export async function GET(request: Request) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    return NextResponse.json(await loadNotifications(guard.user))
  } catch (error) {
    console.error('[GET /api/portal/notifications]', error)
    return NextResponse.json({ error: 'Could not load notifications.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    await markNotificationsSeen(guard.user)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('[POST /api/portal/notifications]', error)
    return NextResponse.json({ error: 'Could not update notifications.' }, { status: 500 })
  }
}
