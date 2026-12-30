import { prisma } from '@/lib/prisma'
import type { PortalPrincipal } from './session'
import { portalClientIds } from './auth'
import { addDaysYmd, approxTime, dateToYmd, formatTime, formatYmd, todayYmd, ymdToDate } from './dates'
import { reference } from './request-status'
import { CLIENT_PHOTO_TYPES } from './services'
import { loadTimeGate } from './time-visibility'
import { FEE_TYPE_NAMES } from '@/lib/service-types'

// ─── The portal bell ──────────────────────────────────────────────────────────
// Built from what already exists — Joyful's answers on requests, services
// completed recently, services tomorrow — so nothing in the staff app or the
// mobile app has to change. Unread = newer than notificationsSeenAt.

export type PortalNotification = {
  id: string
  kind: 'reply' | 'info' | 'proposed' | 'confirmed' | 'declined' | 'change' | 'done' | 'reminder'
  title: string
  text: string
  // Path inside the portal (the client adds the base).
  path: string
  at: string
  unread: boolean
}

const EVENT_KINDS = ['info_requested', 'date_proposed', 'approved', 'rejected', 'change_approved', 'change_rejected', 'service_note_reply']

export async function loadNotifications(user: PortalPrincipal, now = new Date()): Promise<PortalNotification[]> {
  const ids = portalClientIds(user)
  if (ids.length === 0) return []
  const me = await prisma.portalUser.findUnique({ where: { id: user.id }, select: { notificationsSeenAt: true } })
  const seen = me?.notificationsSeenAt?.getTime() ?? 0
  const since = new Date(now.getTime() - 30 * 86_400_000)
  const today = todayYmd(now)

  const [events, completed, tomorrow, showTime] = await Promise.all([
    prisma.portalEvent.findMany({
      where: {
        actor: 'joyful', internal: false, kind: { in: EVENT_KINDS }, createdAt: { gte: since },
        OR: [
          { request: { clientId: { in: ids } } },
          { changeRequest: { clientId: { in: ids } } },
          // Replies on services with no portal request behind them.
          ...ids.map(id => ({ kind: 'service_note_reply', requestId: null, data: { path: ['clientId'], equals: id } })),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: {
        id: true, kind: true, data: true, message: true, createdAt: true,
        request: { select: { id: true, number: true, unit: true, serviceType: true } },
        changeRequest: { select: { kind: true, serviceId: true, service: { select: { unit: true, type: true } } } },
      },
    }),
    prisma.service.findMany({
      where: { clientId: { in: ids }, status: 'completed', completedAt: { gte: new Date(now.getTime() - 14 * 86_400_000) } },
      select: {
        id: true, unit: true, type: true, completedAt: true, client: { select: { name: true, portalPhotoAccess: true } },
        portalRequest: { select: { id: true } }, _count: { select: { photos: { where: { type: { in: CLIENT_PHOTO_TYPES } } } } },
      },
      take: 30,
    }),
    prisma.service.findMany({
      where: { clientId: { in: ids }, serviceDate: ymdToDate(addDaysYmd(today, 1)), status: { in: ['pending', 'reschedule'] }, type: { notIn: FEE_TYPE_NAMES } },
      select: { id: true, unit: true, type: true, serviceTime: true, client: { select: { name: true } }, portalRequest: { select: { id: true } } },
      take: 30,
    }),
    loadTimeGate(today),
  ])

  const out: Omit<PortalNotification, 'unread'>[] = []
  for (const e of events) {
    const d = (e.data ?? {}) as Record<string, unknown>
    // Times of confirmed dates wait for that day's published calendar; a
    // proposal is Joyful's own offer and keeps its time.
    const timeOk = e.kind === 'date_proposed' || (typeof d.date === 'string' && showTime(d.date))
    const when = typeof d.date === 'string' ? formatYmd(d.date) + (typeof d.time === 'string' && timeOk && formatTime(d.time) ? ', ' + approxTime(formatTime(d.time)) : '') : ''
    const unit = e.request?.unit ?? e.changeRequest?.service.unit ?? ''
    const type = e.request?.serviceType ?? e.changeRequest?.service.type ?? ''
    const path = e.request ? `/requests/${e.request.id}`
      : e.changeRequest ? `/services/${e.changeRequest.serviceId}`
      : typeof d.serviceId === 'string' ? `/services/${d.serviceId}` : '/requests'
    const text = e.kind === 'service_note_reply'
      ? (e.message ?? '').slice(0, 120)
      : [e.request ? reference(e.request.number) : null, type, unit].filter(Boolean).join(' · ')
    const at = e.createdAt.toISOString()
    switch (e.kind) {
      case 'info_requested': out.push({ id: e.id, kind: 'info', title: 'Joyful needs more info', text, path, at }); break
      case 'date_proposed': out.push({ id: e.id, kind: 'proposed', title: `New date proposed: ${when}`, text, path, at }); break
      case 'approved': out.push({ id: e.id, kind: 'confirmed', title: `Confirmed for ${when}`, text, path, at }); break
      case 'rejected': out.push({ id: e.id, kind: 'declined', title: 'Request declined', text, path, at }); break
      case 'change_approved': out.push({ id: e.id, kind: 'change', title: d.kind === 'cancel' ? 'Cancellation approved' : `Rescheduled to ${when}`, text, path, at }); break
      case 'service_note_reply': out.push({ id: e.id, kind: 'reply', title: 'Joyful replied to your note', text, path, at }); break
      case 'change_rejected': out.push({ id: e.id, kind: 'change', title: d.kind === 'cancel' ? 'Cancellation not approved' : 'Reschedule not approved', text, path, at }); break
    }
  }
  for (const s of completed) {
    const photos = s.client.portalPhotoAccess && s._count.photos > 0 ? ` · ${s._count.photos} photos` : ''
    out.push({
      id: `done-${s.id}`, kind: 'done', title: `Service completed${photos}`,
      text: [s.type, s.client.name, s.unit].filter(Boolean).join(' · '),
      path: s.portalRequest ? `/requests/${s.portalRequest.id}` : `/services/${s.id}`,
      at: (s.completedAt ?? now).toISOString(),
    })
  }
  // "Tomorrow" reminders count as new each morning.
  const morning = new Date(`${today}T11:00:00.000Z`)
  for (const s of tomorrow) {
    out.push({
      id: `tmw-${s.id}-${today}`, kind: 'reminder', title: 'Reminder: service tomorrow',
      text: [s.type, s.client.name, s.unit, showTime(addDaysYmd(today, 1)) ? approxTime(formatTime(s.serviceTime)) : ''].filter(Boolean).join(' · '),
      path: s.portalRequest ? `/requests/${s.portalRequest.id}` : `/services/${s.id}`,
      at: (morning < now ? morning : now).toISOString(),
    })
  }
  return out
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 20)
    .map(n => ({ ...n, unread: new Date(n.at).getTime() > seen }))
}

export async function markNotificationsSeen(user: PortalPrincipal) {
  await prisma.portalUser.update({ where: { id: user.id }, data: { notificationsSeenAt: new Date() } })
}

export function unreadCount(list: PortalNotification[]): number {
  return list.filter(n => n.unread).length
}

// For the reminder email; the time only when that day's calendar is published.
export function serviceWhen(date: Date, time: string, showTime: boolean): string {
  const t = showTime ? formatTime(time) : ''
  return formatYmd(dateToYmd(date), { weekday: 'long', month: 'long', day: 'numeric' }) + (t ? ` at around ${t}` : '')
}
