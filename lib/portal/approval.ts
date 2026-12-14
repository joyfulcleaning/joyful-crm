import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { calcPrices } from '@/lib/pricing'
import { withDefaultStaff } from '@/lib/default-staff'
import { logAudit } from '@/lib/audit'
import { notifyEvent } from '@/lib/notify-admin'
import type { AuthUser } from '@/lib/mobile-auth'
import { PortalActionError } from './errors'
import { dateToYmd, isTime, isYmd, todayYmd, ymdToDate } from './dates'
import { canTransition, reference, TRANSITIONS, type RequestAction, type RequestStatus } from './request-status'
import { recordEvent, sendLoggedEmail, staffActor, type EventActor } from './events'
import { loadTimeGate } from './time-visibility'
import {
  changeResolvedEmail, confirmedEmail, dateProposedEmail, declinedEmail, needsInfoEmail, type RequestSummary,
} from './request-emails'

// ─── Joyful's side of a portal request (CRM, admin only) ──────────────────────
// Approval creates exactly one Service, the same way "New Service" in the CRM
// does (default JOYFUL CLEANING staff, audit entry, "new service" alert). The
// request is claimed and the service created in one transaction, and
// portal_requests.serviceId is unique, so approving twice — two clicks, two
// admins, or the client accepting a proposed date at the same moment — still
// makes one service.

export { PortalActionError }

const REQUEST_LOAD = {
  client: {
    select: {
      id: true, name: true, address: true, defaultPaymentMethod: true,
      management: { select: { priceConditions: true } },
    },
  },
  portalUser: { select: { notifyEmail: true } },
} satisfies Prisma.PortalRequestInclude

export type LoadedRequest = Prisma.PortalRequestGetPayload<{ include: typeof REQUEST_LOAD }>

export async function loadRequest(id: string): Promise<LoadedRequest> {
  const row = await prisma.portalRequest.findUnique({ where: { id }, include: REQUEST_LOAD })
  if (!row) throw new PortalActionError(404, 'Request not found.')
  return row
}

export function summaryOf(r: LoadedRequest): RequestSummary {
  return {
    reference: reference(r.number),
    serviceType: r.serviceType,
    unit: r.unit,
    propertyName: r.client.name,
    requestedDate: dateToYmd(r.requestedDate),
  }
}

export function requestLink(linkBase: string, id: string): string {
  return `${linkBase}/requests/${id}`
}

// What calcPrices() gives for this request today, or null (manual price).
export function suggestedPrice(r: Pick<LoadedRequest, 'serviceType' | 'roomSize' | 'client'>): { base: number; fee: number } | null {
  return calcPrices(r.client, r.serviceType, r.roomSize)
}

function money(v: unknown, label: string): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n) || n < 0 || n > 100000) throw new PortalActionError(400, `${label} must be a valid amount.`)
  return Math.round(n * 100) / 100
}

function requireDate(v: unknown, label = 'Date'): string {
  if (!isYmd(v)) throw new PortalActionError(400, `${label} is required.`)
  return v
}

function requireTime(v: unknown): string {
  if (!isTime(v)) throw new PortalActionError(400, 'Time is required (HH:MM).')
  return v
}

function requireText(v: unknown, label: string, max: number): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) throw new PortalActionError(400, `${label} is required.`)
  if (s.length > max) throw new PortalActionError(400, `${label} is too long (max ${max} characters).`)
  return s
}

function optionalText(v: unknown, max: number): string | null {
  const s = typeof v === 'string' ? v.trim() : ''
  return s ? s.slice(0, max) : null
}

// Moves a request from one of `action`'s allowed states to its target, only if
// it is still in one of them. Returns false when someone else got there first.
async function claim(db: Prisma.TransactionClient | typeof prisma, id: string, action: RequestAction, data: Prisma.PortalRequestUpdateManyMutationInput): Promise<boolean> {
  const { from, to } = TRANSITIONS[action]
  const res = await db.portalRequest.updateMany({
    where: { id, status: { in: from as RequestStatus[] }, ...(to === 'approved' ? { serviceId: null } : {}) },
    data: { ...data, status: to },
  })
  return res.count === 1
}

