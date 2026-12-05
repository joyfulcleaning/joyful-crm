import { prisma } from '@/lib/prisma'
import { sendPlainEmail } from '@/lib/email'
import { normalizePhone } from '@/lib/phone'
import { HOURLY_SLOTS, isWorkingDay } from '@/lib/scheduling'
import { calcPrices, calcPrivatePrices, calcSqftEstimate, SQFT_RATES, PRIVATE_CUSTOMER_NAME } from '@/lib/pricing'
import {
  type HandlerResult, findServiceForCaller,
  createService, rescheduleOrCancelService, createSqftEstimate, scheduleEstimateVisit,
} from '@/lib/ai-handlers'
import { sendPushToRoles, pendingRequestCount, REQUEST_SOUND, REQUEST_THREAD } from '@/lib/push'

// Approval queue in front of the AI phone assistant's write actions. Instead
// of executing immediately, schedule_service/reschedule_or_cancel_service/
// create_sqft_estimate/schedule_estimate_visit land here as a pending
// AiRequest; resolveAiRequest() calls into the real, unmodified functions in
// lib/ai-handlers.ts once staff approves.

// A request is still being worked while it is pending (nobody has reached the
// customer yet) or in_progress (someone has: a call, a text, an email, or a
// visit booked). Only approved (Completed) and rejected (Cancelled) are done.
export const OPEN_STATUSES = ['pending', 'in_progress'] as const
export const AI_REQUEST_STATUSES = ['pending', 'in_progress', 'approved', 'rejected'] as const
export const isOpenStatus = (s: string) => (OPEN_STATUSES as readonly string[]).includes(s)

// Types whose approve/complete creates nothing by itself, so marking them done
// (or reopening them) by hand can never book something twice.
const NOTHING_TO_EXECUTE = new Set(['quote_request', 'needs_followup'])

