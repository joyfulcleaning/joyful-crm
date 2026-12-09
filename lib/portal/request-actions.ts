import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import type { PortalPrincipal } from './session'
import { canAccessClient } from './auth'
import { dateToYmd, formatYmd, isYmd, todayYmd, ymdToDate } from './dates'
import { canRequestChange, canTransition, portalStatusOf, reference, TRANSITIONS } from './request-status'
import { clientActor, crmBase, notifyJoyful, recordEvent } from './events'
import { joyfulClientActionEmail } from './request-emails'
import { acceptProposedDate, loadRequest, PortalActionError, summaryOf, type LoadedRequest } from './approval'
import { dateProblem } from './requests'

// ─── What the client can do on a request ──────────────────────────────────────
// Every function checks that the request belongs to one of the user's
// properties before anything else (403 otherwise).

async function loadOwn(user: PortalPrincipal, id: string): Promise<LoadedRequest> {
  const r = await loadRequest(id)
  if (!canAccessClient(user, r.clientId)) throw new PortalActionError(403, 'You do not have access to this request.')
  return r
}

function conflict(r: LoadedRequest): PortalActionError {
  return new PortalActionError(409, `${reference(r.number)} changed in the meantime — reload the page.`)
}

function crmLink(): string {
  return `${crmBase()}/ai-requests?tab=portal`
}

function tellJoyful(r: LoadedRequest, user: PortalPrincipal, title: string, detail?: string | null) {
  const mail = joyfulClientActionEmail({ title, request: summaryOf(r), requester: user.name, detail, link: crmLink() })
  return notifyJoyful({
    ...mail,
    pushTitle: `Client Portal: ${title}`,
    pushBody: `${reference(r.number)} · ${r.client.name} · Unit ${r.unit}`,
    requestId: r.id,
  })
}

function text(v: unknown, label: string, max: number, required: boolean): string | null {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) {
    if (required) throw new PortalActionError(400, `${label} is required.`)
    return null
  }
  if (s.length > max) throw new PortalActionError(400, `${label} is too long (max ${max} characters).`)
  return s
}

export async function replyToRequest(user: PortalPrincipal, id: string, body: Record<string, unknown>) {
  const r = await loadOwn(user, id)
  const message = text(body.message, 'Your reply', 2000, true)!
  if (!canTransition(r.status, 'reply')) throw conflict(r)
  const ok = await prisma.$transaction(async tx => {
    const res = await tx.portalRequest.updateMany({
      where: { id: r.id, status: { in: TRANSITIONS.reply.from } },
      data: { status: TRANSITIONS.reply.to },
    })
    if (res.count !== 1) return false
    await recordEvent(tx, { requestId: r.id, who: clientActor(user), kind: 'replied', message })
    return true
  })
  if (!ok) throw conflict(r)
  await tellJoyful(r, user, 'client replied', message)
}

export async function acceptDate(user: PortalPrincipal, id: string, linkBase: string) {
  const r = await loadOwn(user, id)
  await acceptProposedDate(r, clientActor(user), linkBase)
  await tellJoyful(r, user, `accepted ${r.proposedDate ? formatYmd(dateToYmd(r.proposedDate)) : 'the proposed date'} — service created`)
}

export async function declineDate(user: PortalPrincipal, id: string, body: Record<string, unknown>) {
  const r = await loadOwn(user, id)
  const reason = text(body.reason, 'Reason', 1000, false)
  if (!canTransition(r.status, 'decline_date')) throw conflict(r)
  const ok = await prisma.$transaction(async tx => {
    const res = await tx.portalRequest.updateMany({
      where: { id: r.id, status: { in: TRANSITIONS.decline_date.from } },
      data: { status: TRANSITIONS.decline_date.to, proposedDate: null, proposedTime: null, proposedPrice: null, proposedNote: null, proposedById: null },
    })
    if (res.count !== 1) return false
    await recordEvent(tx, { requestId: r.id, who: clientActor(user), kind: 'date_declined', message: reason })
    return true
  })
  if (!ok) throw conflict(r)
  await tellJoyful(r, user, 'declined the proposed date', reason)
}

