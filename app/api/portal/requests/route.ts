export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { canAccessClient, forbidden, requirePortalUser } from '@/lib/portal/auth'
import { badRequest, readJson, tooManyAttempts, withinPortalLimits } from '@/lib/portal/http'
import { activeUnits, createPortalRequests, duplicatesFor, listPortalRequests, requestCreateSchema } from '@/lib/portal/requests'
import { portalLinkBase } from '@/lib/portal/emails'
import { crmBase, notifyJoyful, sendLoggedEmail } from '@/lib/portal/events'
import { joyfulNewRequestsEmail, receivedEmail } from '@/lib/portal/request-emails'
import { dateToYmd } from '@/lib/portal/dates'
import { reference } from '@/lib/portal/request-status'
import { prisma } from '@/lib/prisma'

// GET — every request on the user's properties (optionally ?property=<id>).
export async function GET(request: Request) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    const propertyId = new URL(request.url).searchParams.get('property') || undefined
    if (propertyId && !canAccessClient(guard.user, propertyId)) return forbidden()
    return NextResponse.json(await listPortalRequests(guard.user, { propertyId }))
  } catch (error) {
    console.error('[GET /api/portal/requests]', error)
    return NextResponse.json({ error: 'Could not load your requests.' }, { status: 500 })
  }
}

// POST — Request a Unit Turn. One request per unit row (shared group id),
// nothing on the calendar until Joyful approves. Retrying the same
// submissionId returns the same requests.
export async function POST(request: Request) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    const user = guard.user
    if (!withinPortalLimits(request, 'request', user.id, 20, 60)) return tooManyAttempts()

    const parsed = requestCreateSchema.safeParse(await readJson(request))
    if (!parsed.success) return badRequest(parsed.error.issues[0]?.message || 'Please check the form.')

    const active = await activeUnits(parsed.data.propertyId).catch(() => [])
    const result = await createPortalRequests(user, parsed.data)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })

    const created = result.requests
    const summaries = created.map(r => ({
      reference: reference(r.number),
      serviceType: r.serviceType,
      unit: r.unit,
      propertyName: result.propertyName,
      requestedDate: dateToYmd(r.requestedDate),
      roomSize: r.roomSize,
      priceMode: r.priceMode,
    }))

    if (!result.replayed) {
      const portalUser = await prisma.portalUser.findUnique({ where: { id: user.id }, select: { notifyEmail: true } })
      const base = portalLinkBase(request)
      const link = created.length === 1 ? `${base}/requests/${created[0].id}` : `${base}/requests`
      const mail = receivedEmail({ name: user.name, propertyName: result.propertyName, requests: summaries, link })
      await sendLoggedEmail({ requestId: created[0].id, to: user.email, wantsEmail: portalUser?.notifyEmail, template: 'received', ...mail })
      const joyful = joyfulNewRequestsEmail({
        propertyName: result.propertyName,
        requester: [user.name, user.role].filter(Boolean).join(', '),
        requests: summaries,
        link: `${crmBase()}/ai-requests?tab=portal`,
      })
      await notifyJoyful({
        ...joyful,
        pushTitle: created.length === 1 ? 'New Client Portal request' : `${created.length} new Client Portal requests`,
        pushBody: `${result.propertyName} · ${created.map(r => r.unit).join(', ')}`,
        requestId: created[0].id,
      })
    }

    return NextResponse.json(
      {
        replayed: result.replayed,
        groupId: created[0].groupId,
        requests: created.map(r => ({ id: r.id, reference: reference(r.number), unit: r.unit })),
        // Units that already had an active request before this one.
        duplicates: result.replayed ? [] : duplicatesFor(created.map(r => r.unit), active),
      },
      { status: result.replayed ? 200 : 201 },
    )
  } catch (error) {
    console.error('[POST /api/portal/requests]', error)
    return NextResponse.json({ error: 'Could not send your request. Please try again.' }, { status: 500 })
  }
}