function conflict(r: LoadedRequest): PortalActionError {
  return new PortalActionError(409, `${reference(r.number)} changed in the meantime — reload to see its current state.`)
}

function internalNotes(r: LoadedRequest): string {
  const who = [r.requesterName, r.requesterRole].filter(Boolean).join(', ')
  const contact = [r.requesterEmail, r.requesterPhone].filter(Boolean).join(' · ')
  return `Client Portal request ${reference(r.number)} — ${who}${contact ? ` (${contact})` : ''}`
}

// What the crew needs, as the first message of the service's note thread.
function crewNote(r: LoadedRequest): string {
  return [
    `Access: ${r.accessType}${r.accessDetail ? ` — ${r.accessDetail}` : ''}`,
    r.unitNotes ? `Unit notes: ${r.unitNotes}` : null,
    r.instructions ? `Instructions: ${r.instructions}` : null,
  ].filter(Boolean).join('\n')
}

export type ServiceParams = {
  date: string
  time: string
  basePrice?: number | null
  additionalFee?: number | null
  staffIds?: string[]
  numericKey?: string | null
}

// Claims the request and creates its service in one transaction.
async function createServiceFor(
  r: LoadedRequest,
  p: ServiceParams,
  opts: { action: 'approve' | 'accept_date'; creator: { id: string; name: string }; who: EventActor; eventKind: string },
) {
  let base: number
  let fee: number
  if (p.basePrice != null) {
    base = p.basePrice
    fee = p.additionalFee ?? 0
  } else {
    const auto = suggestedPrice(r)
    if (!auto) throw new PortalActionError(400, 'This service has no automatic price — enter the price.')
    base = auto.base
    fee = p.additionalFee ?? auto.fee
  }
  const staffIds = await withDefaultStaff(p.staffIds ?? [])

  const service = await prisma.$transaction(async tx => {
    const resolved = opts.action === 'approve' ? { resolvedById: opts.creator.id, resolvedAt: new Date() } : { resolvedAt: new Date() }
    if (!(await claim(tx, r.id, opts.action, resolved))) throw conflict(r)
    const svc = await tx.service.create({
      data: {
        clientId: r.clientId,
        createdById: opts.creator.id,
        serviceDate: ymdToDate(p.date),
        serviceTime: p.time,
        type: r.serviceType,
        status: 'pending',
        address: r.client.address,
        unit: r.unit,
        numericKey: p.numericKey || null,
        roomSize: r.roomSize,
        basePrice: base,
        additionalFee: fee,
        total: Math.round((base + fee) * 100) / 100,
        paymentMethod: r.client.defaultPaymentMethod ?? null,
        internalNotes: internalNotes(r),
        sendReminder: false,
      },
    })
    if (staffIds.length) {
      await tx.serviceStaff.createMany({ data: staffIds.map(userId => ({ serviceId: svc.id, userId })), skipDuplicates: true })
    }
    await tx.serviceNote.create({ data: { serviceId: svc.id, authorId: opts.creator.id, body: crewNote(r) } })
    await tx.portalRequest.update({ where: { id: r.id }, data: { serviceId: svc.id } })
    await recordEvent(tx, {
      requestId: r.id,
      who: opts.who,
      kind: opts.eventKind,
      data: { date: p.date, time: p.time, serviceId: svc.id, serviceNumber: svc.serviceNumber },
    })
    return svc
  })

  const auditActor: AuthUser = { id: opts.creator.id, name: opts.creator.name, role: 'admin' }
  logAudit(auditActor, 'create', 'service', service.id, {
    serviceNumber: service.serviceNumber,
    type: service.type,
    serviceDate: service.serviceDate,
    total: service.total,
    via: 'client-portal',
    request: reference(r.number),
    ...(opts.action === 'accept_date' ? { acceptedByClient: r.requesterName } : {}),
  })
  notifyEvent('newSvc', {
    pushTitle: 'New service scheduled',
    pushBody: `#${service.serviceNumber} — ${[service.unit, r.client.name].filter(Boolean).join(' · ')} on ${p.date}`,
    pushData: { type: 'newService', serviceId: service.id },
    emailSubject: `New service scheduled — #${service.serviceNumber}`,
    emailHtml: `
      <p>A new service was scheduled from the Client Portal.</p>
      <ul>
        <li><strong>Service:</strong> #${service.serviceNumber} (${service.type})</li>
        <li><strong>Client:</strong> ${r.client.name}</li>
        <li><strong>Unit:</strong> ${service.unit ?? '—'}</li>
        <li><strong>Date:</strong> ${p.date}</li>
        <li><strong>Request:</strong> ${reference(r.number)} (${opts.action === 'accept_date' ? `${r.requesterName} accepted the proposed date` : `approved by ${opts.creator.name}`})</li>
      </ul>`,
  }).catch(err => console.error('[portal] new service notification failed:', err))
  return service
}

