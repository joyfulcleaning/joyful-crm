export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { DEFAULT_STAFF_EMAIL } from '@/lib/default-staff'

const YMD = /^\d{4}-\d{2}-\d{2}$/
const OPEN_REQUEST = ['received', 'in_review', 'needs_info', 'date_proposed']

// What is already booked on days the admin is about to close: services that
// aren't cancelled, and portal requests still waiting for an answer. Nothing
// is moved — the admin decides what to do with each one. Also feeds the day's
// schedule inside a portal request (components/portal-admin/DaySchedule.tsx).
export async function GET(request: Request) {
  const user = await getAuthUser(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const url = new URL(request.url)
  const from = url.searchParams.get('from') ?? ''
  const to = url.searchParams.get('to') || from
  if (!YMD.test(from) || !YMD.test(to) || to < from) return NextResponse.json({ error: 'Invalid range' }, { status: 400 })
  const gte = new Date(`${from}T00:00:00.000Z`)
  const lte = new Date(`${to}T00:00:00.000Z`)
  try {
    const [services, requests] = await Promise.all([
      prisma.service.findMany({
        where: { serviceDate: { gte, lte }, status: { not: 'cancelled' } },
        select: {
          id: true, serviceNumber: true, serviceDate: true, serviceTime: true, type: true, unit: true, roomSize: true, status: true, clientId: true,
          client: { select: { name: true } },
          staff: { select: { user: { select: { name: true, email: true } } } },
        },
        orderBy: [{ serviceDate: 'asc' }, { serviceTime: 'asc' }],
        take: 200,
      }),
      prisma.portalRequest.findMany({
        where: {
          status: { in: OPEN_REQUEST },
          OR: [{ requestedDate: { gte, lte } }, { proposedDate: { gte, lte } }],
        },
        select: { id: true, number: true, requestedDate: true, proposedDate: true, status: true, unit: true, roomSize: true, serviceType: true, clientId: true, client: { select: { name: true } } },
        orderBy: { requestedDate: 'asc' },
        take: 200,
      }),
    ])
    const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)
    return NextResponse.json({
      services: services.map(s => ({
        id: s.id, number: s.serviceNumber, date: ymd(s.serviceDate), time: s.serviceTime, type: s.type, unit: s.unit, client: s.client?.name ?? '',
        roomSize: s.roomSize, status: s.status, clientId: s.clientId,
        // The shared JOYFUL CLEANING account is on every service; it isn't crew.
        staff: s.staff.filter(x => x.user.email?.toLowerCase() !== DEFAULT_STAFF_EMAIL).map(x => x.user.name),
      })),
      requests: requests.map(r => ({
        id: r.id, reference: `PR-${r.number}`,
        date: r.status === 'date_proposed' && r.proposedDate ? ymd(r.proposedDate) : ymd(r.requestedDate),
        status: r.status, unit: r.unit, type: r.serviceType, client: r.client?.name ?? '',
        roomSize: r.roomSize, clientId: r.clientId,
      })),
    })
  } catch (error) {
    console.error('GET /api/closed-days/conflicts:', error)
    return NextResponse.json({ error: 'Failed to load bookings' }, { status: 500 })
  }
}
