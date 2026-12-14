export const dynamic = 'force-dynamic'
import { NextResponse, after } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { assertUserCanAccess, stripPriceFields } from '@/lib/serviceVisibility'
import { logAudit } from '@/lib/audit'
import { notifyEvent } from '@/lib/notify-admin'
import { emailPortalCompleted } from '@/lib/portal/completed-email'

// Fires the "Service completed" notification when a PATCH transitions the
// service into completed (from any other status). Fire-and-forget.
function notifyCompleted(service: { serviceNumber: number | null; unit: string | null; roomSize: string | null }, clientName: string, byName: string) {
  const label = [service.unit ?? service.roomSize, clientName].filter(Boolean).join(' · ')
  notifyEvent('completed', {
    pushTitle: 'Service completed',
    pushBody:  `#${service.serviceNumber} — ${label}, completed by ${byName}`,
    pushData:  { type: 'serviceCompleted' },
    emailSubject: `Service completed — #${service.serviceNumber}`,
    emailHtml: `
      <p>A service was just marked as completed.</p>
      <ul>
        <li><strong>Service:</strong> #${service.serviceNumber}</li>
        <li><strong>Client / Unit:</strong> ${label || '—'}</li>
        <li><strong>Completed by:</strong> ${byName}</li>
      </ul>
    `,
  }).catch(err => console.error('Error notifying service completed:', err))
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { id } = await context.params

    if (authUser.role === 'user' && !(await assertUserCanAccess(id, authUser.id))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const service = await prisma.service.findUnique({
      where: { id },
      include: {
        // The email is what the day-before reminder would go to — the office
        // detail view needs it to say whether the client can be reminded at
        // all. Cleaners never see a customer's email (stripped below).
        client: { select: { name: true, email: true } },
        staff: { include: { user: { select: { name: true } } } },
        photos: { orderBy: { uploadedAt: 'asc' } },
        _count: { select: { duplicates: true } },
      }
    })
    if (!service) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (authUser.role === 'user') {
      const { client, ...rest } = stripPriceFields(service)
      return NextResponse.json({ ...rest, client: { name: client?.name } })
    }
    return NextResponse.json(service)
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch service' }, { status: 500 })
  }
}

// completionNotes is the office's note to the client (shown in the Client
// Portal), so staff can't write it — admins only.
const USER_EDITABLE_FIELDS = ['status', 'staffNotes'] as const

/**
 * Bridges mobile builds that predate the note thread. They still PATCH the
 * retired `staffNotes` string, so mirror each change into the conversation as
 * a real message — otherwise those notes would vanish into a column nothing
 * reads. The column keeps being written so the old app stays self-consistent
 * until the OTA lands; it can be dropped once no old builds remain.
 *
 * Only writes when the text actually changed, so the old app re-sending the
 * same value on every save doesn't pile up duplicates.
 */
