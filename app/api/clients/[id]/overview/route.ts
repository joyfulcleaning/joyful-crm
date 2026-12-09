import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { dateToYmd, todayYmd } from '@/lib/portal/dates'
import { reference } from '@/lib/portal/request-status'

// Everything the client profile page shows besides the client record itself:
// key numbers, services, invoices, estimates and (admins only) the Client
// Portal side. Read-only; edits still go through PATCH /api/clients/:id.

export const dynamic = 'force-dynamic'

// Billing-only lines, not visits: they don't count as services in the numbers.
const NOT_VISITS = ['Cancellation Fee', 'Inspection Fee']

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authUser = await getAuthUser(request)
  if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params

  try {
    const client = await prisma.client.findUnique({
      where: { id },
      include: { management: true },
    })
    if (!client) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const today = todayYmd()
    const isAdmin = authUser.role === 'admin'

    const [services, invoices, estimates, visits] = await Promise.all([
      prisma.service.findMany({
        where: { clientId: id },
        select: {
          id: true, serviceNumber: true, serviceDate: true, serviceTime: true, type: true, unit: true,
          roomSize: true, status: true, total: true, invoicedAt: true, completedAt: true,
          staff: { select: { user: { select: { name: true } } } },
        },
        orderBy: [{ serviceDate: 'desc' }, { serviceTime: 'desc' }],
        take: 3000,
      }),
      prisma.invoice.findMany({
        where: { clientId: id },
        select: {
          id: true, invoiceNumber: true, issuedAt: true, periodFrom: true, periodTo: true, dueDate: true,
          status: true, total: true, amountPaid: true, balanceDue: true, paidAt: true,
        },
        orderBy: { issuedAt: 'desc' },
      }),
      prisma.estimate.findMany({
        where: { clientId: id },
        select: { id: true, estimateNumber: true, issueDate: true, validUntil: true, status: true, response: true, total: true, invoiceId: true },
        orderBy: { issueDate: 'desc' },
      }),
      prisma.estimateVisit.findMany({
        where: { clientId: id },
        select: { id: true, visitDate: true, visitTime: true, status: true, estimateId: true },
        orderBy: { visitDate: 'desc' },
      }),
    ])

    const serviceRows = services.map(s => ({
      id: s.id,
      number: s.serviceNumber,
      date: dateToYmd(s.serviceDate),
      time: s.serviceTime,
      type: s.type,
      unit: s.unit,
      roomSize: s.roomSize,
      status: s.status as string,
      total: Number(s.total),
      invoiced: !!s.invoicedAt,
      staff: s.staff.map(x => x.user.name).filter(Boolean),
    }))

    const invoiceRows = invoices.map(i => {
      const due = i.dueDate ? dateToYmd(i.dueDate) : null
      // Same rule as the portal's overdue card: marked overdue, or sent and past due.
      const overdue = i.status === 'overdue' || (i.status === 'sent' && !!due && due < today)
      return {
        id: i.id,
        number: i.invoiceNumber,
        issued: i.issuedAt.toISOString(),
        periodFrom: dateToYmd(i.periodFrom),
        periodTo: dateToYmd(i.periodTo),
        dueDate: due,
        status: i.status as string,
        overdue,
        total: Number(i.total),
        paid: Number(i.amountPaid),
        balance: Number(i.balanceDue),
      }
    })

    const visits_ = serviceRows.filter(s => !NOT_VISITS.includes(s.type))
    const live = visits_.filter(s => s.status !== 'cancelled')
    const year = today.slice(0, 4)
    const past = live.filter(s => s.date <= today && s.status === 'completed')
    const upcoming = live.filter(s => s.date >= today && s.status !== 'completed').sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
    const open = invoiceRows.filter(i => i.status === 'sent' || i.status === 'overdue')

    let portal: null | {
      users: number
      photoAccess: boolean
      reminders: boolean
      pendingRequests: number
      pendingChanges: number
      ratingAvg: number | null
      ratingCount: number
      requests: { id: string; reference: string; unit: string; serviceType: string; requestedDate: string; status: string; createdAt: string }[]
      ratings: { id: string; stars: number; comment: string | null; createdAt: string; serviceNumber: number; serviceDate: string; unit: string | null; raterName: string }[]
    } = null
    if (isAdmin) {
      try {
        const [users, requests, pendingChanges, ratings] = await Promise.all([
          prisma.portalUserClient.count({ where: { clientId: id, portalUser: { status: 'active' } } }),
          prisma.portalRequest.findMany({
            where: { clientId: id },
            select: { id: true, number: true, unit: true, serviceType: true, requestedDate: true, status: true, createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: 200,
          }),
          prisma.portalChangeRequest.count({ where: { clientId: id, status: 'pending' } }),
          prisma.portalRating.findMany({
            where: { clientId: id },
            select: {
              id: true, stars: true, comment: true, createdAt: true, raterName: true,
              service: { select: { serviceNumber: true, serviceDate: true, unit: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 200,
          }),
        ])
        portal = {
          users,
          photoAccess: client.portalPhotoAccess,
          reminders: client.portalReminders,
          pendingRequests: requests.filter(r => r.status === 'received' || r.status === 'in_review').length,
          pendingChanges,
          ratingAvg: ratings.length ? ratings.reduce((a, r) => a + r.stars, 0) / ratings.length : null,
          ratingCount: ratings.length,
          requests: requests.map(r => ({
            id: r.id, reference: reference(r.number), unit: r.unit, serviceType: r.serviceType,
            requestedDate: dateToYmd(r.requestedDate), status: r.status, createdAt: r.createdAt.toISOString(),
          })),
          ratings: ratings.map(r => ({
            id: r.id, stars: r.stars, comment: r.comment, createdAt: r.createdAt.toISOString(),
            serviceNumber: r.service.serviceNumber, serviceDate: dateToYmd(r.service.serviceDate), unit: r.service.unit,
            raterName: r.raterName,
          })),
        }
      } catch (err) {
        // The portal tables must never take the profile down.
        console.error('[client overview] portal data unavailable:', err)
      }
    }

    return NextResponse.json({
      client,
      isAdmin,
      today,
      stats: {
        servicesThisYear: live.filter(s => s.date.startsWith(year) && s.date <= today).length,
        servicesTotal: live.length,
        lastService: past[0] ? { id: past[0].id, date: past[0].date, type: past[0].type } : null,
        nextService: upcoming[0] ? { id: upcoming[0].id, date: upcoming[0].date, time: upcoming[0].time, type: upcoming[0].type } : null,
        openBalance: open.reduce((a, i) => a + i.balance, 0),
        overdueBalance: open.filter(i => i.overdue).reduce((a, i) => a + i.balance, 0),
        overdueCount: open.filter(i => i.overdue).length,
      },
      services: serviceRows,
      invoices: invoiceRows,
      estimates: estimates.map(e => ({
        id: e.id, number: e.estimateNumber, issueDate: dateToYmd(e.issueDate), validUntil: dateToYmd(e.validUntil),
        status: e.status, response: e.response, total: Number(e.total), invoiced: !!e.invoiceId,
      })),
      visits: visits.map(v => ({ id: v.id, date: dateToYmd(v.visitDate), time: v.visitTime, status: v.status, estimateId: v.estimateId })),
      portal,
    })
  } catch (error) {
    console.error('[GET /api/clients/:id/overview] Error:', error)
    return NextResponse.json({ error: 'Failed to load the client' }, { status: 500 })
  }
}
