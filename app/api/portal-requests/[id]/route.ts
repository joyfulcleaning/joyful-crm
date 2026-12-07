export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { detailForAdmin } from '@/lib/portal/admin-requests'
import { approveRequest, askForInfo, proposeDate, rejectRequest } from '@/lib/portal/approval'
import { retryFailedEmails } from '@/lib/portal/events'
import { portalLinkBase } from '@/lib/portal/emails'
import { actionError, readJson } from '@/lib/portal/http'

type Ctx = { params: Promise<{ id: string }> }

async function admin(request: Request) {
  const authUser = await getAuthUser(request)
  if (!authUser) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (authUser.role !== 'admin') return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { authUser }
}

export async function GET(request: Request, ctx: Ctx) {
  try {
    const a = await admin(request)
    if (a.response) return a.response
    const { id } = await ctx.params
    const detail = await detailForAdmin(id)
    if (!detail) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json(detail)
  } catch (error) {
    console.error('[GET /api/portal-requests/:id]', error)
    return NextResponse.json({ error: 'Failed to load the request' }, { status: 500 })
  }
}

// { action: 'approve' | 'propose_date' | 'ask_info' | 'reject' | 'retry_emails', ... }
// Every action is audited and emails the client (or records why it couldn't).
export async function POST(request: Request, ctx: Ctx) {
  try {
    const a = await admin(request)
    if (a.response) return a.response
    const { id } = await ctx.params
    const body = (await readJson(request)) ?? {}
    const linkBase = portalLinkBase(request)

    switch (body.action) {
      case 'approve':
        await approveRequest(id, body, a.authUser, linkBase)
        break
      case 'propose_date':
        await proposeDate(id, body, a.authUser, linkBase)
        break
      case 'ask_info':
        await askForInfo(id, body, a.authUser, linkBase)
        break
      case 'reject':
        await rejectRequest(id, body, a.authUser, linkBase)
        break
      case 'retry_emails': {
        const row = await prisma.portalRequest.findUnique({ where: { id }, select: { groupId: true, number: true } })
        if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })
        const group = await prisma.portalRequest.findMany({ where: { groupId: row.groupId }, select: { id: true } })
        const changes = await prisma.portalChangeRequest.findMany({ where: { requestId: id }, select: { id: true } })
        const result = await retryFailedEmails({ requestIds: group.map(g => g.id), changeRequestIds: changes.map(c => c.id) })
        logAudit(a.authUser, 'update', 'portalRequest', id, { action: 'retry_emails', ...result })
        break
      }
      default:
        return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    }
    return NextResponse.json(await detailForAdmin(id))
  } catch (error) {
    return actionError(error, 'POST /api/portal-requests/:id', 'Failed to update the request')
  }
}
