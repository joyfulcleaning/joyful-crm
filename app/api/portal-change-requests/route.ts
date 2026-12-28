export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { dateToYmd } from '@/lib/portal/dates'

// Reschedule / cancellation requests on services Joyful scheduled straight in
// the CRM (no portal request behind them). Pending first, then the latest
// handled ones. Admin only. The ones tied to a portal request show inside
// that request instead.
export async function GET(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const rows = await prisma.portalChangeRequest.findMany({
      where: { requestId: null },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        client: { select: { name: true } },
        service: { select: { id: true, serviceNumber: true, serviceDate: true, serviceTime: true, type: true, unit: true, status: true } },
      },
    })
    const out = rows.map(c => ({
      id: c.id, kind: c.kind, status: c.status, reason: c.reason, adminNote: c.adminNote,
      newDate: c.newDate ? dateToYmd(c.newDate) : null, createdAt: c.createdAt.toISOString(),
      requesterName: c.requesterName, clientId: c.clientId, clientName: c.client.name,
      service: { id: c.service.id, number: c.service.serviceNumber, date: dateToYmd(c.service.serviceDate), time: c.service.serviceTime, type: c.service.type, unit: c.service.unit, status: c.service.status },
    }))
    out.sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'))
    return NextResponse.json(out)
  } catch (error) {
    console.error('[GET /api/portal-change-requests]', error)
    return NextResponse.json({ error: 'Failed to load change requests' }, { status: 500 })
  }
}