async function emailConfirmed(r: LoadedRequest, date: string, time: string, linkBase: string) {
  const mail = confirmedEmail({ name: r.requesterName, request: summaryOf(r), date, time, link: requestLink(linkBase, r.id) })
  await sendLoggedEmail({ requestId: r.id, to: r.requesterEmail, wantsEmail: r.portalUser?.notifyEmail, template: 'confirmed', ...mail })
}

// ─── Admin actions ─────────────────────────────────────────────────────────────

export async function approveRequest(id: string, body: Record<string, unknown>, staff: AuthUser, linkBase: string) {
  const r = await loadRequest(id)
  if (!canTransition(r.status, 'approve')) throw conflict(r)
  const date = requireDate(body.date)
  const time = requireTime(body.time)
  const basePrice = money(body.basePrice, 'Price')
  const additionalFee = money(body.additionalFee, 'Additional fee')
  const staffIds = Array.isArray(body.staffIds) ? body.staffIds.filter((s): s is string => typeof s === 'string').slice(0, 30) : []
  const numericKey = optionalText(body.numericKey, 60)
  const service = await createServiceFor(r, { date, time, basePrice, additionalFee, staffIds, numericKey }, {
    action: 'approve', creator: staff, who: staffActor(staff), eventKind: 'approved',
  })
  logAudit(staff, 'update', 'portalRequest', r.id, { reference: reference(r.number), action: 'approve', serviceId: service.id })
  // The time goes out only once that day's calendar is published.
  await emailConfirmed(r, date, (await loadTimeGate())(date) ? time : '', linkBase)
  return service
}

export async function proposeDate(id: string, body: Record<string, unknown>, staff: AuthUser, linkBase: string) {
  const r = await loadRequest(id)
  if (!canTransition(r.status, 'propose_date')) throw conflict(r)
  const date = requireDate(body.date)
  if (date < todayYmd()) throw new PortalActionError(400, 'The proposed date is in the past.')
  const time = requireTime(body.time)
  const price = money(body.basePrice, 'Price')
  if (price == null && !suggestedPrice(r)) {
    throw new PortalActionError(400, 'This service has no automatic price — enter the price, so the service can be created when the client accepts.')
  }
  const note = optionalText(body.note, 1000)
  const ok = await prisma.$transaction(async tx => {
    if (!(await claim(tx, r.id, 'propose_date', {
      proposedDate: ymdToDate(date), proposedTime: time, proposedPrice: price, proposedNote: note, proposedById: staff.id,
    }))) return false
    await recordEvent(tx, { requestId: r.id, who: staffActor(staff), kind: 'date_proposed', message: note, data: { date, time } })
    return true
  })
  if (!ok) throw conflict(r)
  logAudit(staff, 'update', 'portalRequest', r.id, { reference: reference(r.number), action: 'propose_date', date, time, price })
  const mail = dateProposedEmail({ name: r.requesterName, request: summaryOf(r), date, time, note, link: requestLink(linkBase, r.id) })
  await sendLoggedEmail({ requestId: r.id, to: r.requesterEmail, wantsEmail: r.portalUser?.notifyEmail, template: 'date_proposed', ...mail })
}

