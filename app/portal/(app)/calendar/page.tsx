import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { listPortalServices, SERVICE_HISTORY_DAYS } from '@/lib/portal/services'
import { listPortalRequests, MAX_DAYS_AHEAD } from '@/lib/portal/requests'
import { loadPortalProperties } from '@/lib/portal/properties'
import { addDaysYmd, todayYmd } from '@/lib/portal/dates'
import { closedDaysBetween } from '@/lib/closed-days'
import { loadClosedDays } from '@/lib/closed-days-server'
import PortalCalendar, { type CalEvent } from '@/components/portal/PortalCalendar'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Calendar' }

export default async function CalendarPage() {
  const [user, base] = await Promise.all([getPortalUserFromCookies(), getPortalBase()])
  if (!user) redirect(`${base}/login`)
  const [services, requests, properties] = await Promise.all([
    listPortalServices(user),
    listPortalRequests(user),
    loadPortalProperties(user),
  ])
  const openStatuses = new Set(['submitted', 'review', 'info', 'proposed'])
  const events: CalEvent[] = [
    // Cancelled services stay on their day (struck through) as part of the history.
    ...services.map(s => ({
      id: s.id,
      href: s.request ? `/requests/${s.request.id}` : `/services/${s.id}`,
      date: s.date, time: s.time, timePending: s.timePending, unit: s.unit ?? '', serviceType: s.serviceType,
      reference: s.reference, roomSize: s.roomSize ?? '', dateLabel: '', change: s.changeRequested,
      propertyId: s.propertyId, propertyName: s.propertyName,
      status: s.status, statusLabel: s.statusLabel, statusCls: s.statusCls, unconfirmed: false,
    })),
    // Requests not confirmed yet, on the date asked for (or proposed).
    ...requests.filter(r => openStatuses.has(r.status)).map(r => ({
      id: r.id, href: `/requests/${r.id}`, date: r.date, time: r.time, timePending: r.timePending, unit: r.unit, serviceType: r.serviceType,
      reference: r.reference, roomSize: r.roomSize ?? '', dateLabel: r.dateLabel, change: r.changeRequested,
      propertyId: r.propertyId, propertyName: r.propertyName,
      status: r.status, statusLabel: r.statusLabel, statusCls: r.statusCls, unconfirmed: true,
    })),
  ]
  const today = todayYmd()
  return (
    <PortalCalendar
      events={events}
      properties={properties.map(p => ({ id: p.id, name: p.name }))}
      today={today}
      historyDays={SERVICE_HISTORY_DAYS}
      closedDays={closedDaysBetween(today, addDaysYmd(today, MAX_DAYS_AHEAD), await loadClosedDays(), { portal: true })}
    />
  )
}
