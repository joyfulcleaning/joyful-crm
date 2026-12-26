export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { rejectUnauthorizedCron } from '@/lib/cron-auth'
import { addDaysYmd, todayYmd, ymdToDate } from '@/lib/portal/dates'
import { sendLoggedEmail } from '@/lib/portal/events'
import { reminderEmail } from '@/lib/portal/request-emails'
import { serviceWhen } from '@/lib/portal/notifications'
import { loadTimeGate } from '@/lib/portal/time-visibility'
import { FEE_TYPE_NAMES } from '@/lib/service-types'

/**
 * Day-before reminder to the Client Portal users of a property, for every
 * service tomorrow — only on properties where Joyful turned "24-hour
 * reminders" on in the client's profile, and only to users who keep email
 * updates on. Separate from the CRM's own client reminder
 * (send-service-reminders), which is untouched.
 *
 * Each service/date is claimed in portal_reminders before sending, so a re-run
 * never sends twice; moving a service to another day re-arms it.
 */
export async function GET(request: Request) {
  const rejected = rejectUnauthorizedCron(request, 'portal-reminders')
  if (rejected) return rejected

  try {
    const target = addDaysYmd(todayYmd(), 1)
    const base = (process.env.PORTAL_PUBLIC_URL?.trim() || `${(process.env.NEXTAUTH_URL || 'https://joyful-crm.vercel.app').replace(/\/+$/, '')}/portal`).replace(/\/+$/, '')
    const services = await prisma.service.findMany({
      where: {
        serviceDate: ymdToDate(target),
        status: { notIn: ['cancelled', 'completed'] },
        type: { notIn: FEE_TYPE_NAMES },
        client: { portalReminders: true },
      },
      select: {
        id: true, serviceDate: true, serviceTime: true, type: true, unit: true, clientId: true,
        client: { select: { name: true } }, portalRequest: { select: { id: true } },
      },
    })

    // Runs in the morning, usually before Joyful publishes tomorrow's calendar,
    // so the time goes in only when it is already published.
    const showTime = (await loadTimeGate())(target)
    let sent = 0
    let skipped = 0
    for (const svc of services) {
      const people = await prisma.portalUserClient.findMany({
        where: { clientId: svc.clientId, portalUser: { status: 'active', notifyEmail: true } },
        select: { portalUser: { select: { name: true, email: true } } },
      })
      if (people.length === 0) { skipped++; continue }
      try {
        await prisma.portalReminder.create({ data: { serviceId: svc.id, serviceDate: svc.serviceDate, recipients: people.length } })
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') { skipped++; continue }
        throw err
      }
      const link = svc.portalRequest ? `${base}/requests/${svc.portalRequest.id}` : `${base}/services/${svc.id}`
      for (const { portalUser } of people) {
        const mail = reminderEmail({
          name: portalUser.name, serviceType: svc.type, unit: svc.unit, propertyName: svc.client.name,
          when: serviceWhen(svc.serviceDate, svc.serviceTime, showTime), timePending: !showTime, link,
        })
        const outcome = await sendLoggedEmail({ requestId: svc.portalRequest?.id ?? null, to: portalUser.email, template: 'reminder', ...mail })
        if (outcome === 'sent') sent++
      }
    }
    return NextResponse.json({ ok: true, date: target, services: services.length, sent, skipped })
  } catch (error) {
    console.error('Cron portal-reminders:', error)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}
