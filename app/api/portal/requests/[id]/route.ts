export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { getPortalRequest } from '@/lib/portal/requests'
import { actionError, readJson, tooManyAttempts, withinPortalLimits } from '@/lib/portal/http'
import { deleteRequest, editRequest } from '@/lib/portal/request-actions'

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

// Edit — only while the request is still "Request received" (409 otherwise).
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    if (!withinPortalLimits(request, 'request-action', guard.user.id, 40, 80)) return tooManyAttempts()
    const { id } = await context.params
    const result = await editRequest(guard.user, id, (await readJson(request)) ?? {})
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    return actionError(error, 'PATCH /api/portal/requests/:id', 'Could not save your changes.')
  }
}

// Delete — same rule as editing.
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    if (!withinPortalLimits(request, 'request-action', guard.user.id, 40, 80)) return tooManyAttempts()
    const { id } = await context.params
    await deleteRequest(guard.user, id)
    return NextResponse.json({ ok: true })
  } catch (error) {
    return actionError(error, 'DELETE /api/portal/requests/:id', 'Could not delete the request.')
  }
}
