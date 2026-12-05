export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { getVisibleServiceDates, stripPriceFields } from '@/lib/serviceVisibility'
import { logAudit } from '@/lib/audit'
import { notifyEvent } from '@/lib/notify-admin'
import { withDefaultStaff } from '@/lib/default-staff'

export async function GET(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { searchParams } = new URL(request.url)
    const from = searchParams.get('from')
    const to   = searchParams.get('to')
    const cal  = searchParams.get('cal') === '1'

    const dateFilter = from && to ? {
      serviceDate: {
        gte: new Date(from + 'T00:00:00.000Z'),
        lte: new Date(to   + 'T23:59:59.999Z'),
      }
    } : {}

    let where: any = dateFilter
    if (authUser.role === 'user') {
      const visibility = await getVisibleServiceDates(authUser.id)
      where = {
        ...(visibility.unrestricted ? {} : { serviceDate: { in: visibility.dates.map(d => new Date(d)) } }),
        staff: { some: { userId: authUser.id } },
      }
    }

    const services = await prisma.service.findMany({
      where,
      include: {
        client: {
          select: { id: true, name: true }
        },
        staff: {
          include: {
            user: {
              select: { name: true }
            }
          }
        },
        ...(!cal ? {
          invoiceItems: {
            select: {
              invoice: { select: { id: true, invoiceNumber: true } }
            },
            take: 1,
          },
        } : {}),
        _count: {
          select: { duplicates: true }
        },
      },
      orderBy: [
        { serviceDate: 'desc' },
        { serviceTime: 'asc' },
      ]
    })

    const result = authUser.role === 'user' ? services.map(stripPriceFields) : services
    return NextResponse.json(result)
  } catch (error) {
    console.error('GET /api/services:', error)
    return NextResponse.json({ error: 'Failed to load services' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { ids } = await request.json()
    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: 'No IDs provided' }, { status: 400 })
    }

    const { count } = await prisma.service.deleteMany({ where: { id: { in: ids } } })

    logAudit(authUser, 'delete', 'service', null, { bulk: true, count, ids })

    return NextResponse.json({ deleted: count })
  } catch (error) {
    console.error('Error bulk deleting services:', error)
    return NextResponse.json({ error: 'Failed to delete services' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAuthUser(request)
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await request.json()

    const service = await prisma.service.create({
      data: {
        client: {
          connect: { id: body.clientId }
        },
        createdBy: {
          connect: { id: user.id }
        },
        serviceDate: new Date(body.serviceDate),
        serviceTime: body.serviceTime,
        type: body.type,
        status: body.status || 'pending',
        address: body.address,
        unit: body.unit || null,
        numericKey: body.numericKey || null,
        roomSize: body.roomSize || null,
        frequency: body.frequency || null,
        parentService: body.parentServiceId ? { connect: { id: body.parentServiceId } } : undefined,
        basePrice: parseFloat(body.basePrice),
        additionalFee: parseFloat(body.additionalFee) || 0,
        total: parseFloat(body.total),
        paymentMethod: body.paymentMethod,
        internalNotes: body.notes,
        sendReminder:  !!body.sendReminder,
      }
    })

    // Staff-facing notes typed on the create form open the conversation
    // thread rather than filling the retired `staffNotes` column, so the crew
    // sees them as the first message and can reply.
    const openingNote = typeof body.staffNotes === 'string' ? body.staffNotes.trim() : ''
    if (openingNote) {
      await prisma.serviceNote.create({
        data: { serviceId: service.id, authorId: user.id, body: openingNote },
      })
    }

    const staffIds = await withDefaultStaff(Array.isArray(body.staffIds) ? body.staffIds : [])
    if (staffIds.length > 0) {
      await prisma.serviceStaff.createMany({
        data: staffIds.map((userId: string) => ({
          serviceId: service.id,
          userId,
        }))
      })
    }

    logAudit(user, 'create', 'service', service.id, {
      serviceNumber: service.serviceNumber,
      type: service.type,
      serviceDate: service.serviceDate,
      total: service.total,
    })

    // Notify only for the series root — recurring series create one child per
    // occurrence through this same endpoint and would otherwise fire dozens
    // of notifications for a single scheduling action.
    if (!body.parentServiceId) {
      prisma.client.findUnique({ where: { id: body.clientId }, select: { name: true } })
        .then(client => notifyEvent('newSvc', {
          pushTitle: 'New service scheduled',
          pushBody:  `#${service.serviceNumber} — ${[service.unit, client?.name].filter(Boolean).join(' · ')} on ${new Date(service.serviceDate).toISOString().slice(0, 10)}`,
          pushData:  { type: 'newService', serviceId: service.id },
          emailSubject: `New service scheduled — #${service.serviceNumber}`,
          emailHtml: `
            <p>A new service was scheduled.</p>
            <ul>
              <li><strong>Service:</strong> #${service.serviceNumber} (${service.type})</li>
              <li><strong>Client:</strong> ${client?.name ?? '—'}</li>
              <li><strong>Unit:</strong> ${service.unit ?? '—'}</li>
              <li><strong>Date:</strong> ${new Date(service.serviceDate).toISOString().slice(0, 10)}</li>
              <li><strong>Created by:</strong> ${user.name}</li>
            </ul>
          `,
        }))
        .catch(err => console.error('Error notifying new service:', err))
    }

    return NextResponse.json(service)
  } catch (error) {
    console.error('Error creating service:', error)
    return NextResponse.json({ error: 'Failed to create service' }, { status: 500 })
  }
}