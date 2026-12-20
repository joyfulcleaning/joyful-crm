export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { PRIVATE_CUSTOMER_NAME } from '@/lib/pricing'

// Everything the service detail view needs to invoice one Private Customer
// service on the spot: whether it is already invoiced, the client's billing
// defaults and the next JOYFUL number. The invoice itself is still created by
// POST /api/invoices, the same route the Finances batch uses, so the rules
// (completed only, never twice) stay in one place.
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { id } = await context.params
    const service = await prisma.service.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        client: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            paymentTermsDays: true,
            defaultTaxRate: true,
            defaultPaymentMethod: true,
            management: { select: { name: true } },
          },
        },
        invoiceItems: {
          select: { invoice: { select: { id: true, invoiceNumber: true, status: true } } },
          take: 1,
        },
      },
    })
    if (!service) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    // Same numbering as Finances (applyAutoInvoiceNum): highest JOYFUL### + 1,
    // never below JOYFUL103.
    const numbers = await prisma.invoice.findMany({
      where: { invoiceNumber: { startsWith: 'JOYFUL', mode: 'insensitive' } },
      select: { invoiceNumber: true },
    })
    let max = 102
    for (const { invoiceNumber } of numbers) {
      const m = invoiceNumber?.match(/^JOYFUL(\d+)$/i)
      if (m) max = Math.max(max, parseInt(m[1], 10))
    }

    const cardFee = await prisma.setting.findUnique({ where: { key: 'inv.cardFeeRate' } })
    const { client } = service

    return NextResponse.json({
      invoice: service.invoiceItems[0]?.invoice ?? null,
      isPrivateCustomer: client?.management?.name === PRIVATE_CUSTOMER_NAME,
      client: client && {
        id: client.id,
        name: client.name,
        email: client.email,
        phone: client.phone,
        paymentTermsDays: client.paymentTermsDays,
        defaultTaxRate: client.defaultTaxRate != null ? Number(client.defaultTaxRate) : null,
        defaultPaymentMethod: client.defaultPaymentMethod,
      },
      nextInvoiceNumber: `JOYFUL${max + 1}`,
      cardFeeRate: cardFee?.value ? Number(cardFee.value) || 3 : 3,
    })
  } catch (error) {
    console.error('GET /api/services/[id]/invoice:', error)
    return NextResponse.json({ error: 'Failed to load invoice info' }, { status: 500 })
  }
}
