// "Service completed" email to the portal users of the service's property —
// their own work email, never the client record's email. Only on properties
// where Joyful turned "Completed emails" on, and only to active users who keep
// email updates on. Called when a service changes to completed; never throws.
import { prisma } from '@/lib/prisma'
import { dateToYmd } from './dates'
import { sendLoggedEmail } from './events'
import { completedEmail } from './request-emails'

const NOT_VISITS = ['Cancellation Fee', 'Inspection Fee']

function linkBase(): string {
  const configured = process.env.PORTAL_PUBLIC_URL?.trim()
  return (configured || `${(process.env.NEXTAUTH_URL || 'https://joyful-crm.vercel.app').replace(/\/+$/, '')}/portal`).replace(/\/+$/, '')
}

export async function emailPortalCompleted(serviceId: string): Promise<number> {
  try {
    const svc = await prisma.service.findUnique({
      where: { id: serviceId },
      select: {
        id: true, type: true, unit: true, serviceDate: true, status: true, completionNotes: true, clientId: true,
        client: { select: { name: true, portalCompletedEmails: true, portalPhotoAccess: true } },
        portalRequest: { select: { id: true } },
      },
    })
    if (!svc || svc.status !== 'completed' || !svc.client.portalCompletedEmails || NOT_VISITS.includes(svc.type)) return 0
    const people = await prisma.portalUserClient.findMany({
      where: { clientId: svc.clientId, portalUser: { status: 'active' } },
      select: { portalUser: { select: { name: true, email: true, notifyEmail: true } } },
    })
    const base = linkBase()
    const link = svc.portalRequest ? `${base}/requests/${svc.portalRequest.id}` : `${base}/services/${svc.id}`
    const note = svc.completionNotes?.trim() || null
    let sent = 0
    for (const { portalUser } of people) {
      const mail = completedEmail({
        name: portalUser.name, serviceType: svc.type, unit: svc.unit, propertyName: svc.client.name,
        date: dateToYmd(svc.serviceDate), note, photos: svc.client.portalPhotoAccess, link,
      })
      const outcome = await sendLoggedEmail({
        requestId: svc.portalRequest?.id ?? null, to: portalUser.email, wantsEmail: portalUser.notifyEmail,
        template: 'completed', ...mail,
      })
      if (outcome === 'sent') sent++
    }
    return sent
  } catch (err) {
    console.error('[portal] completed email failed:', err)
    return 0
  }
}