export async function askForInfo(id: string, body: Record<string, unknown>, staff: AuthUser, linkBase: string) {
  const r = await loadRequest(id)
  if (!canTransition(r.status, 'ask_info')) throw conflict(r)
  const question = requireText(body.question, 'Question', 1000)
  const ok = await prisma.$transaction(async tx => {
    if (!(await claim(tx, r.id, 'ask_info', {
      infoQuestion: question, proposedDate: null, proposedTime: null, proposedPrice: null, proposedNote: null, proposedById: null,
    }))) return false
    await recordEvent(tx, { requestId: r.id, who: staffActor(staff), kind: 'info_requested', message: question })
    return true
  })
  if (!ok) throw conflict(r)
  logAudit(staff, 'update', 'portalRequest', r.id, { reference: reference(r.number), action: 'ask_info' })
  const mail = needsInfoEmail({ name: r.requesterName, request: summaryOf(r), question, link: requestLink(linkBase, r.id) })
  await sendLoggedEmail({ requestId: r.id, to: r.requesterEmail, wantsEmail: r.portalUser?.notifyEmail, template: 'needs_info', ...mail })
}

export async function rejectRequest(id: string, body: Record<string, unknown>, staff: AuthUser, linkBase: string) {
  const r = await loadRequest(id)
  if (!canTransition(r.status, 'reject')) throw conflict(r)
  const reason = optionalText(body.reason, 1000)
  const ok = await prisma.$transaction(async tx => {
    if (!(await claim(tx, r.id, 'reject', { rejectReason: reason, resolvedById: staff.id, resolvedAt: new Date() }))) return false
    await recordEvent(tx, { requestId: r.id, who: staffActor(staff), kind: 'rejected', message: reason })
    return true
  })
  if (!ok) throw conflict(r)
  logAudit(staff, 'update', 'portalRequest', r.id, { reference: reference(r.number), action: 'reject' })
  const mail = declinedEmail({ name: r.requesterName, request: summaryOf(r), reason, link: requestLink(linkBase, r.id) })
  await sendLoggedEmail({ requestId: r.id, to: r.requesterEmail, wantsEmail: r.portalUser?.notifyEmail, template: 'rejected', ...mail })
}

// ─── The client accepts Joyful's proposed date ────────────────────────────────
// Creates the service with what the admin proposed. The admin who proposed it
// is recorded as its creator (Service.createdBy must be a staff user).
export async function acceptProposedDate(r: LoadedRequest, who: EventActor, linkBase: string) {
  if (!canTransition(r.status, 'accept_date') || !r.proposedDate || !r.proposedTime) throw conflict(r)
  const creator = await proposerOrAdmin(r.proposedById)
  const date = dateToYmd(r.proposedDate)
  const service = await createServiceFor(
    r,
    { date, time: r.proposedTime, basePrice: r.proposedPrice != null ? Number(r.proposedPrice) : null, additionalFee: r.proposedPrice != null ? 0 : null },
    { action: 'accept_date', creator, who, eventKind: 'date_accepted' },
  )
  await emailConfirmed(r, date, r.proposedTime, linkBase)
  return service
}

async function proposerOrAdmin(id: string | null): Promise<{ id: string; name: string }> {
  if (id) {
    const u = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true } })
    if (u) return u
  }
  const admin = await prisma.user.findFirst({ where: { role: 'admin', status: 'active' }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } })
  if (!admin) throw new PortalActionError(409, 'No admin available to schedule this service — contact Joyful.')
  return admin
}

// ─── Change requests (reschedule / cancellation of a confirmed service) ────────

