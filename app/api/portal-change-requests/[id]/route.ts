export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/mobile-auth'
import { resolveChangeRequest } from '@/lib/portal/approval'
import { portalLinkBase } from '@/lib/portal/emails'
import { actionError, readJson } from '@/lib/portal/http'

// Approve or reject a client's reschedule / cancellation request.
// { action: 'approve' | 'reject', date?, time?, note? } — admin only.
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const { id } = await ctx.params
    await resolveChangeRequest(id, (await readJson(request)) ?? {}, authUser, portalLinkBase(request))
    return NextResponse.json({ ok: true })
  } catch (error) {
    return actionError(error, 'POST /api/portal-change-requests/:id', 'Failed to update the change request')
  }
}
