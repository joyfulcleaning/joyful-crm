import { prisma } from '@/lib/prisma'
import type { AuthUser } from '@/lib/mobile-auth'
import type { PortalPrincipal } from './session'
import { canAccessClient } from './auth'
import { dateToYmd, todayYmd } from './dates'
import { PortalActionError } from './errors'
import { clientActor, crmBase, notifyJoyful, recordEvent, sendLoggedEmail, staffActor } from './events'
import { joyfulClientActionEmail, noteReplyEmail } from './request-emails'
import { canAddServiceNote, portalStatusOf, reference } from './request-status'
import { isFeeType } from '@/lib/service-types'

// ─── Notes on a confirmed service (Julio, 2026-12-30) ─────────────────────────
// The client leaves a note ("please come before noon") without touching the
// date; Joyful gets an email and a push, and can answer. The conversation
// lives in portal_events, linked to the service through data.serviceId, so
// services Joyful scheduled in the CRM (no portal request) have it too.
// The crew thread (service_notes) only gets a copy of what the client wrote;
// what the crew and the office write there never reaches the client.

export const NOTE_KIND = 'service_note'
export const NOTE_REPLY_KIND = 'service_note_reply'
const MAX_NOTE = 1000

export type ServiceMessage = { id: string; from: 'client' | 'joyful'; name: string; portalUserId: string | null; text: string; at: string }

export async function loadServiceMessages(serviceId: string): Promise<ServiceMessage[]> {
  const rows = await prisma.portalEvent.findMany({
    where: { kind: { in: [NOTE_KIND, NOTE_REPLY_KIND] }, data: { path: ['serviceId'], equals: serviceId } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, kind: true, actorName: true, portalUserId: true, message: true, createdAt: true },
  })
  return rows.map(e => ({
    id: e.id,
    from: e.kind === NOTE_KIND ? 'client' as const : 'joyful' as const,
    name: e.actorName,
    portalUserId: e.portalUserId,
    text: e.message ?? '',
    at: e.createdAt.toISOString(),
  }))
}

function noteText(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) throw new PortalActionError(400, 'Write a message first.')
  if (s.length > MAX_NOTE) throw new PortalActionError(400, `The message is too long (max ${MAX_NOTE} characters).`)
  return s
}

async function loadService(id: string) {
  const service = await prisma.service.findUnique({
    where: { id },
    select: {
      id: true, serviceNumber: true, clientId: true, status: true, invoicedAt: true, serviceDate: true, type: true, unit: true,
      client: { select: { name: true } },
      portalRequest: { select: { id: true, number: true } },
    },
  })
  if (!service || isFeeType(service.type)) throw new PortalActionError(404, 'Service not found.')
  return service
}

const refOf = (s: Awaited<ReturnType<typeof loadService>>) => (s.portalRequest ? reference(s.portalRequest.number) : `#${s.serviceNumber}`)

export async function addClientNote(user: PortalPrincipal, serviceId: string, body: Record<string, unknown>) {
  const message = noteText(body.message)
  const service = await loadService(serviceId)
  if (!canAccessClient(user, service.clientId)) throw new PortalActionError(403, 'You do not have access to this service.')
  const ymd = dateToYmd(service.serviceDate)
  if (!canAddServiceNote(portalStatusOf({ status: 'approved' }, service), ymd, todayYmd())) {
    throw new PortalActionError(409, 'Notes can no longer be added to this service — call Joyful at (919) 322-9092.')
  }
  const requestId = service.portalRequest?.id ?? null
  await prisma.$transaction(async tx => {
    await recordEvent(tx, {
      requestId, who: clientActor(user), kind: NOTE_KIND, message, data: { serviceId: service.id, clientId: service.clientId },
    })
    // No author: the writer isn't staff, so the text says who it is.
    await tx.serviceNote.create({ data: { serviceId: service.id, authorId: null, body: `Client note — ${user.name}: ${message}` } })
  })

  const ref = refOf(service)
  const title = 'left a note on a confirmed service'
  const mail = joyfulClientActionEmail({
    title,
    request: { reference: ref, serviceType: service.type, unit: service.unit ?? '—', propertyName: service.client.name, requestedDate: ymd },
    requester: user.name,
    detail: message,
    link: `${crmBase()}/services?service=${service.id}`,
  })
  await notifyJoyful({
    ...mail,
    pushTitle: `Client note · ${service.client.name}${service.unit ? ` · Unit ${service.unit}` : ''}`,
    pushBody: `${user.name}: ${message.length > 140 ? message.slice(0, 137) + '…' : message}`,
    // The app opens the service itself, on its notes.
    pushData: { type: 'serviceNote', serviceId: service.id },
  })
}

// Joyful's answer. Only once the client has written: this is a reply, not a
// way to message clients out of the blue.
export async function replyToClientNote(serviceId: string, body: Record<string, unknown>, staff: AuthUser, linkBase: string) {
  const message = noteText(body.message)
  const service = await loadService(serviceId)
  const authors = [...new Set((await loadServiceMessages(serviceId)).filter(m => m.from === 'client').map(m => m.portalUserId).filter((x): x is string => !!x))]
  if (authors.length === 0) throw new PortalActionError(409, 'The client has not left a note on this service.')
  const requestId = service.portalRequest?.id ?? null
  await recordEvent(prisma, {
    requestId, who: staffActor(staff), kind: NOTE_REPLY_KIND, message, data: { serviceId: service.id, clientId: service.clientId },
  })

  // Whoever wrote gets the email, if they still have access to the property.
  // Everyone else on the property sees it in the portal's bell.
  const users = await prisma.portalUser.findMany({
    where: { id: { in: authors }, status: 'active', clients: { some: { clientId: service.clientId } } },
    select: { name: true, email: true, notifyEmail: true },
  })
  for (const u of users) {
    const mail = noteReplyEmail({
      name: u.name, reference: refOf(service), serviceType: service.type, unit: service.unit, propertyName: service.client.name,
      date: dateToYmd(service.serviceDate), message,
      link: service.portalRequest ? `${linkBase}/requests/${service.portalRequest.id}` : `${linkBase}/services/${service.id}`,
    })
    await sendLoggedEmail({ requestId, to: u.email, wantsEmail: u.notifyEmail, template: 'note_reply', ...mail })
  }
}