function prettyDate(iso?: string): string {
  if (!iso) return ''
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

function prettyTime(hhmm?: string): string {
  if (!hhmm) return ''
  const [h, m] = hhmm.split(':').map(Number)
  const period = h < 12 ? 'AM' : 'PM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return m === 0 ? `${h12}:00 ${period}` : `${h12}:${String(m).padStart(2, '0')} ${period}`
}

async function notifyAdmin(request: { id: string; type: string; summary: string; callerName: string | null; callerPhone: string | null; callerEmail: string | null }) {
  try {
    const [emailSetting, toggleSetting] = await Promise.all([
      prisma.setting.findUnique({ where: { key: 'biz.email' } }),
      prisma.setting.findUnique({ where: { key: 'notif.aiRequest' } }),
    ])
    const adminEmail = emailSetting?.value
    if (!adminEmail || toggleSetting?.value === 'false') return

    await sendPlainEmail(
      adminEmail,
      `New AI request: ${request.summary}`,
      `<p>A caller's request needs your review.</p>
       <p><b>Type:</b> ${request.type}<br/>
       <b>From:</b> ${request.callerName || 'Unknown'} ${request.callerPhone || ''} ${request.callerEmail || ''}<br/>
       <b>Details:</b> ${request.summary}</p>
       <p><a href="https://joyful-crm.vercel.app/ai-requests">Review in the CRM</a></p>`
    )
  } catch (err) {
    console.error('Error notifying admin of AI request:', err)
  }

  await sendPushToRoles(
    'aiRequest', 'New AI request', request.summary,
    { type: 'aiRequest', requestId: request.id },
    { sound: REQUEST_SOUND, threadId: REQUEST_THREAD, badge: await pendingRequestCount() },
  )
}

// Fallback for the post-call extraction path (lib/ai-post-call.ts): used when
// a call clearly ended without enough confirmed data to submit one of the 4
// request types above (caller hung up early, or the platform's analysis came
// back empty/incomplete). Keeps the lead from being silently dropped — staff
// see it in /ai-requests with whatever partial data + transcript we have and
// call the customer back, same recovery pattern as a rejected request.
export async function notifyFollowUpNeeded(
  platform: string,
  meta: { callId?: string; transcript?: string; summary?: string },
  partialData: { callerName?: string; callerPhone?: string; callerEmail?: string; [key: string]: unknown },
  reason: string
): Promise<HandlerResult> {
  const callerName = partialData.callerName || null
  const callerPhone = partialData.callerPhone || null
  const callerEmail = partialData.callerEmail || null

  const summary = `A call ended without enough confirmed information to submit automatically (${reason}). ` +
    `${meta.summary ? meta.summary + ' ' : ''}Please call the customer back to confirm details.`

  const request = await prisma.aiRequest.create({
    data: {
      platform: platform || null,
      type: 'needs_followup',
      callerName, callerPhone, callerEmail,
      clientId: null,
      summary,
      payload: { ...partialData, reason, callId: meta.callId || null, transcript: meta.transcript || null } as any,
    },
  })
  await notifyAdmin(request)

  return { status: 200, body: { submitted: true, requestId: request.id, fallback: true } }
}

export async function requestService(args: {
  clientId?: string; clientName?: string; clientPhone?: string; clientEmail?: string
  address?: string; city?: string; state?: string; zip?: string; unit?: string
  type?: string; roomSize?: string; frequency?: string
  serviceDate?: string; serviceTime?: string; notes?: string
}, platform?: string): Promise<HandlerResult> {
  const { clientId, clientName, clientPhone, clientEmail, address, city, state, zip, type, roomSize, frequency, serviceDate, serviceTime, notes } = args

  if (!address || !type || !serviceDate || !serviceTime || !roomSize) {
    return { status: 400, body: { error: 'address, type, serviceDate, serviceTime and roomSize (bedroom count) are required' } }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) {
    return { status: 400, body: { error: 'serviceDate must be YYYY-MM-DD' } }
  }
  if (!isWorkingDay(serviceDate)) {
    return { status: 400, body: { error: 'We are closed that day. We work Monday through Friday.' } }
  }
  if (!HOURLY_SLOTS.includes(serviceTime)) {
    return { status: 400, body: { error: `serviceTime must be one of: ${HOURLY_SLOTS.join(', ')}` } }
  }

  let client = clientId
    ? await prisma.client.findUnique({ where: { id: clientId }, include: { management: true } })
    : null
  if (!client && clientPhone) {
    const target = normalizePhone(clientPhone)
    const candidates = await prisma.client.findMany({ where: { phone: { not: null } }, include: { management: true } })
    client = candidates.find(c => c.phone && normalizePhone(c.phone) === target) || null
  }
  if (!client && (!clientName || !clientPhone)) {
    return { status: 400, body: { error: 'clientName and clientPhone are required for a new customer' } }
  }

  const conflict = await prisma.service.findFirst({
    where: { serviceDate: new Date(`${serviceDate}T00:00:00.000Z`), serviceTime, status: { not: 'cancelled' } },
    select: { id: true },
  })
  if (conflict) return { status: 409, body: { error: 'Time slot already booked' } }

  let estimatedPrice: number | null = null
  if (client) {
    const freq = frequency || 'one_time'
    const priced = client.management?.name === PRIVATE_CUSTOMER_NAME
      ? calcPrivatePrices(client, freq)
      : calcPrices(client, type, roomSize || '')
    if (priced) estimatedPrice = priced.base + priced.fee
  }

  const summary = `We received a call from ${client?.name || clientName}. ` +
    (client
      ? `An existing customer in our system. `
      : `Not an existing customer in our system — we took down the information. `) +
    `Interested in a ${type} on ${prettyDate(serviceDate)} at ${prettyTime(serviceTime)}` +
    (address ? ` at ${address}` : '') +
    (frequency && frequency !== 'one_time' ? ` (${frequency})` : '') +
    `. All the details are recorded in this request.`

  const request = await prisma.aiRequest.create({
    data: {
      platform: platform || null,
      type: 'schedule_service',
      callerName: client?.name || clientName || null,
      callerPhone: client?.phone || clientPhone || null,
      callerEmail: client?.email || clientEmail || null,
      clientId: client?.id || null,
      summary,
      payload: { ...args, notes: notes || summary, isNewClient: !client, estimatedPrice } as any,
    },
  })
  await notifyAdmin(request)

  return { status: 200, body: { submitted: true, requestId: request.id } }
}

export async function requestRescheduleOrCancel(id: string, args: {
  callerPhone?: string; serviceDate?: string; serviceTime?: string; status?: string
}, platform?: string): Promise<HandlerResult> {
  const { callerPhone, serviceDate, serviceTime, status } = args

  if (!callerPhone) return { status: 400, body: { error: 'callerPhone is required' } }
  if (!serviceDate && !serviceTime && !status) {
    return { status: 400, body: { error: 'Provide serviceDate/serviceTime to reschedule, or status to cancel' } }
  }
  if (status && status !== 'cancelled') {
    return { status: 400, body: { error: 'status can only be set to cancelled' } }
  }

  const found = await findServiceForCaller(id, callerPhone)
  if ('error' in found) return { status: found.status, body: { error: found.error } }
  const { service } = found

  let summary: string
  if (serviceDate || serviceTime) {
    const newDate = serviceDate || service.serviceDate.toISOString().slice(0, 10)
    const newTime = serviceTime || service.serviceTime
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
      return { status: 400, body: { error: 'serviceDate must be YYYY-MM-DD' } }
    }
    if (!isWorkingDay(newDate)) {
      return { status: 400, body: { error: 'We are closed that day. We work Monday through Friday.' } }
    }
    if (!HOURLY_SLOTS.includes(newTime)) {
      return { status: 400, body: { error: `serviceTime must be one of: ${HOURLY_SLOTS.join(', ')}` } }
    }
    const conflict = await prisma.service.findFirst({
      where: { id: { not: id }, serviceDate: new Date(`${newDate}T00:00:00.000Z`), serviceTime: newTime, status: { not: 'cancelled' } },
      select: { id: true },
    })
    if (conflict) return { status: 409, body: { error: 'Time slot already booked' } }
    summary = `We received a call from ${service.client.name}, an existing customer. Requesting to ` +
      `reschedule the ${service.type} (currently ${prettyDate(service.serviceDate.toISOString().slice(0, 10))} at ${prettyTime(service.serviceTime)}) ` +
      `to ${prettyDate(newDate)} at ${prettyTime(newTime)}. All details are recorded in this request.`
  } else {
    summary = `We received a call from ${service.client.name}, an existing customer. Requesting to ` +
      `cancel the ${service.type} currently scheduled for ${prettyDate(service.serviceDate.toISOString().slice(0, 10))} at ${prettyTime(service.serviceTime)}. ` +
      `All details are recorded in this request.`
  }

  const request = await prisma.aiRequest.create({
    data: {
      platform: platform || null,
      type: 'reschedule_or_cancel_service',
      callerName: service.client.name,
      callerPhone,
      callerEmail: service.client.email,
      clientId: service.clientId,
      summary,
      payload: { serviceId: id, callerPhone, serviceDate, serviceTime, status } as any,
    },
  })
  await notifyAdmin(request)

  return { status: 200, body: { submitted: true, requestId: request.id } }
}

