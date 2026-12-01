export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { parseDay, parseSplit, recordLoanPayment, summarizeLoan, toPaymentMethod } from '@/lib/loans'

// Records one payment on a loan. With `fromExpenseId`, an expense that was
// logged as the whole payment is moved into the loan: that same expense row
// becomes the interest expense (keeping its number), so the principal stops
// counting as an expense.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { id: loanId } = await context.params
    const body = await request.json()
    const split = parseSplit(body)
    if ('error' in split) return NextResponse.json({ error: split.error }, { status: 400 })
    const paymentDate = parseDay(body.paymentDate)
    if (!paymentDate) return NextResponse.json({ error: 'Payment date is required' }, { status: 400 })

    const result = await recordLoanPayment({
      loanId,
      paymentDate,
      split,
      paymentMethod: toPaymentMethod(body.paymentMethod),
      notes: String(body.notes ?? '').trim() || null,
      fromExpenseId: body.fromExpenseId || null,
      createdById: authUser.id,
    })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })

    const { source } = result.value
    logAudit(authUser, 'create', 'loan_payment', result.value.paymentId, {
      loanId,
      date: body.paymentDate,
      ...split,
      ...(source && {
        movedFromExpense: `#${source.expenseNumber}`,
        originalExpenseAmount: source.amount,
        originalDescription: source.description,
      }),
    })

    const fresh = await prisma.loan.findUniqueOrThrow({ where: { id: loanId }, include: { payments: true } })
    return NextResponse.json(summarizeLoan(fresh))
  } catch (error) {
    console.error('POST /api/loans/[id]/payments:', error)
    return NextResponse.json({ error: 'Failed to save payment' }, { status: 500 })
  }
}
