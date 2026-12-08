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

// ─── Invoices list (drafts are never shown) ───────────────────────────────────

export type PortalInvoice = {
  id: string
  invoiceNumber: string
  propertyId: string
  propertyName: string
  periodFrom: string
  periodTo: string
  issued: string
  dueDate: string | null
  total: number
  balanceDue: number
  services: number
  status: 'open' | 'overdue' | 'paid'
  daysLate: number
}

export const VISIBLE_INVOICE_STATUSES = ['sent', 'overdue', 'paid'] as const

export function invoiceState(status: string, dueYmd: string | null, today: string): 'open' | 'overdue' | 'paid' {
  if (status === 'paid') return 'paid'
  if (status === 'overdue' || (status === 'sent' && dueYmd !== null && dueYmd < today)) return 'overdue'
  return 'open'
}

export async function loadPortalInvoices(user: PortalPrincipal, now = new Date()): Promise<PortalInvoice[]> {
  const ids = portalClientIds(user)
  if (ids.length === 0) return []
  const today = todayYmd(now)
  const rows = await prisma.invoice.findMany({
    where: { clientId: { in: ids }, status: { in: [...VISIBLE_INVOICE_STATUSES] } },
    select: {
      id: true, invoiceNumber: true, clientId: true, periodFrom: true, periodTo: true, issuedAt: true, dueDate: true,
      total: true, balanceDue: true, status: true, client: { select: { name: true } }, _count: { select: { items: true } },
    },
    orderBy: { issuedAt: 'desc' },
    take: 500,
  })
  return rows.map(r => {
    const due = r.dueDate ? dateToYmd(r.dueDate) : null
    const status = invoiceState(r.status, due, today)
    return {
      id: r.id,
      invoiceNumber: r.invoiceNumber,
      propertyId: r.clientId,
      propertyName: r.client.name,
      periodFrom: dateToYmd(r.periodFrom),
      periodTo: dateToYmd(r.periodTo),
      issued: todayYmd(r.issuedAt),
      dueDate: due,
      total: Number(r.total),
      balanceDue: Number(r.balanceDue),
      services: r._count.items,
      status,
      daysLate: status === 'overdue' && due ? Math.max(0, daysBetween(due, today)) : 0,
    }
  })
}

// Whether this user may download this invoice: one of their properties, and
// not a draft.
export function canSeeInvoice(user: PortalPrincipal, invoice: { clientId: string; status: string }): boolean {
  return portalClientIds(user).includes(invoice.clientId) && (VISIBLE_INVOICE_STATUSES as readonly string[]).includes(invoice.status)
}
