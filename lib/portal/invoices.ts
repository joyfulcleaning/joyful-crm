import { prisma } from '@/lib/prisma'
import type { PortalPrincipal } from './session'
import { portalClientIds } from './auth'
import { daysBetween, dateToYmd, todayYmd, ymdToDate } from './dates'

// ─── Overdue invoices for the portal Home card ────────────────────────────────
// Same rule as the CRM (lib/invoice-overdue.ts): an invoice is overdue the day
// after its due date. The CRM flips `sent` → `overdue` daily; until it has, a
// `sent` invoice already past due counts too. Amount = what is still owed
// (balanceDue), as the CRM's own outstanding totals use.

export type OverdueInvoice = {
  id: string
  invoiceNumber: string
  propertyName: string
  amount: number
  dueDate: string
  daysLate: number
}

export async function loadOverdueInvoices(user: PortalPrincipal, now = new Date()): Promise<OverdueInvoice[]> {
  const ids = portalClientIds(user)
  if (ids.length === 0) return []
  const today = todayYmd(now)
  const rows = await prisma.invoice.findMany({
    where: {
      clientId: { in: ids },
      OR: [
        { status: 'overdue' },
        { status: 'sent', dueDate: { lt: ymdToDate(today), not: null } },
      ],
    },
    select: { id: true, invoiceNumber: true, balanceDue: true, dueDate: true, client: { select: { name: true } } },
    orderBy: { dueDate: 'asc' },
  })
  return rows
    .map(r => {
      const due = r.dueDate ? dateToYmd(r.dueDate) : today
      return {
        id: r.id,
        invoiceNumber: r.invoiceNumber,
        propertyName: r.client.name,
        amount: Number(r.balanceDue),
        dueDate: due,
        daysLate: Math.max(0, daysBetween(due, today)),
      }
    })
    .filter(r => r.amount > 0)
}

export function money(n: number): string {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}