export async function requestSqftEstimate(args: {
  name?: string; phone?: string; email?: string; address?: string; sqft?: number; type?: string; notes?: string; clientId?: string
}, platform?: string): Promise<HandlerResult> {
  const { name, phone, email, address, sqft, type, notes, clientId } = args
  if (!name || !email || !address || !sqft || !type) {
    return { status: 400, body: { error: 'name, email, address, sqft and type are required' } }
  }
  const total = calcSqftEstimate(type, Number(sqft))
  if (total == null) {
    return { status: 400, body: { error: `type must be one of: ${Object.keys(SQFT_RATES).join(', ')}` } }
  }

  const summary = `We received a call from ${name}. Requesting an estimate for a ${type} cleaning, ` +
    `approximately ${sqft} sqft, at ${address}. Estimated price: $${total} (for your reference, never quoted to the caller). ` +
    `All details are recorded in this request.`

  const request = await prisma.aiRequest.create({
    data: {
      platform: platform || null,
      type: 'create_sqft_estimate',
      callerName: name,
      callerPhone: phone || null,
      callerEmail: email,
      clientId: clientId || null,
      summary,
      // NOTE: do not default `notes` to the narrative summary here — Estimate.notes
      // is client-facing (rendered on the PDF emailed to the customer), unlike
      // Service.internalNotes/EstimateVisit.notes which are staff-only.
      payload: { ...args, estimatedPrice: total } as any,
    },
  })
  await notifyAdmin(request)

  return { status: 200, body: { submitted: true, requestId: request.id } }
}

