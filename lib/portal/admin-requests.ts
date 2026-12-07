import { prisma } from '@/lib/prisma'
import { dateToYmd, todayYmd } from './dates'
import { JOYFUL_TURN_STATUSES, portalStatusOf, PORTAL_STATUS, reference } from './request-status'
import { suggestedPrice } from './approval'
import { signedPhotoUrls } from './photos'

// ─── Portal requests as the CRM sees them (admin only) ────────────────────────

// Waiting on Joyful: new / back-in-review requests and pending change requests.
// Drives the badge on the CRM's Requests menu and the Portal tab.
export async function portalPendingCount(): Promise<number> {
  const [requests, changes] = await Promise.all([
    prisma.portalRequest.count({ where: { status: { in: JOYFUL_TURN_STATUSES } } }),
    prisma.portalChangeRequest.count({ where: { status: 'pending' } }),
  ])
  return requests + changes
}

export async function portalRequestsSignature(): Promise<string> {
  const [r, c, e] = await Promise.all([
    prisma.portalRequest.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
    prisma.portalChangeRequest.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
    prisma.portalEvent.aggregate({ _count: { _all: true } }),
  ])
  return `${r._count._all}-${r._max.updatedAt?.getTime() ?? 0}|${c._count._all}-${c._max.updatedAt?.getTime() ?? 0}|${e._count._all}`
}

export async function listForAdmin() {
  const rows = await prisma.portalRequest.findMany({
    orderBy: { number: 'desc' },
    take: 400,
    include: {
      client: { select: { id: true, name: true } },
      service: { select: { id: true, serviceNumber: true, status: true, invoicedAt: true, serviceDate: true, serviceTime: true } },
      changeRequests: { where: { status: 'pending' }, select: { id: true, kind: true, newDate: true, reason: true, createdAt: true } },
      _count: { select: { photos: true } },
    },
  })
  return rows.map(r => {
    const portal = portalStatusOf(r, r.service)
    return {
      id: r.id,
      reference: reference(r.number),
      groupId: r.groupId,
      status: r.status,
      portalStatus: portal,
      portalStatusLabel: PORTAL_STATUS[portal].label,
      clientId: r.client.id,
      clientName: r.client.name,
      unit: r.unit,
      roomSize: r.roomSize,
      serviceType: r.serviceType,
      requestedDate: dateToYmd(r.requestedDate),
      requesterName: r.requesterName,
      requesterRole: r.requesterRole,
      priceMode: r.priceMode,
      createdAt: r.createdAt.toISOString(),
      service: r.service
        ? { id: r.service.id, number: r.service.serviceNumber, status: r.service.status, date: dateToYmd(r.service.serviceDate), time: r.service.serviceTime }
        : null,
      pendingChange: r.changeRequests[0]
        ? {
            id: r.changeRequests[0].id,
            kind: r.changeRequests[0].kind,
            newDate: r.changeRequests[0].newDate ? dateToYmd(r.changeRequests[0].newDate) : null,
            reason: r.changeRequests[0].reason,
            createdAt: r.changeRequests[0].createdAt.toISOString(),
          }
        : null,
      photoCount: r._count.photos,
    }
  })
}

export async function detailForAdmin(id: string) {
  const r = await prisma.portalRequest.findUnique({
    where: { id },
    include: {
      client: {
        select: {
          id: true, name: true, address: true, propertyCode: true, defaultPaymentMethod: true,
          management: { select: { name: true, priceConditions: true } },
        },
      },
      portalUser: { select: { id: true, name: true, email: true, status: true, notifyEmail: true } },
      service: { select: { id: true, serviceNumber: true, status: true, invoicedAt: true, serviceDate: true, serviceTime: true, total: true } },
      changeRequests: { orderBy: { createdAt: 'desc' } },
    },
  })
  if (!r) return null

  const [group, events, photos] = await Promise.all([
    prisma.portalRequest.findMany({
      where: { groupId: r.groupId },
      select: { id: true, number: true, unit: true, status: true },
      orderBy: { number: 'asc' },
    }),
    prisma.portalEvent.findMany({
      where: { OR: [{ requestId: r.id }, { changeRequest: { requestId: r.id } }] },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
    prisma.portalRequestPhoto.findMany({
      where: { request: { groupId: r.groupId } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, storagePath: true, contentType: true, fileName: true },
    }),
  ])
  // Emails sent for the whole submission are recorded on its first request.
  const groupEmails = group[0] && group[0].id !== r.id
    ? await prisma.portalEvent.findMany({ where: { requestId: group[0].id, kind: 'email', data: { path: ['template'], equals: 'received' } } })
    : []
  const urls = await signedPhotoUrls(photos.map(p => p.storagePath)).catch(() => ({} as Record<string, { thumb: string | null; full: string | null }>))
  const portal = portalStatusOf(r, r.service)
  const suggested = suggestedPrice(r)

  return {
    id: r.id,
    reference: reference(r.number),
    status: r.status,
    portalStatus: portal,
    portalStatusLabel: PORTAL_STATUS[portal].label,
    client: { id: r.client.id, name: r.client.name, address: r.client.address, propertyCode: r.client.propertyCode, management: r.client.management?.name ?? null },
    requester: { name: r.requesterName, email: r.requesterEmail, phone: r.requesterPhone, role: r.requesterRole },
    portalUser: r.portalUser,
    unit: r.unit,
    roomSize: r.roomSize,
    serviceType: r.serviceType,
    requestedDate: dateToYmd(r.requestedDate),
    unitNotes: r.unitNotes,
    accessType: r.accessType,
    accessDetail: r.accessDetail,
    instructions: r.instructions,
    priceMode: r.priceMode,
    suggestedPrice: suggested,
    infoQuestion: r.infoQuestion,
    proposed: r.proposedDate
      ? { date: dateToYmd(r.proposedDate), time: r.proposedTime, price: r.proposedPrice != null ? Number(r.proposedPrice) : null, note: r.proposedNote }
      : null,
    rejectReason: r.rejectReason,
    createdAt: r.createdAt.toISOString(),
    today: todayYmd(),
    service: r.service
      ? { id: r.service.id, number: r.service.serviceNumber, status: r.service.status, date: dateToYmd(r.service.serviceDate), time: r.service.serviceTime, total: Number(r.service.total), invoiced: !!r.service.invoicedAt }
      : null,
    group: group.map(g => ({ id: g.id, reference: reference(g.number), unit: g.unit, status: g.status })),
    changeRequests: r.changeRequests.map(c => ({
      id: c.id, kind: c.kind, status: c.status, reason: c.reason, adminNote: c.adminNote,
      newDate: c.newDate ? dateToYmd(c.newDate) : null, createdAt: c.createdAt.toISOString(), requesterName: c.requesterName,
    })),
    events: [...events, ...groupEmails]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(e => ({
        id: e.id, kind: e.kind, actor: e.actor, actorName: e.actorName, message: e.message, internal: e.internal,
        emailTo: e.emailTo, emailStatus: e.emailStatus, data: e.data, createdAt: e.createdAt.toISOString(),
      })),
    photos: photos.map(p => ({ id: p.id, contentType: p.contentType, fileName: p.fileName, ...(urls[p.storagePath] ?? { thumb: null, full: null }) })),
  }
}
