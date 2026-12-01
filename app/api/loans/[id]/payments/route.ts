export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { parseDay, parseSplit, summarizeLoan, syncInterestExpense, toPaymentMethod } from '@/lib/loans'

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
    const paymentMethod = toPaymentMethod(body.paymentMethod)

    const loan = await prisma.loan.findUnique({ where: { id: loanId } })
    if (!loan) return NextResponse.json({ error: 'Loan not found' }, { status: 404 })

    const fromExpenseId: string | null = body.fromExpenseId || null
    let source: { expenseNumber: number; amount: unknown; description: string } | null = null
    if (fromExpenseId) {
      const exp = await prisma.expense.findUnique({
        where: { id: fromExpenseId },
        include: { loanPayment: { select: { id: true } }, payrollRecord: { select: { id: true } } },
      })
      if (!exp) return NextResponse.json({ error: 'Expense not found' }, { status: 404 })
      if (exp.loanPayment) return NextResponse.json({ error: 'That expense is already part of a loan payment' }, { status: 409 })
      if (exp.payrollRecord) return NextResponse.json({ error: 'Payroll expenses cannot be moved to a loan' }, { status: 409 })
      source = { expenseNumber: exp.expenseNumber, amount: exp.amount, description: exp.description }
    }

    await prisma.$transaction(async tx => {
      const expenseId = await syncInterestExpense(tx, {
        expenseId: fromExpenseId,
        loanName: loan.name,
        lender: loan.lender,
        paymentDate,
        interest: split.interest,
        paymentMethod,
        createdById: authUser.id,
      })
      await tx.loanPayment.create({
        data: {
          loanId,
          paymentDate,
          ...split,
          paymentMethod,
          notes: String(body.notes ?? '').trim() || null,
          expenseId,
          createdById: authUser.id,
        },
      })
    })

    logAudit(authUser, 'create', 'loan_payment', loanId, {
      loan: loan.name,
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