export async function requestEstimateVisit(args: {
  clientId?: string; name?: string; phone?: string; email?: string; address?: string
  city?: string; state?: string; zip?: string
  visitDate?: string; visitTime?: string; notes?: string
}, platform?: string): Promise<HandlerResult> {
  const { clientId, name, phone, email, address, visitDate, visitTime, notes } = args
  if (!name || !visitDate || !visitTime) {
    return { status: 400, body: { error: 'name, visitDate and visitTime are required' } }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) {
    return { status: 400, body: { error: 'visitDate must be YYYY-MM-DD' } }
  }

  const summary = `We received a call from ${name}. Requesting an in-person visit to ` +
    `${address || 'the property'} to provide a quote, on ${prettyDate(visitDate)} at ${prettyTime(visitTime)}. ` +
    `All details are recorded in this request.`

  const request = await prisma.aiRequest.create({
    data: {
      platform: platform || null,
      type: 'schedule_estimate_visit',
      callerName: name,
      callerPhone: phone || null,
      callerEmail: email || null,
      clientId: clientId || null,
      summary,
      payload: { ...args, notes: notes || summary } as any,
    },
  })
  await notifyAdmin(request)

  return { status: 200, body: { submitted: true, requestId: request.id } }
}

// needs_followup's payload uses the canonical ExtractedRequest field names
// (serviceType, address, callerName/Phone/Email) since it's a straight dump
// of whatever the post-call extraction produced — but createService() etc.
// expect their own request*()-style argument names. This bridges the two
// only for the "complete" action below, where staff is manually finishing
// what the AI couldn't.
function mapFollowUpPayload(requestType: string, p: any): any {
  switch (requestType) {
    case 'schedule_service':
      return {
        clientId: p.clientId, clientName: p.callerName, clientPhone: p.callerPhone, clientEmail: p.callerEmail,
        address: p.address, city: p.city, state: p.state, zip: p.zip, unit: p.unit,
        type: p.serviceType, roomSize: p.roomSize, frequency: p.frequency,
        serviceDate: p.serviceDate, serviceTime: p.serviceTime, notes: p.notes,
      }
    case 'create_sqft_estimate':
      return {
        name: p.callerName, phone: p.callerPhone, email: p.callerEmail,
        address: p.address, sqft: p.sqft, type: p.serviceType, notes: p.notes, clientId: p.clientId,
      }
    case 'schedule_estimate_visit':
      return {
        clientId: p.clientId, name: p.callerName, phone: p.callerPhone, email: p.callerEmail,
        address: p.address, visitDate: p.visitDate, visitTime: p.visitTime, notes: p.notes,
      }
    default:
      return null
  }
}

// Working a lead takes several sittings — call, wait, call again. This saves
// the internal notes, the corrected details and the drafted customer message
// without resolving anything, so the request stays pending and nothing typed
// is lost between sittings.
export async function saveAiRequestDraft(id: string, args: {
  adminNotes?: string; customerMessage?: string; editedPayload?: Record<string, any>
}): Promise<HandlerResult> {
  const request = await prisma.aiRequest.findUnique({ where: { id } })
  if (!request) return { status: 404, body: { error: 'Not found' } }
  if (!isOpenStatus(request.status)) return { status: 409, body: { error: 'This request was already resolved' } }

  const updated = await prisma.aiRequest.update({
    where: { id },
    data: {
      adminNotes: args.adminNotes ?? request.adminNotes,
      customerMessage: args.customerMessage ?? request.customerMessage,
      payload: { ...(request.payload as any), ...(args.editedPayload || {}) },
    },
  })
  return { status: 200, body: updated }
}

const REQUEST_INCLUDE = { client: { select: { id: true, name: true } }, resolvedBy: { select: { id: true, name: true } } } as const

/**
 * Someone reached the customer from the app (call, text, email). A pending
 * request moves to in_progress so it stops showing as untouched; any other
 * status is left alone. The last contact is logged in the payload.
 */