async function mirrorLegacyStaffNote(serviceId: string, authorId: string, incoming: unknown) {
  const text = typeof incoming === 'string' ? incoming.trim() : ''
  if (!text) return
  const current = await prisma.service.findUnique({ where: { id: serviceId }, select: { staffNotes: true } })
  if ((current?.staffNotes ?? '').trim() === text) return
  await prisma.serviceNote.create({ data: { serviceId, authorId, body: text.slice(0, 2000) } })
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { id } = await context.params
    const rawBody = await request.json()

    if (authUser.role === 'user') {
      if (!(await assertUserCanAccess(id, authUser.id))) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
      const allowed: Record<string, unknown> = {}
      for (const field of USER_EDITABLE_FIELDS) {
        if (rawBody[field] !== undefined) allowed[field] = rawBody[field]
      }
      const before = allowed.status === 'completed'
        ? await prisma.service.findUnique({ where: { id }, select: { status: true } })
        : null
      await mirrorLegacyStaffNote(id, authUser.id, allowed.staffNotes)
      const service = await prisma.service.update({
        where: { id },
        data: allowed,
        include: { client: { select: { name: true } } },
      })
      logAudit(authUser, 'update', 'service', id, { serviceNumber: service.serviceNumber, changes: allowed })
      if (allowed.status === 'completed' && before?.status !== 'completed') {
        notifyCompleted(service, service.client?.name ?? '', authUser.name)
        after(() => emailPortalCompleted(id))
      }
      const { client: _client, ...serviceOnly } = service
      return NextResponse.json(stripPriceFields(serviceOnly))
    }

    const body = rawBody

    const data: Record<string, unknown> = {}
    if (body.serviceDate   !== undefined) data.serviceDate   = new Date(body.serviceDate)
    if (body.serviceTime   !== undefined) data.serviceTime   = body.serviceTime
    if (body.type          !== undefined) data.type          = body.type
    if (body.status        !== undefined) data.status        = body.status
    if (body.address       !== undefined) data.address       = body.address
    if (body.unit          !== undefined) data.unit          = body.unit
    if (body.numericKey    !== undefined) data.numericKey    = body.numericKey
    if (body.roomSize      !== undefined) data.roomSize      = body.roomSize
    if (body.frequency     !== undefined) data.frequency     = body.frequency
    if (body.basePrice     !== undefined) data.basePrice     = parseFloat(body.basePrice)
    if (body.additionalFee !== undefined) data.additionalFee = parseFloat(body.additionalFee) || 0
    if (body.total         !== undefined) data.total         = parseFloat(body.total)
    if (body.paymentMethod !== undefined) data.paymentMethod = body.paymentMethod || null
    if (body.internalNotes !== undefined) data.internalNotes = body.internalNotes
    if (body.staffNotes    !== undefined) data.staffNotes    = body.staffNotes
    if (body.completionNotes !== undefined) data.completionNotes = typeof body.completionNotes === 'string' && body.completionNotes.trim() ? body.completionNotes.trim().slice(0, 2000) : null
    if (body.clientId)                    data.client        = { connect: { id: body.clientId } }
    // Re-arming the reminder clears the sent stamp, so moving a service to a
    // new date can send a fresh reminder for it.
    if (body.sendReminder  !== undefined) {
      data.sendReminder = !!body.sendReminder
      if (body.sendReminder) data.reminderSentAt = null
    }

    // A service that moved to another day has already been reminded for the
    // wrong date — drop the stamp so the cron sends a fresh one for the new
    // one. Only on an actual change, so routine edits don't re-arm it.
    if (data.serviceDate !== undefined && data.reminderSentAt === undefined) {
      const current = await prisma.service.findUnique({ where: { id }, select: { serviceDate: true } })
      if (current && current.serviceDate.getTime() !== (data.serviceDate as Date).getTime()) {
        data.reminderSentAt = null
      }
    }

    const before = data.status === 'completed'
      ? await prisma.service.findUnique({ where: { id }, select: { status: true } })
      : null
    await mirrorLegacyStaffNote(id, authUser.id, body.staffNotes)
    const service = await prisma.service.update({
      where: { id },
      data,
      include: { client: { select: { name: true } } },
    })

    logAudit(authUser, 'update', 'service', id, { serviceNumber: service.serviceNumber, changes: data })

    if (data.status === 'completed' && before?.status !== 'completed') {
      notifyCompleted(service, service.client?.name ?? '', authUser.name)
      // The property's portal users, where Joyful turned it on.
      after(() => emailPortalCompleted(id))
    }

    if (body.staffIds) {
      await prisma.serviceStaff.deleteMany({ where: { serviceId: id } })
      if (body.staffIds.length > 0) {
        await prisma.serviceStaff.createMany({
          data: body.staffIds.map((userId: string) => ({ serviceId: id, userId }))
        })
      }
    }

    // ── Apply to future series members ────────────────────────────
    if (body.applyToSeries) {
      const today = new Date(); today.setHours(0, 0, 0, 0)

      // Find root: if this is a child, parent is root; if root itself, use its own id
      const self = await prisma.service.findUnique({ where: { id }, select: { parentServiceId: true } })
      const rootId = self?.parentServiceId ?? id

      const futureSiblings = await prisma.service.findMany({
        where: {
          OR: [{ id: rootId }, { parentServiceId: rootId }],
          serviceDate: { gte: today },
          id: { not: id },
          status: { notIn: ['completed', 'cancelled'] },
        },
        select: { id: true },
      })

      const siblingIds = futureSiblings.map(s => s.id)

      if (siblingIds.length > 0) {
        // Build propagation payload (no date / status / client changes)
        const bulkData: Record<string, unknown> = {}
        if (body.type          !== undefined) bulkData.type          = body.type
        if (body.serviceTime   !== undefined) bulkData.serviceTime   = body.serviceTime
        if (body.address       !== undefined) bulkData.address       = body.address
        if (body.unit          !== undefined) bulkData.unit          = body.unit
        if (body.numericKey    !== undefined) bulkData.numericKey    = body.numericKey
        if (body.roomSize      !== undefined) bulkData.roomSize      = body.roomSize
        if (body.frequency     !== undefined) bulkData.frequency     = body.frequency
        if (body.basePrice     !== undefined) bulkData.basePrice     = parseFloat(body.basePrice)
        if (body.additionalFee !== undefined) bulkData.additionalFee = parseFloat(body.additionalFee) || 0
        if (body.total         !== undefined) bulkData.total         = parseFloat(body.total)
        if (body.paymentMethod !== undefined) bulkData.paymentMethod = body.paymentMethod || null
        if (body.internalNotes !== undefined) bulkData.internalNotes = body.internalNotes
        if (body.staffNotes    !== undefined) bulkData.staffNotes    = body.staffNotes

        if (Object.keys(bulkData).length > 0) {
          await prisma.service.updateMany({ where: { id: { in: siblingIds } }, data: bulkData })
        }

        if (body.staffIds) {
          for (const sibId of siblingIds) {
            await prisma.serviceStaff.deleteMany({ where: { serviceId: sibId } })
            if (body.staffIds.length > 0) {
              await prisma.serviceStaff.createMany({
                data: body.staffIds.map((userId: string) => ({ serviceId: sibId, userId }))
              })
            }
          }
        }
      }
    }

    return NextResponse.json({ ...service, updatedSiblings: body.applyToSeries ?? false })
  } catch (error) {
    console.error('Error updating service:', error)
    return NextResponse.json({ error: 'Failed to update service' }, { status: 500 })
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { id } = await context.params

    const service = await prisma.service.findUnique({
      where: { id },
      include: {
        invoiceItems: {
          include: {
            invoice: { select: { id: true, invoiceNumber: true, status: true } }
          }
        }
      }
    })

    if (!service) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    // Bloquea si está en un invoice que no sea draft
    const activeInvoices = service.invoiceItems
      .filter(item => item.invoice && item.invoice.status !== 'draft')
      .map(item => item.invoice?.invoiceNumber)

    if (activeInvoices.length > 0) {
      return NextResponse.json({
        error: `This service is part of invoice(s): ${activeInvoices.join(', ')}. Delete the invoice first.`
      }, { status: 400 })
    }

    await prisma.service.delete({ where: { id } })

    logAudit(authUser, 'delete', 'service', id, {
      serviceNumber: service.serviceNumber,
      type: service.type,
      serviceDate: service.serviceDate,
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting service:', error)
    return NextResponse.json({ error: 'Failed to delete service' }, { status: 500 })
  }
}