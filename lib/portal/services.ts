import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { thumbUrl, viewUrl } from '@/lib/photo-url'
import { FEE_TYPE_NAMES, isFeeType, portalRoomSize } from '@/lib/service-types'
import type { PortalPrincipal } from './session'
import { canAccessClient, portalClientIds } from './auth'
import { addDaysYmd, dateToYmd, formatStamp, formatTime, todayYmd, ymdToDate } from './dates'
import { canAddServiceNote, canRequestChange, isDoneish, PORTAL_STATUS, portalStatusOf, reference, type PortalStatusKey } from './request-status'
import { loadTimeGate, type TimeGate } from './time-visibility'
import { loadServiceMessages } from './client-notes'

// ─── Every service of the user's properties, as the portal shows it ───────────
// Includes services Joyful scheduled straight in the CRM (Julio, 2026-12-07),
// from 90 days back plus everything ahead. Never exposes price, crew, internal
// notes, staff notes or the lockbox code. Fee-only lines (Cancellation Fee,
// Inspection Fee…) are billing items, not visits, so they stay out.

export const SERVICE_HISTORY_DAYS = 90
// Photos clients may see (no videos).
export const CLIENT_PHOTO_TYPES = ['before', 'after']

const SERVICE_SELECT = {
  id: true,
  serviceNumber: true,
  clientId: true,
  serviceDate: true,
  serviceTime: true,
  completionNotes: true,
  type: true,
  unit: true,
  roomSize: true,
  status: true,
  invoicedAt: true,
  completedAt: true,
  client: { select: { name: true, portalPhotoAccess: true } },
  portalRequest: { select: { id: true, number: true } },
  portalChangeRequests: { where: { status: 'pending' }, select: { kind: true, newDate: true }, take: 1 },
  portalRating: { select: { stars: true, comment: true } },
  _count: { select: { photos: { where: { type: { in: CLIENT_PHOTO_TYPES } } } } },
} satisfies Prisma.ServiceSelect

type ServiceRow = Prisma.ServiceGetPayload<{ select: typeof SERVICE_SELECT }>

export type PortalServiceView = {
  id: string
  reference: string
  date: string
  // Empty while Joyful hasn't published that day's calendar (timePending).
  time: string
  timePending: boolean
  serviceType: string
  unit: string | null
  roomSize: string | null
  status: PortalStatusKey
  statusLabel: string
  statusCls: string
  propertyId: string
  propertyName: string
  // Set when the service came from a portal request.
  request: { id: string; reference: string } | null
  changeRequested: null | { kind: 'reschedule' | 'cancel'; newDate: string | null }
  canRequestChange: boolean
  canAddNote: boolean
  // The office's note to the client (Service.completionNotes).
  note: string | null
  // Photos and rating only once the service is completed / invoiced.
  photosAllowed: boolean
  photoCount: number
  canRate: boolean
  rating: null | { stars: number; comment: string | null }
}

// Completed photos are shown only when the service is done and Joyful turned
// photo access on for that property.
export function photosAllowed(row: { status: string; invoicedAt: Date | string | null; client: { portalPhotoAccess: boolean } }): boolean {
  return row.client.portalPhotoAccess && isDoneish(portalStatusOf({ status: 'approved' }, row))
}

function toView(row: ServiceRow, today: string, showTime: TimeGate): PortalServiceView {
  const status = portalStatusOf({ status: 'approved' }, row)
  const pending = row.portalChangeRequests[0]
  const date = dateToYmd(row.serviceDate)
  const allowed = photosAllowed(row)
  const timePending = !showTime(date) && status !== 'cancelled'
  return {
    id: row.id,
    reference: row.portalRequest ? reference(row.portalRequest.number) : `#${row.serviceNumber}`,
    date,
    time: showTime(date) ? formatTime(row.serviceTime) : '',
    timePending,
    serviceType: row.type,
    unit: row.unit,
    roomSize: row.roomSize && portalRoomSize(row.roomSize),
    status,
    statusLabel: PORTAL_STATUS[status].label,
    statusCls: PORTAL_STATUS[status].cls,
    propertyId: row.clientId,
    propertyName: row.client.name,
    request: row.portalRequest ? { id: row.portalRequest.id, reference: reference(row.portalRequest.number) } : null,
    changeRequested: pending
      ? { kind: pending.kind === 'cancel' ? 'cancel' : 'reschedule', newDate: pending.newDate ? dateToYmd(pending.newDate) : null }
      : null,
    canRequestChange: canRequestChange(status, status === 'cancelled' ? null : date, today, !!pending),
    canAddNote: canAddServiceNote(status, date, today),
    note: row.completionNotes?.trim() || null,
    photosAllowed: allowed,
    photoCount: allowed ? row._count.photos : 0,
    canRate: isDoneish(status) && !row.portalRating,
    rating: row.portalRating ? { stars: row.portalRating.stars, comment: row.portalRating.comment } : null,
  }
}

