export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { parseDay, parseSplit, summarizeLoan, syncInterestExpense, toPaymentMethod } from '@/lib/loans'

export async function PATCH(request: Request, context: { params: Promise<{ paymentId: string }> }) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { paymentId } = await context.params
    const body = await request.json()
    const split = parseSplit(body)
    if ('error' in split) return NextResponse.json({ error: split.error }, { status: 400 })
    const paymentDate = parseDay(body.paymentDate)
    if (!paymentDate) return NextResponse.json({ error: 'Payment date is required' }, { status: 400 })
    const paymentMethod = toPaymentMethod(body.paymentMethod)

    const payment = await prisma.loanPayment.findUnique({ where: { id: paymentId }, include: { loan: true } })
    if (!payment) return NextResponse.json({ error: 'Payment not found' }, { status: 404 })

    await prisma.$transaction(async tx => {
      const expenseId = await syncInterestExpense(tx, {
        expenseId: payment.expenseId,
        loanName: payment.loan.name,
        lender: payment.loan.lender,
        paymentDate,
        interest: split.interest,
        paymentMethod,
        createdById: authUser.id,
      })
      await tx.loanPayment.update({
        where: { id: paymentId },
        data: { paymentDate, ...split, paymentMethod, notes: String(body.notes ?? '').trim() || null, expenseId },
      })
    })

    logAudit(authUser, 'update', 'loan_payment', paymentId, {
      loan: payment.loan.name,
      before: { date: payment.paymentDate, amount: payment.amount, interest: payment.interest, principal: payment.principal },
      after: { date: body.paymentDate, ...split },
    })

    const fresh = await prisma.loan.findUniqueOrThrow({ where: { id: payment.loanId }, include: { payments: true } })
    return NextResponse.json(summarizeLoan(fresh))
  } catch (error) {
    console.error('PATCH /api/loans/payments/[paymentId]:', error)
    return NextResponse.json({ error: 'Failed to update payment' }, { status: 500 })
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ paymentId: string }> }) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { paymentId } = await context.params
    const payment = await prisma.loanPayment.findUnique({ where: { id: paymentId }, include: { loan: true } })
    if (!payment) return NextResponse.json({ error: 'Payment not found' }, { status: 404 })

    await prisma.$transaction(async tx => {
      await tx.loanPayment.delete({ where: { id: paymentId } })
      if (payment.expenseId) await tx.expense.deleteMany({ where: { id: payment.expenseId } })
    })

    logAudit(authUser, 'delete', 'loan_payment', paymentId, {
      loan: payment.loan.name,
      date: payment.paymentDate,
      amount: payment.amount,
      interest: payment.interest,
      principal: payment.principal,
    })

    const fresh = await prisma.loan.findUniqueOrThrow({ where: { id: payment.loanId }, include: { payments: true } })
    return NextResponse.json(summarizeLoan(fresh))
  } catch (error) {
    console.error('DELETE /api/loans/payments/[paymentId]:', error)
    return NextResponse.json({ error: 'Failed to delete payment' }, { status: 500 })
  }
}
