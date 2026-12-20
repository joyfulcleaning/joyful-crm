import { prisma } from '@/lib/prisma'

// Payroll already recorded for these people whose period touches from–to
// (YYYY-MM-DD, both ends included). Used to show who is already paid when
// calculating, and to refuse a second payment for the same days.
export async function overlappingPayroll(userIds: string[], from: string, to: string) {
  if (userIds.length === 0) return []
  const rows = await prisma.payrollRecord.findMany({
    where: {
      userId:     { in: userIds },
      periodFrom: { lte: new Date(`${to}T00:00:00.000Z`) },
      periodTo:   { gte: new Date(`${from}T00:00:00.000Z`) },
    },
    select: { id: true, userId: true, payrollNumber: true, periodFrom: true, periodTo: true, payDate: true, netPay: true },
    orderBy: { periodFrom: 'asc' },
  })
  return rows.map(r => ({
    id:            r.id,
    userId:        r.userId,
    payrollNumber: r.payrollNumber,
    periodFrom:    r.periodFrom.toISOString().slice(0, 10),
    periodTo:      r.periodTo.toISOString().slice(0, 10),
    payDate:       r.payDate ? r.payDate.toISOString().slice(0, 10) : null,
    netPay:        Number(r.netPay),
  }))
}

export type PaidRecord = Awaited<ReturnType<typeof overlappingPayroll>>[number]

// Whether a day (YYYY-MM-DD) falls inside a period that was already paid.
export function dayAlreadyPaid(day: string, paid: PaidRecord[]) {
  return paid.some(p => day >= p.periodFrom && day <= p.periodTo)
}