// Reschedule or cancellation of a confirmed service. The service stays on the
// calendar until Joyful approves. Fees are not applied yet (Julio, 2026-12-07:
// decided later).
export async function requestChange(user: PortalPrincipal, id: string, body: Record<string, unknown>) {
  const r = await loadOwn(user, id)
  if (!r.serviceId) throw conflict(r)
  await requestServiceChange(user, r.serviceId, body)
}

// Same, for any service of the user's properties — including the ones Joyful
// scheduled straight in the CRM (no portal request behind them).
export async function requestServiceChange(user: PortalPrincipal, serviceId: string, body: Record<string, unknown>) {
  const kind = body.kind === 'cancel' ? 'cancel' : body.kind === 'reschedule' ? 'reschedule' : null
  if (!kind) throw new PortalActionError(400, 'Choose reschedule or cancel.')
  const reason = text(body.reason, 'Reason', 1000, true)!
  const service = await prisma.service.findUnique({
    where: { id: serviceId },
    select: {
      id: true, serviceNumber: true, clientId: true, status: true, invoicedAt: true, serviceDate: true, type: true, unit: true,
      client: { select: { name: true } },
      portalRequest: { select: { id: true, number: true } },
    },
  })
  if (!service) throw new PortalActionError(404, 'Service not found.')
  if (!canAccessClient(user, service.clientId)) throw new PortalActionError(403, 'You do not have access to this service.')
  const pending = await prisma.portalChangeRequest.count({ where: { serviceId, status: 'pending' } })
  const today = todayYmd()
  const serviceYmd = dateToYmd(service.serviceDate)
  if (!canRequestChange(portalStatusOf({ status: 'approved' }, service), serviceYmd, today, pending > 0)) {
    throw new PortalActionError(409, pending > 0
      ? 'A change is already waiting for Joyful on this service.'
      : 'This service can no longer be changed from the portal — call Joyful at (919) 322-9092.')
  }
  let newDate: string | null = null
  if (kind === 'reschedule') {
    if (!isYmd(body.newDate)) throw new PortalActionError(400, 'Choose the new date.')
    newDate = body.newDate
    const problem = dateProblem(newDate, today)
    if (problem) throw new PortalActionError(400, problem)
    if (newDate === serviceYmd) throw new PortalActionError(400, 'Choose a date different from the current one.')
  }
  const requestId = service.portalRequest?.id ?? null
  try {
    await prisma.$transaction(async tx => {
      const change = await tx.portalChangeRequest.create({
        data: {
          serviceId: service.id, clientId: service.clientId, requestId, portalUserId: user.id,
          requesterName: user.name, requesterEmail: user.email,
          kind, newDate: newDate ? ymdToDate(newDate) : null, reason,
        },
      })
      await recordEvent(tx, {
        requestId, changeRequestId: change.id, who: clientActor(user), kind: 'change_requested',
        message: reason, data: { kind, date: newDate, serviceId: service.id },
      })
    })
  } catch (err) {
    // portal_change_requests_one_pending_per_service: someone else just sent one.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new PortalActionError(409, 'A change is already waiting for Joyful on this service.')
    }
    throw err
  }
  const ref = service.portalRequest ? reference(service.portalRequest.number) : `#${service.serviceNumber}`
  const title = kind === 'cancel' ? 'asked to cancel a confirmed service' : `asked to reschedule to ${formatYmd(newDate!)}`
  const mail = joyfulClientActionEmail({
    title,
    request: { reference: ref, serviceType: service.type, unit: service.unit ?? '—', propertyName: service.client.name, requestedDate: serviceYmd },
    requester: user.name,
    detail: reason,
    link: crmLink(),
  })
  await notifyJoyful({ ...mail, pushTitle: `Client Portal: ${title}`, pushBody: `${ref} · ${service.client.name} · Unit ${service.unit ?? '—'}`,
    // A service Joyful scheduled in the CRM has no request: open the Changes list.
    requestId: requestId ?? undefined, view: requestId ? 'requests' : 'changes' })
}