export async function markAiRequestContacted(id: string, via: string): Promise<HandlerResult> {
  const request = await prisma.aiRequest.findUnique({ where: { id } })
  if (!request) return { status: 404, body: { error: 'Not found' } }

  const updated = await prisma.aiRequest.update({
    where: { id },
    data: {
      ...(request.status === 'pending' && { status: 'in_progress' }),
      payload: { ...(request.payload as any), lastContactAt: new Date().toISOString(), lastContactVia: via },
    },
    include: REQUEST_INCLUDE,
  })
  return { status: 200, body: updated }
}

/**
 * Change the status by hand, without running anything: no record is created
 * and no email goes out. Completing or cancelling by hand, and reopening, is
 * only allowed where that can never book something twice (quote requests and
 * follow-ups; a cancelled request of any type can be reopened since nothing
 * ran). Optionally links an estimate visit booked from the request.
 */
export async function setAiRequestStatus(id: string, args: {
  status?: string; resultEstimateVisitId?: string
}, userId: string): Promise<HandlerResult> {
  const next = args.status
  if (!next || !(AI_REQUEST_STATUSES as readonly string[]).includes(next)) {
    return { status: 400, body: { error: `status must be one of: ${AI_REQUEST_STATUSES.join(', ')}` } }
  }
  const request = await prisma.aiRequest.findUnique({ where: { id } })
  if (!request) return { status: 404, body: { error: 'Not found' } }

  const free = NOTHING_TO_EXECUTE.has(request.type)
  const closing = !isOpenStatus(next)
  const reopening = !isOpenStatus(request.status) && isOpenStatus(next)

  if (closing && !free) {
    return { status: 400, body: { error: 'Use Complete or Cancel for this request: completing it books the job.' } }
  }
  if (reopening && !free && request.status !== 'rejected') {
    return { status: 409, body: { error: 'This request already booked its job and cannot be reopened.' } }
  }
  if (reopening && request.type === 'needs_followup' && (request.resultServiceId || request.resultEstimateId || request.resultEstimateVisitId)) {
    return { status: 409, body: { error: 'This follow-up already created a record and cannot be reopened.' } }
  }

  const updated = await prisma.aiRequest.update({
    where: { id },
    data: {
      status: next,
      ...(closing  && { resolvedAt: new Date(), resolvedById: userId }),
      ...(isOpenStatus(next) && { resolvedAt: null, resolvedById: null }),
      ...(args.resultEstimateVisitId && { resultEstimateVisitId: args.resultEstimateVisitId }),
    },
    include: REQUEST_INCLUDE,
  })
  return { status: 200, body: updated }
}

