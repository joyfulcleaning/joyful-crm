import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import type { PortalPrincipal } from './session'
import { canAccessClient } from './auth'
import { PortalActionError } from './errors'
import { dateToYmd, formatYmd } from './dates'
import { isDoneish, portalStatusOf, reference } from './request-status'
import { crmBase, notifyJoyful } from './events'
import { esc } from './emails'

// ─── Client ratings of completed services ─────────────────────────────────────
// One per service, once it is completed or invoiced. 3 stars or fewer alerts
// Joyful (email + push) so a bad visit gets a call back.

export const LOW_RATING = 3

export async function rateService(user: PortalPrincipal, serviceId: string, body: Record<string, unknown>) {
  const stars = Number(body.stars)
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new PortalActionError(400, 'Choose 1 to 5 stars.')
  const comment = typeof body.comment === 'string' && body.comment.trim() ? body.comment.trim().slice(0, 1000) : null
  const service = await prisma.service.findUnique({
    where: { id: serviceId },
    select: {
      id: true, serviceNumber: true, clientId: true, status: true, invoicedAt: true, serviceDate: true, type: true, unit: true,
      client: { select: { name: true } }, portalRequest: { select: { number: true } },
    },
  })
  if (!service) throw new PortalActionError(404, 'Service not found.')
  if (!canAccessClient(user, service.clientId)) throw new PortalActionError(403, 'You do not have access to this service.')
  if (!isDoneish(portalStatusOf({ status: 'approved' }, service))) throw new PortalActionError(409, 'You can rate a service once it is completed.')
  try {
    await prisma.portalRating.create({
      data: { serviceId, clientId: service.clientId, portalUserId: user.id, raterName: user.name, stars, comment },
    })
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new PortalActionError(409, 'This service was already rated.')
    }
    throw err
  }
  if (stars <= LOW_RATING) {
    const ref = service.portalRequest ? reference(service.portalRequest.number) : `#${service.serviceNumber}`
    const when = formatYmd(dateToYmd(service.serviceDate))
    await notifyJoyful({
      subject: `Client Portal: ${stars}-star rating — ${service.client.name}, unit ${service.unit ?? '—'}`,
      html: `<p>${esc(user.name)} rated a service <b>${stars} of 5</b>.</p>
        <ul><li><strong>Service:</strong> ${esc(ref)} · ${esc(service.type)} · Unit ${esc(service.unit ?? '—')} · ${esc(when)}</li>
        <li><strong>Property:</strong> ${esc(service.client.name)}</li></ul>
        ${comment ? `<p>“${esc(comment)}”</p>` : ''}
        <p><a href="${esc(crmBase())}/ai-requests?tab=portal">See ratings in the CRM</a></p>`,
      pushTitle: `${stars}-star rating from the Client Portal`,
      pushBody: `${service.client.name} · ${service.unit ?? ''} · ${service.type}`,
      view: 'ratings',
    })
  }
}

export async function listRatingsForAdmin() {
  const rows = await prisma.portalRating.findMany({
    orderBy: { createdAt: 'desc' },
    take: 300,
    include: { service: { select: { serviceNumber: true, serviceDate: true, type: true, unit: true } }, client: { select: { name: true } } },
  })
  return rows.map(r => ({
    id: r.id,
    stars: r.stars,
    comment: r.comment,
    raterName: r.raterName,
    createdAt: r.createdAt.toISOString(),
    clientName: r.client.name,
    serviceNumber: r.service.serviceNumber,
    serviceDate: dateToYmd(r.service.serviceDate),
    serviceType: r.service.type,
    unit: r.service.unit,
  }))
}
