export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { actionError, readJson, tooManyAttempts, withinPortalLimits } from '@/lib/portal/http'
import { requestServiceChange } from '@/lib/portal/request-actions'

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    if (!withinPortalLimits(request, 'service-action', guard.user.id, 40, 80)) return tooManyAttempts()
    const { id } = await context.params
    await requestServiceChange(guard.user, id, (await readJson(request)) ?? {})
    return NextResponse.json({ ok: true })
  } catch (error) {
    return actionError(error, 'POST /api/portal/services/:id/change', 'Could not send your change request.')
  }
}