export async function resolveChangeRequest(changeId: string, body: Record<string, unknown>, staff: AuthUser, linkBase: string) {
  const approve = body.action === 'approve'
  if (!approve && body.action !== 'reject') throw new PortalActionError(400, 'Unknown action.')
  const change = await prisma.portalChangeRequest.findUnique({
    where: { id: changeId },
    include: {
      service: { select: { id: true, serviceNumber: true, serviceDate: true, serviceTime: true, status: true, type: true, unit: true } },
      client: { select: { name: true } },
      request: { select: { id: true, number: true } },
      portalUser: { select: { notifyEmail: true } },
    },
  })
  if (!change) throw new PortalActionError(404, 'Change request not found.')
  if (change.status !== 'pending') throw new PortalActionError(409, 'This change request was already handled — reload.')
  const note = optionalText(body.note, 1000)
  const svc = change.service
  let newDate = dateToYmd(svc.serviceDate)
  let newTime = svc.serviceTime

  if (approve) {
    if (!['pending', 'reschedule'].includes(svc.status)) {
      throw new PortalActionError(409, `The service is already ${svc.status.replace('_', ' ')} — it can't be changed. Reject the request instead.`)
    }
    if (change.kind === 'reschedule') {
      newDate = body.date !== undefined && body.date !== '' ? requireDate(body.date) : change.newDate ? dateToYmd(change.newDate) : requireDate(undefined)
      newTime = body.time !== undefined && body.time !== '' ? requireTime(body.time) : svc.serviceTime
    }
  }

  await prisma.$transaction(async tx => {
    const res = await tx.portalChangeRequest.updateMany({
      where: { id: change.id, status: 'pending' },
      data: { status: approve ? 'approved' : 'rejected', adminNote: note, resolvedById: staff.id, resolvedAt: new Date() },
    })
    if (res.count !== 1) throw new PortalActionError(409, 'This change request was already handled — reload.')
    if (approve) {
      if (change.kind === 'cancel') {
        await tx.service.update({ where: { id: svc.id }, data: { status: 'cancelled' } })
      } else {
        const moved = newDate !== dateToYmd(svc.serviceDate)
        await tx.service.update({
          where: { id: svc.id },
          data: { serviceDate: ymdToDate(newDate), serviceTime: newTime, ...(moved ? { reminderSentAt: null } : {}) },
        })
      }
    }
    await recordEvent(tx, {
      requestId: change.requestId,
      changeRequestId: change.id,
      who: staffActor(staff),
      kind: approve ? 'change_approved' : 'change_rejected',
      message: note,
      data: { kind: change.kind, date: newDate, time: newTime },
    })
  })

  if (approve) {
    logAudit(staff, 'update', 'service', svc.id, {
      serviceNumber: svc.serviceNumber,
      via: 'client-portal',
      changes: change.kind === 'cancel' ? { status: 'cancelled' } : { serviceDate: newDate, serviceTime: newTime },
    })
  }
  logAudit(staff, 'update', 'portalChangeRequest', change.id, { action: approve ? 'approve' : 'reject', kind: change.kind, serviceNumber: svc.serviceNumber })

  const ref = change.request ? reference(change.request.number) : `#${svc.serviceNumber}`
  // The time goes out only once that day's calendar is published.
  const showTime = change.kind !== 'cancel' && newDate ? (await loadTimeGate())(newDate) : false
  const mail = changeResolvedEmail({
    name: change.requesterName, reference: ref, serviceType: svc.type, unit: svc.unit ?? '—', propertyName: change.client.name,
    kind: change.kind === 'cancel' ? 'cancel' : 'reschedule', approved: approve, date: newDate, time: showTime ? newTime : '', note,
    link: change.request ? requestLink(linkBase, change.request.id) : `${linkBase}/services/${svc.id}`,
  })
  await sendLoggedEmail({
    requestId: change.requestId, changeRequestId: change.id, to: change.requesterEmail,
    wantsEmail: change.portalUser?.notifyEmail, template: approve ? 'change_approved' : 'change_rejected', ...mail,
  })
}
