import { prisma } from '@/lib/prisma'
import type { InvoiceData, InvoiceItemData } from '@/lib/invoice-pdf'

// Everything the invoice PDF needs, read from the database. Shared by the
// staff PDF route and the Client Portal one so both print the same document.
export async function loadInvoicePdfData(id: string): Promise<{ clientId: string; status: string; invoiceNumber: string; data: InvoiceData } | null> {
  const inv = await prisma.invoice.findUnique({
    where: { id },
    include: {
      client: { select: { name: true, email: true, phone: true, address: true, city: true, state: true, zip: true, propertyCode: true } },
      items: {
        include: {
          service: { select: { serviceDate: true, serviceNumber: true, type: true, unit: true, roomSize: true } },
        },
      },
    },
  })
  if (!inv) return null

  const items: InvoiceItemData[] = (inv.items ?? []).map(item => ({
    description:      item.description ?? '',
    quantity:         item.quantity ?? 1,
    unitPrice:        Number(item.unitPrice),
    total:            Number(item.total),
    serviceDate:      item.service?.serviceDate ? new Date(item.service.serviceDate).toISOString() : null,
    serviceNumber:    item.service?.serviceNumber != null ? String(item.service.serviceNumber) : null,
    serviceType:      item.service?.type         ?? null,
    serviceUnit:      item.service?.unit         ?? null,
    serviceRoomSize:  item.service?.roomSize     ?? null,
  }))

  const data: InvoiceData = {
    invoiceNumber:       inv.invoiceNumber,
    issuedAt:            inv.issuedAt ? new Date(inv.issuedAt).toISOString() : '',
    dueDate:             inv.dueDate  ? new Date(inv.dueDate).toISOString()  : null,
    periodFrom:          inv.periodFrom ? new Date(inv.periodFrom).toISOString() : null,
    periodTo:            inv.periodTo   ? new Date(inv.periodTo).toISOString()   : null,
    status:              inv.status,
    paidAt:              inv.paidAt ? new Date(inv.paidAt).toISOString() : null,
    clientName:          inv.client?.name         ?? '',
    clientEmail:         inv.client?.email        ?? null,
    clientPhone:         inv.client?.phone        ?? null,
    clientAddress:       inv.client?.address      ?? null,
    clientCity:          inv.client?.city         ?? null,
    clientState:         inv.client?.state        ?? null,
    clientZip:           inv.client?.zip          ?? null,
    clientPropertyCode:  inv.client?.propertyCode ?? null,
    notes:               inv.notes ?? null,
    taxRate:             Number(inv.taxRate),
    subtotal:            Number(inv.subtotal),
    taxAmount:           Number(inv.taxAmount),
    additionalFees:      Number(inv.additionalFees),
    cardFeeRate:         Number(inv.cardFeeRate),
    cardFeeAmount:       Number(inv.cardFeeAmount),
    tipAmount:           Number(inv.tipAmount),
    total:               Number(inv.total),
    items,
    paymentLinkStripe:   inv.paymentLinkStripe  ?? null,
    paymentLinkSquare:   inv.paymentLinkSquare  ?? null,
    paymentLinkVisible:  inv.paymentLinkVisible ?? true,
  }
  return { clientId: inv.clientId, status: inv.status, invoiceNumber: inv.invoiceNumber, data }
}