// A CRM-scheduled service as a row of the portal's request list.
export function serviceListItem(s: PortalServiceView) {
  return {
    id: s.id, reference: s.reference, groupId: '', propertyId: s.propertyId, propertyName: s.propertyName,
    unit: s.unit ?? '—', roomSize: s.roomSize ?? '', serviceType: s.serviceType, date: s.date,
    dateLabel: s.status === 'cancelled' ? 'Was' : s.status === 'done' || s.status === 'invoiced' ? 'Done' : 'Scheduled by Joyful',
    time: s.time, timePending: s.timePending, status: s.status, statusLabel: s.statusLabel, statusCls: s.statusCls,
    changeRequested: s.changeRequested, createdAt: '', href: `/services/${s.id}`,
  }
}

export async function listPortalServices(user: PortalPrincipal, opts: { from?: string; to?: string; propertyId?: string } = {}): Promise<PortalServiceView[]> {
  const ids = portalClientIds(user).filter(id => !opts.propertyId || id === opts.propertyId)
  if (ids.length === 0) return []
  const today = todayYmd()
  const from = opts.from && opts.from > addDaysYmd(today, -SERVICE_HISTORY_DAYS) ? opts.from : addDaysYmd(today, -SERVICE_HISTORY_DAYS)
  const rows = await prisma.service.findMany({
    where: {
      clientId: { in: ids },
      type: { notIn: FEE_TYPE_NAMES },
      serviceDate: { gte: ymdToDate(from), ...(opts.to ? { lte: ymdToDate(opts.to) } : {}) },
    },
    select: SERVICE_SELECT,
    orderBy: [{ serviceDate: 'asc' }, { serviceTime: 'asc' }],
    take: 2000,
  })
  const showTime = await loadTimeGate(today)
  return rows.map(r => toView(r, today, showTime))
}

// One service — only on one of the user's properties.
export async function getPortalService(user: PortalPrincipal, id: string): Promise<{ status: 404 } | { status: 403 } | { status: 200; service: PortalServiceView }> {
  const row = await prisma.service.findUnique({ where: { id }, select: SERVICE_SELECT })
  if (!row || isFeeType(row.type)) return { status: 404 }
  if (!canAccessClient(user, row.clientId)) return { status: 403 }
  const today = todayYmd()
  return { status: 200, service: toView(row, today, await loadTimeGate(today)) }
}

export type PortalMessage = { id: string; by: string; mine: boolean; at: string; text: string }

// The notes conversation of a service, as this user reads it. Callers have
// already checked access through getPortalService.
export async function portalServiceMessages(user: PortalPrincipal, serviceId: string): Promise<PortalMessage[]> {
  return (await loadServiceMessages(serviceId)).map(m => {
    const mine = m.from === 'client' && m.portalUserId === user.id
    return { id: m.id, mine, by: mine ? 'You' : m.from === 'joyful' ? 'Joyful' : m.name, at: formatStamp(new Date(m.at)), text: m.text }
  })
}

export type PortalPhoto = { id: string; type: string; thumb: string; full: string }

// The service's before/after photos, only when the rules allow it; otherwise
// an empty list. Resized copies, so the gallery doesn't pull full originals.
export async function loadServicePhotos(user: PortalPrincipal, serviceId: string): Promise<{ status: 404 } | { status: 403 } | { status: 200; photos: PortalPhoto[]; allowed: boolean }> {
  const row = await prisma.service.findUnique({
    where: { id: serviceId },
    select: { clientId: true, status: true, invoicedAt: true, client: { select: { portalPhotoAccess: true } } },
  })
  if (!row) return { status: 404 }
  if (!canAccessClient(user, row.clientId)) return { status: 403 }
  if (!photosAllowed(row)) return { status: 200, photos: [], allowed: false }
  const photos = await prisma.servicePhoto.findMany({
    where: { serviceId, type: { in: CLIENT_PHOTO_TYPES } },
    select: { id: true, type: true, url: true },
    orderBy: { uploadedAt: 'asc' },
  })
  return {
    status: 200,
    allowed: true,
    photos: photos
      .filter(p => !/\.(mp4|mov|m4v|webm|3gp)(\?|$)/i.test(p.url))
      .sort((a, b) => Number(a.type === 'after') - Number(b.type === 'after'))
      .map(p => ({ id: p.id, type: p.type, thumb: thumbUrl(p.url), full: viewUrl(p.url) })),
  }
}