export async function resolveAiRequest(id: string, args: {
  action?: string; adminNotes?: string; customerMessage?: string; notifyCustomer?: boolean
  editedPayload?: Record<string, any>
  // Set when staff created the record by hand instead of letting the request
  // execute itself — the mobile "Create service" flow builds the Service in
  // the normal new-service form (it can create the Client on the way), then
  // resolves the request with the id it got back so the two stay linked.
  resultServiceId?: string
}, resolvedById: string): Promise<HandlerResult> {
  const { action, adminNotes, customerMessage, notifyCustomer, editedPayload } = args
  if (action !== 'approve' && action !== 'reject' && action !== 'complete') {
    return { status: 400, body: { error: 'action must be approve, reject, or complete' } }
  }

  const request = await prisma.aiRequest.findUnique({ where: { id } })
  if (!request) return { status: 404, body: { error: 'Not found' } }
  if (!isOpenStatus(request.status)) return { status: 409, body: { error: 'This request was already resolved' } }
  if (action === 'complete' && request.type !== 'needs_followup') {
    return { status: 400, body: { error: 'complete is only valid for needs_followup requests' } }
  }

  let resultServiceId: string | null = args.resultServiceId || null
  let resultEstimateId: string | null = null
  let resultEstimateVisitId: string | null = null

  // Staff can tweak fields (date, time, address, type...) in the approval
  // modal before approving — whatever they end up with is what actually
  // gets booked, and it's what we persist back onto the request for the
  // record.
  const payload = { ...(request.payload as any), ...(editedPayload || {}) }

  if (action === 'approve') {
    let result: HandlerResult
    switch (request.type) {
      case 'schedule_service':
        result = await createService(payload)
        if (result.status >= 400) return result
        resultServiceId = result.body.id
        break
      case 'reschedule_or_cancel_service':
        result = await rescheduleOrCancelService(payload.serviceId, payload)
        if (result.status >= 400) return result
        resultServiceId = payload.serviceId
        break
      case 'create_sqft_estimate':
        result = await createSqftEstimate(payload)
        if (result.status >= 400) return result
        resultEstimateId = result.body.estimateId
        break
      case 'schedule_estimate_visit':
        result = await scheduleEstimateVisit(payload)
        if (result.status >= 400) return result
        resultEstimateVisitId = result.body.visitId
        break
      case 'needs_followup':
        // Informational record only by default — nothing was ever confirmed
        // enough to create automatically. Use action "complete" instead once
        // staff has filled in whatever was missing.
        break
      case 'quote_request':
        // Informational — nothing to book, just marks the lead as reviewed.
        break
      default:
        return { status: 400, body: { error: `Unknown request type: ${request.type}` } }
    }
  }

  if (action === 'complete') {
    const mapped = mapFollowUpPayload(payload.requestType, payload)
    if (!mapped) return { status: 400, body: { error: `Cannot complete a needs_followup with requestType "${payload.requestType}"` } }

    let result: HandlerResult
    switch (payload.requestType) {
      case 'schedule_service':
        result = await createService(mapped)
        if (result.status >= 400) return result
        resultServiceId = result.body.id
        break
      case 'create_sqft_estimate':
        result = await createSqftEstimate(mapped)
        if (result.status >= 400) return result
        resultEstimateId = result.body.estimateId
        break
      case 'schedule_estimate_visit':
        result = await scheduleEstimateVisit(mapped)
        if (result.status >= 400) return result
        resultEstimateVisitId = result.body.visitId
        break
    }
  }

  const updated = await prisma.aiRequest.update({
    where: { id },
    data: {
      status: action === 'reject' ? 'rejected' : 'approved',
      adminNotes: adminNotes || null,
      customerMessage: customerMessage || null,
      payload,
      resolvedAt: new Date(),
      resolvedById,
      resultServiceId, resultEstimateId, resultEstimateVisitId,
    },
  })

  // create_sqft_estimate already emails the customer its own PDF — skip the
  // generic note for that type to avoid sending two emails (also true when
  // "completing" a needs_followup into one).
  const isSqftEstimate = request.type === 'create_sqft_estimate' || (action === 'complete' && payload.requestType === 'create_sqft_estimate')
  if (notifyCustomer && request.callerEmail && !isSqftEstimate && customerMessage) {
    try {
      await sendPlainEmail(
        request.callerEmail,
        action === 'approve' ? 'Your request has been confirmed — Joyful Cleaning Services Corp.' : 'About your request — Joyful Cleaning Services Corp.',
        `<p>${customerMessage.replace(/\n/g, '<br/>')}</p>`
      )
    } catch (err) {
      console.error('Error sending customer notification email:', err)
    }
  }

  return { status: 200, body: updated }
}

// Lets the agent answer "did my request go through" on a later call — looks
// up the caller's most recent AiRequest by phone (not a Client lookup, since
// a pending/rejected request never created a real Client/Service at all).
export async function checkRequestStatus(phone: string | null): Promise<HandlerResult> {
  if (!phone) return { status: 400, body: { error: 'phone is required' } }
  const target = normalizePhone(phone)
  if (target.length < 7) return { status: 200, body: { found: false } }

  const candidates = await prisma.aiRequest.findMany({
    where: { callerPhone: { not: null } },
    orderBy: { createdAt: 'desc' },
  })
  const latest = candidates.find(r => r.callerPhone && normalizePhone(r.callerPhone) === target)
  if (!latest) return { status: 200, body: { found: false } }

  return {
    status: 200,
    body: {
      found: true,
      status: latest.status,
      type: latest.type,
      summary: latest.summary,
      submittedOn: latest.createdAt.toISOString().slice(0, 10),
    },
  }
}
